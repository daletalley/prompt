// Drives the real pages in Chromium at phone width, in light and dark, with a
// stand-in model. Fails on any console error, sideways scroll or axe violation.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startServer } from '../dev-server.mjs';
import { setModelForTests } from '../src/server/model.mjs';
import { fakeModel } from './fake-model.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

let server;
let browser;
let base;

before(async () => {
  setModelForTests(fakeModel);
  server = await startServer(0);
  base = `http://localhost:${server.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.close();
});

async function audit(page, label) {
  await page.waitForTimeout(400); // let the short entrance animation finish before measuring contrast
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `${label}: page scrolls sideways by ${overflow}px`);
  await page.evaluate(axeSource);
  const results = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'] }));
  const summary = results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  assert.deepEqual(summary, [], `${label}: accessibility violations`);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('a, button, textarea')]
      .filter((el) => el.offsetParent !== null && !el.classList.contains('skip'))
      .map((el) => ({ text: (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 30), h: el.getBoundingClientRect().height }))
      .filter((t) => t.h < 44),
  );
  assert.deepEqual(small, [], `${label}: tap targets under 44px`);
}

for (const colorScheme of ['light', 'dark']) {
  test(`lesson loop works at 390px in ${colorScheme} mode`, async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    const errors = [];
    page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(base);
    await page.getByRole('link', { name: /Say what you want back/ }).waitFor();
    assert.equal(await page.locator('.streak').count(), 0, 'new users see no counter');
    await audit(page, `${colorScheme} home`);

    await page.getByRole('link', { name: /Say what you want back/ }).click();
    await page.getByRole('heading', { level: 1, name: 'Say what you want back' }).waitFor();
    await audit(page, `${colorScheme} learn`);

    await page.getByRole('button', { name: 'Try it' }).click();
    await page.getByLabel('Your brief to the AI').fill('Summarise these notes.');
    await audit(page, `${colorScheme} brief`);

    await page.getByRole('button', { name: 'Run it' }).click();
    await page.getByRole('heading', { level: 1, name: /Close\. Here's what was missing/ }).waitFor();
    assert.match(await page.locator('.try-adding').innerText(), /3 action items/);
    await audit(page, `${colorScheme} first result`);

    await page.getByRole('button', { name: 'Try again' }).click();
    const field = page.getByLabel('Your brief to the AI');
    assert.equal(await field.inputValue(), 'Summarise these notes.', 'the brief is kept for the retry');
    await field.fill('Summarise these notes as 3 action items, each with an owner.');
    await page.getByRole('button', { name: 'Run it again' }).click();
    await page.getByRole('heading', { level: 1, name: 'That fixed it.' }).waitFor();
    assert.match(await page.locator('mark').first().innerText(), /as 3 action items/);
    assert.equal(await page.getByText('First try', { exact: true }).count(), 1);
    assert.equal(await page.getByText('Retry', { exact: true }).count(), 1);
    await audit(page, `${colorScheme} retry result`);

    await page.getByRole('link', { name: 'Back to lessons' }).click();
    await page.locator('.lesson-link.is-done').waitFor();
    assert.equal(await page.locator('.streak').innerText(), '1 day');
    await audit(page, `${colorScheme} home after a lesson`);

    assert.deepEqual(errors, [], 'no console or page errors');
    await context.close();
  });
}

for (const colorScheme of ['light', 'dark']) {
  test(`Fix works at 390px in ${colorScheme} mode`, async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    const errors = [];
    page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(base);
    await page.getByRole('link', { name: /Got a prompt that isn't working/ }).click();
    await page.getByRole('heading', { level: 1, name: /Paste a prompt/ }).waitFor();
    await audit(page, `${colorScheme} fix form`);

    await page.getByLabel('Your prompt').fill('Summarise these notes.');
    await page.getByRole('button', { name: 'Fix it' }).click();
    await page.getByRole('heading', { level: 1, name: 'Why it fell short' }).waitFor();
    await page.getByText('Priya: chase the vendor quote by Wed').waitFor();
    await page.getByText('The team discussed a late vendor quote').waitFor();
    assert.match(await page.locator('.card.is-win .mono').innerText(), /as 3 action items/);
    assert.match(await page.getByText(/free fixes left today/).innerText(), /^[45] /); // a repeat is served from cache and costs nothing
    await audit(page, `${colorScheme} fix result`);

    assert.deepEqual(errors, [], 'no console or page errors');
    await context.close();
  });
}

test('Fix stops at the daily free limit and never runs text from the browser', async () => {
  const send = (path, body, cookie) =>
    fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  const first = await send('/api/fix', { prompt: 'limit test 0' });
  const cookie = first.headers.get('set-cookie').split(';')[0];
  for (let i = 1; i < 5; i += 1) assert.equal((await send('/api/fix', { prompt: `limit test ${i}` }, cookie)).status, 200);
  assert.equal((await send('/api/fix', { prompt: 'limit test 5' }, cookie)).status, 429);
  assert.equal((await send('/api/fix', { prompt: 'limit test 0' }, cookie)).status, 200, 'a repeat is served from cache');
  assert.equal((await send('/api/fix', { prompt: ' ' })).status, 400);
  assert.equal((await send('/api/fix', { prompt: 'x'.repeat(2001) })).status, 400);
  assert.equal((await send('/api/fix/run', { fixId: 'b'.repeat(64), which: 'after' })).status, 404);
  assert.equal((await send('/api/fix/run', { fixId: 'b'.repeat(64), which: 'sideways' })).status, 400);
});

test('every lesson page loads with no errors at 390px', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));
  const unit = JSON.parse(readFileSync(new URL('../public/data/unit-02.json', import.meta.url), 'utf8'));
  for (const lesson of unit.lessons) {
    await page.goto(`${base}/lesson/${lesson.id}`);
    await page.getByRole('heading', { level: 1, name: lesson.title }).waitFor();
    await page.getByRole('button', { name: 'Try it' }).click();
    await page.getByLabel('Your brief to the AI').waitFor();
    await audit(page, lesson.id);
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('the API refuses empty and oversized briefs, and unknown runs', async () => {
  const send = (path, body) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await send('/api/run', { lessonId: 'u2-task', brief: '  ' })).status, 400);
  assert.equal((await send('/api/run', { lessonId: 'u2-task', brief: 'x'.repeat(1501) })).status, 400);
  assert.equal((await send('/api/run', { lessonId: 'nope', brief: 'hi' })).status, 404);
  assert.equal((await send('/api/grade', { runId: 'a'.repeat(64) })).status, 404);
  const res = await fetch(base);
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
});
