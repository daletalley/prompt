// Renders the small slice of markdown models actually use at work (lists,
// tables, headings, bold) into DOM nodes. No HTML is ever parsed.
import { h } from './dom.js';

const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const BULLET = /^\s*[-*•–]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;

function inline(text) {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part) =>
      part.startsWith('**') && part.endsWith('**') && part.length > 4
        ? h('strong', null, part.slice(2, -2))
        : part.replace(/`([^`]+)`/g, '$1'),
    );
}

const cells = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());

export function renderMarkdown(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
    } else if (TABLE_ROW.test(line)) {
      const rows = [];
      while (i < lines.length && TABLE_ROW.test(lines[i])) {
        if (!TABLE_RULE.test(lines[i])) rows.push(cells(lines[i]));
        i += 1;
      }
      const [head, ...body] = rows;
      out.push(
        h(
          'div',
          { class: 'table-wrap', tabindex: '0', role: 'group', 'aria-label': 'Table from the AI' },
          h(
            'table',
            null,
            h('thead', null, h('tr', null, head.map((c) => h('th', { scope: 'col' }, inline(c))))),
            h('tbody', null, body.map((row) => h('tr', null, row.map((c) => h('td', null, inline(c)))))),
          ),
        ),
      );
    } else if (BULLET.test(line) || NUMBERED.test(line)) {
      const pattern = BULLET.test(line) ? BULLET : NUMBERED;
      const items = [];
      while (i < lines.length && pattern.test(lines[i])) {
        items.push(h('li', null, inline(pattern.exec(lines[i])[1])));
        i += 1;
      }
      out.push(h(pattern === BULLET ? 'ul' : 'ol', null, items));
    } else if (HEADING.test(line)) {
      out.push(h('h4', null, inline(HEADING.exec(line)[1])));
      i += 1;
    } else {
      const para = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !TABLE_ROW.test(lines[i]) &&
        !BULLET.test(lines[i]) &&
        !NUMBERED.test(lines[i]) &&
        !HEADING.test(lines[i])
      ) {
        if (para.length) para.push(h('br'));
        para.push(...inline(lines[i]));
        i += 1;
      }
      out.push(h('p', null, para));
    }
  }
  return h('div', { class: 'output' }, out);
}

const norm = (word) => word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/** Wraps the words in `after` that are not in `before` in <mark>. */
export function markAdded(before, after) {
  const a = before.split(/\s+/).filter(Boolean).map(norm);
  const tokens = after.split(/(\s+)/).filter(Boolean);
  const b = tokens.filter((t) => t.trim()).map(norm);
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let x = a.length - 1; x >= 0; x -= 1) {
    for (let y = b.length - 1; y >= 0; y -= 1) {
      lcs[x][y] = a[x] === b[y] ? lcs[x + 1][y + 1] + 1 : Math.max(lcs[x + 1][y], lcs[x][y + 1]);
    }
  }
  const kept = new Set();
  for (let x = 0, y = 0; x < a.length && y < b.length; ) {
    if (a[x] === b[y]) {
      kept.add(y);
      x += 1;
      y += 1;
    } else if (lcs[x + 1][y] >= lcs[x][y + 1]) x += 1;
    else y += 1;
  }
  // Group consecutive added words (and the spaces between them) into one <mark>.
  const out = [];
  let run = null;
  let gap = '';
  let index = 0;
  for (const token of tokens) {
    if (!token.trim()) {
      gap += token;
      continue;
    }
    const added = !kept.has(index);
    index += 1;
    if (added) {
      if (run) run.append(gap, token);
      else {
        if (gap) out.push(gap);
        run = h('mark', null, token);
        out.push(run);
      }
    } else {
      if (gap) out.push(gap);
      run = null;
      out.push(token);
    }
    gap = '';
  }
  return out;
}
