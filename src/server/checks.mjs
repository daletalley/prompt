// Deterministic rubric checks. Anything a regex or a count can decide is
// decided here, so the model only judges what needs reading comprehension.

const LIST_ITEM = /^\s*(?:[-*•–]|\d+[.)])\s+\S/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

export function countWords(text) {
  // A word is any run of non-space characters that contains a letter or digit.
  return text.split(/[\s|]+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

function tableParts(text) {
  const rows = text.split('\n').filter((line) => TABLE_ROW.test(line));
  const data = rows.filter((line) => !TABLE_RULE.test(line));
  return { header: data[0] ?? '', body: data.slice(1) };
}

const any = (patterns, text) => patterns.some((p) => new RegExp(p, 'iu').test(text));

/** Returns { pass, note } for a code check, or null when the check needs the judge. */
export function runCheck(check, output) {
  switch (check.type) {
    case 'max_words': {
      const n = countWords(output);
      return { pass: n <= check.n, note: `${n} words` };
    }
    case 'list_items': {
      const n = output.split('\n').filter((line) => LIST_ITEM.test(line)).length;
      return { pass: n === check.n, note: n === 0 ? 'No list found' : `${n} list items` };
    }
    case 'contains_any':
      return { pass: any(check.patterns, output), note: '' };
    case 'contains_all':
      return { pass: check.patterns.every((p) => new RegExp(p, 'iu').test(output)), note: '' };
    case 'contains_none': {
      const hit = check.patterns.find((p) => new RegExp(p, 'iu').test(output));
      const word = hit ? output.match(new RegExp(hit, 'iu'))?.[0] : '';
      return { pass: !hit, note: hit ? `Found "${word}"` : '' };
    }
    case 'no_emoji': {
      const pass = !/\p{Extended_Pictographic}/u.test(output);
      return { pass, note: pass ? '' : 'Found emoji' };
    }
    case 'table_rows': {
      const n = tableParts(output).body.length;
      return {
        pass: n >= check.min && n <= check.max,
        note: n === 0 ? 'No table found' : `${n} rows`,
      };
    }
    case 'table_header': {
      const { header } = tableParts(output);
      return { pass: check.patterns.every((p) => new RegExp(p, 'iu').test(header)), note: '' };
    }
    case 'judge':
      return null;
    default:
      throw new Error(`Unknown check type: ${check.type}`);
  }
}
