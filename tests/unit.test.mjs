import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { runCheck, countWords } from '../src/server/checks.mjs';
import { units, publicUnit } from '../src/server/lessons.mjs';

test('word count ignores markdown punctuation', () => {
  assert.equal(countWords('- **Priya**: chase the quote'), 4);
  assert.equal(countWords(''), 0);
});

test('list_items counts bullets and numbers', () => {
  const check = { type: 'list_items', n: 3 };
  assert.equal(runCheck(check, '- a\n- b\n- c').pass, true);
  assert.equal(runCheck(check, '1. a\n2. b\n3. c').pass, true);
  assert.equal(runCheck(check, 'One paragraph, no list.').pass, false);
  assert.equal(runCheck(check, '- a\n- b').pass, false);
});

test('table checks read header and rows', () => {
  const table = '| Vendor | Price per seat | Contract length |\n|---|---|---|\n| A | 1 | 12 |\n| B | 2 | 1 |\n| C | 3 | 24 |';
  assert.equal(runCheck({ type: 'table_rows', min: 3, max: 3 }, table).pass, true);
  assert.equal(runCheck({ type: 'table_header', patterns: ['price|cost', 'contract|term'] }, table).pass, true);
  assert.equal(runCheck({ type: 'table_rows', min: 3, max: 3 }, 'Kanto is best.').pass, false);
});

test('contains and emoji checks', () => {
  assert.equal(runCheck({ type: 'contains_none', patterns: ['\\bdns\\b'] }, 'A DNS record broke').pass, false);
  assert.equal(runCheck({ type: 'contains_any', patterns: ['10\\s?(%|percent)'] }, 'a 10% refund').pass, true);
  assert.equal(runCheck({ type: 'no_emoji' }, 'Office closed 🎉').pass, false);
  assert.equal(runCheck({ type: 'no_emoji' }, 'Office closed on 14 March.').pass, true);
  assert.equal(runCheck({ type: 'judge', question: 'x' }, 'anything'), null);
});

test('every lesson is complete and its checks are valid', () => {
  for (const unit of units) {
    assert.ok(unit.lessons.length >= 5, `${unit.id} needs at least 5 lessons`);
    for (const lesson of unit.lessons) {
      for (const field of ['id', 'title', 'skill', 'task', 'limits', 'hint', 'knownGood', 'knownBad']) {
        assert.ok(lesson[field], `${lesson.id} is missing ${field}`);
      }
      assert.ok(lesson.teach.length > 0, `${lesson.id} has no teaching text`);
      assert.ok(lesson.criteria.length >= 3, `${lesson.id} needs at least 3 criteria`);
      for (const criterion of lesson.criteria) runCheck(criterion.check, 'sample output');
    }
  }
});

test('lesson copy never claims a technique always works', () => {
  for (const unit of units) {
    const text = JSON.stringify(publicUnit(unit)).toLowerCase();
    for (const phrase of ['always works', 'guaranteed', 'never fails', '10x']) {
      assert.ok(!text.includes(phrase), `${unit.id} contains "${phrase}"`);
    }
  }
});

test('browser data carries no answer keys or judge questions', () => {
  for (const unit of units) {
    const built = readFileSync(new URL(`../public/data/${unit.id}.json`, import.meta.url), 'utf8');
    for (const secret of ['knownGood', 'knownBad', '"check"', '"question"']) {
      assert.ok(!built.includes(secret), `${unit.id}.json leaks ${secret}`);
    }
  }
});

test('the first page load stays under 40 KB', () => {
  const files = ['index.html', 'app/styles.css', 'app/main.js', 'app/dom.js', 'app/progress.js', 'favicon.svg'];
  const total = files.reduce((sum, f) => sum + statSync(new URL(`../public/${f}`, import.meta.url)).size, 0);
  assert.ok(total < 40_000, `first load is ${total} bytes`);
});

test('no inline scripts or styles in the HTML (strict CSP)', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(!/<script(?![^>]*\bsrc=)/i.test(html), 'inline <script> found');
  assert.ok(!/<style|\sstyle=|\son\w+=/i.test(html), 'inline style or handler found');
});
