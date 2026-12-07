// Runs every lesson's known-good and known-bad brief through the real model
// and the real grader. Costs a few cents per run, so it is separate from
// `npm test` and skips itself when no API key is set.
//   ANTHROPIC_API_KEY=... npm run test:rubrics
import test from 'node:test';
import assert from 'node:assert/strict';
import { units } from '../src/server/lessons.mjs';
import { handleRun, handleGrade } from '../src/server/api.mjs';

const skip = process.env.ANTHROPIC_API_KEY ? false : 'ANTHROPIC_API_KEY is not set';

async function attempt(lessonId, brief) {
  const post = (path, body) => new Request(`http://local${path}`, { method: 'POST', body: JSON.stringify(body) });
  const runRes = await handleRun(post('/api/run', { lessonId, brief }));
  const run = await runRes.json();
  assert.equal(runRes.status, 200, JSON.stringify(run));
  const gradeRes = await handleGrade(post('/api/grade', { runId: run.runId }));
  const grade = await gradeRes.json();
  assert.equal(gradeRes.status, 200, JSON.stringify(grade));
  return { output: run.output, grade };
}

const describe = ({ output, grade }) =>
  `\nOutput:\n${output}\n\nChecks:\n${grade.checks.map((c) => `${c.pass ? 'PASS' : 'MISS'} ${c.label} ${c.note}`).join('\n')}\nFeedback: ${grade.feedback}\nTry adding: ${grade.tryAdding}`;

for (const unit of units) {
  for (const lesson of unit.lessons) {
    test(`${lesson.id}: known-good brief passes`, { skip, timeout: 180_000 }, async () => {
      const result = await attempt(lesson.id, lesson.knownGood);
      assert.equal(result.grade.passed, true, describe(result));
    });
    test(`${lesson.id}: known-bad brief is caught, with a specific fix`, { skip, timeout: 180_000 }, async () => {
      const result = await attempt(lesson.id, lesson.knownBad);
      assert.equal(result.grade.passed, false, describe(result));
      assert.ok(result.grade.feedback.length > 20, 'feedback is present');
      assert.ok(result.grade.tryAdding.length > 0, 'a concrete suggestion is present');
    });
  }
}
