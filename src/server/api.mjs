// Request handlers shared by the Netlify functions and the local dev server.
// Each takes a web Request and returns a web Response.
import { createHash, randomUUID } from 'node:crypto';
import { getLesson, lessonVersion } from './lessons.mjs';
import { runCheck } from './checks.mjs';
import { runBrief, judge, diagnose, ModelError } from './model.mjs';
import { getStore } from './store.mjs';

const MAX_BRIEF = 1500;
const RUNS_PER_USER_PER_DAY = Number(process.env.NTF_RUNS_PER_DAY || 40);
const DAILY_SPEND_CAP_USD = Number(process.env.NTF_DAILY_SPEND_CAP_USD || 20);
const MAX_FIX_PROMPT = 2000;
const MAX_WANTED = 300;
const FIXES_PER_USER_PER_DAY = Number(process.env.NTF_FIXES_PER_DAY || 5);
const CACHE_TTL = 60 * 60 * 24 * 30;
const DAY_TTL = 60 * 60 * 26;

const today = () => new Date().toISOString().slice(0, 10);
const sha = (text) => createHash('sha256').update(text).digest('hex');

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

const problem = (status, code, message) => json(status, { error: { code, message } });

/** An anonymous id in an httpOnly cookie. Accounts replace this in a later step. */
function identify(request) {
  const match = /(?:^|;\s*)ntf_uid=([a-f0-9-]{36})/.exec(request.headers.get('cookie') ?? '');
  if (match) return { uid: match[1], setCookie: null };
  const uid = randomUUID();
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return { uid, setCookie: `ntf_uid=${uid}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}` };
}

async function readBody(request) {
  if (request.method !== 'POST') return { error: problem(405, 'method', 'Use POST.') };
  try {
    const text = await request.text();
    if (text.length > 20_000) return { error: problem(413, 'too_large', 'That request is too large.') };
    return { body: JSON.parse(text) };
  } catch {
    return { error: problem(400, 'bad_json', 'That request could not be read.') };
  }
}

async function bump(store, key, by) {
  const next = ((await store.get(key)) ?? 0) + by;
  await store.set(key, next, DAY_TTL);
  return next;
}

function modelProblem(error) {
  if (!(error instanceof ModelError)) throw error;
  const messages = {
    declined: [422, 'The AI declined to answer that one. Try wording your brief differently.'],
    busy: [503, 'The AI is busy right now. Give it a moment and run it again.'],
    config: [503, "We can't reach the AI right now. This is our problem, not your brief."],
    failed: [502, 'Something went wrong on our side while running that. Your brief is fine, so try again.'],
  };
  const [status, message] = messages[error.kind] ?? messages.failed;
  return problem(status, `model_${error.kind}`, message);
}

/** POST /api/run { lessonId, brief } -> { runId, output, cached } */
export async function handleRun(request) {
  const { body, error } = await readBody(request);
  if (error) return error;
  const lesson = getLesson(body?.lessonId);
  if (!lesson) return problem(404, 'no_lesson', "We couldn't find that lesson.");
  const brief = typeof body.brief === 'string' ? body.brief.trim() : '';
  if (!brief) return problem(400, 'empty', 'Write a brief first, then run it.');
  if (brief.length > MAX_BRIEF) return problem(400, 'too_long', `Keep your brief under ${MAX_BRIEF} characters.`);

  const store = await getStore();
  const { uid, setCookie } = identify(request);
  const headers = setCookie ? { 'set-cookie': setCookie } : {};
  const runId = sha(`${lesson.id}|${lessonVersion(lesson)}|${brief.replace(/\s+/g, ' ').toLowerCase()}`);

  const cached = await store.get(`run:${runId}`);
  if (cached) return json(200, { runId, output: cached.output, cached: true }, headers);

  if (((await store.get(`runs:${today()}:${uid}`)) ?? 0) >= RUNS_PER_USER_PER_DAY) {
    return problem(429, 'daily_limit', "That's today's limit for practice runs. Your progress is saved, so come back tomorrow.");
  }
  if (((await store.get(`spend:${today()}`)) ?? 0) >= DAILY_SPEND_CAP_USD) {
    return problem(503, 'spend_cap', "We've hit today's budget for AI runs. Lessons open again tomorrow.");
  }

  let result;
  try {
    result = await runBrief(lesson, brief);
  } catch (err) {
    return modelProblem(err);
  }
  await store.set(`run:${runId}`, { lessonId: lesson.id, brief, output: result.text }, CACHE_TTL);
  await bump(store, `runs:${today()}:${uid}`, 1);
  await bump(store, `spend:${today()}`, result.cost);
  return json(200, { runId, output: result.text, cached: false }, headers);
}

/** POST /api/grade { runId } -> { passed, checks, feedback, tryAdding, cached } */
export async function handleGrade(request) {
  const { body, error } = await readBody(request);
  if (error) return error;
  const runId = typeof body?.runId === 'string' && /^[a-f0-9]{64}$/.test(body.runId) ? body.runId : null;
  if (!runId) return problem(400, 'no_run', 'Run your brief first.');

  const store = await getStore();
  const cachedGrade = await store.get(`grade:${runId}`);
  if (cachedGrade) return json(200, { ...cachedGrade, cached: true });

  // Grade the output we stored, never text sent by the browser.
  const run = await store.get(`run:${runId}`);
  if (!run) return problem(404, 'run_expired', 'That run has expired. Run your brief again.');
  const lesson = getLesson(run.lessonId);
  if (!lesson) return problem(404, 'no_lesson', "We couldn't find that lesson.");

  if (((await store.get(`spend:${today()}`)) ?? 0) >= DAILY_SPEND_CAP_USD) {
    return problem(503, 'spend_cap', "We've hit today's budget for AI runs. Lessons open again tomorrow.");
  }

  const codeResults = [];
  const judgeCriteria = [];
  for (const criterion of lesson.criteria) {
    const result = runCheck(criterion.check, run.output);
    if (result) codeResults.push({ id: criterion.id, label: criterion.label, ...result });
    else judgeCriteria.push(criterion);
  }

  let judged;
  try {
    judged = await judge({ lesson, brief: run.brief, output: run.output, codeResults, judgeCriteria });
  } catch (err) {
    return modelProblem(err);
  }
  await bump(store, `spend:${today()}`, judged.cost ?? 0);

  const judgedById = new Map(judged.results.map((r) => [r.id, r]));
  const checks = lesson.criteria.map((criterion) => {
    const code = codeResults.find((r) => r.id === criterion.id);
    if (code) return { id: code.id, label: code.label, pass: code.pass, note: code.note };
    const verdict = judgedById.get(criterion.id);
    // A criterion the grader skipped counts as not shown, never as a silent pass.
    return {
      id: criterion.id,
      label: criterion.label,
      pass: verdict?.pass === true,
      note: verdict?.note ?? "We couldn't check this one",
    };
  });
  const passed = checks.every((c) => c.pass);
  const grade = {
    passed,
    checks,
    feedback: String(judged.feedback ?? '').slice(0, 400),
    tryAdding: passed ? '' : String(judged.try_adding ?? '').slice(0, 200),
  };
  await store.set(`grade:${runId}`, grade, CACHE_TTL);
  return json(200, { ...grade, cached: false });
}

const spendCapHit = async (store) => ((await store.get(`spend:${today()}`)) ?? 0) >= DAILY_SPEND_CAP_USD;
const BUDGET_MESSAGE = "We've hit today's budget for AI runs. Fix opens again tomorrow.";

/** POST /api/fix { prompt, wanted } -> { fixId, reasons, rewrite, caveat, left } */
export async function handleFix(request) {
  const { body, error } = await readBody(request);
  if (error) return error;
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  const wanted = typeof body?.wanted === 'string' ? body.wanted.trim() : '';
  if (!prompt) return problem(400, 'empty', 'Paste the prompt that let you down first.');
  if (prompt.length > MAX_FIX_PROMPT) return problem(400, 'too_long', `Keep the prompt under ${MAX_FIX_PROMPT} characters.`);
  if (wanted.length > MAX_WANTED) return problem(400, 'too_long', `Keep what you wanted under ${MAX_WANTED} characters.`);

  const store = await getStore();
  const { uid, setCookie } = identify(request);
  const headers = setCookie ? { 'set-cookie': setCookie } : {};
  const usedKey = `fixes:${today()}:${uid}`;
  const used = (await store.get(usedKey)) ?? 0;
  const fixId = sha(`fix|${prompt}|${wanted}`);
  const reply = (fix, usedNow) =>
    json(200, { fixId, reasons: fix.reasons, rewrite: fix.rewrite, caveat: fix.caveat, left: Math.max(0, FIXES_PER_USER_PER_DAY - usedNow) }, headers);

  const cached = await store.get(`fix:${fixId}`);
  if (cached) return reply(cached, used);

  if (used >= FIXES_PER_USER_PER_DAY) {
    return problem(429, 'daily_limit', `That's today's ${FIXES_PER_USER_PER_DAY} free fixes. They reset tomorrow.`);
  }
  if (await spendCapHit(store)) return problem(503, 'spend_cap', BUDGET_MESSAGE);

  let found;
  try {
    found = await diagnose({ prompt, wanted });
  } catch (err) {
    return modelProblem(err);
  }
  const fix = {
    prompt,
    reasons: (found.reasons ?? []).map((r) => String(r).slice(0, 240)).filter(Boolean).slice(0, 3),
    rewrite: String(found.rewrite ?? '').trim().slice(0, 4000),
    caveat: String(found.caveat ?? '').slice(0, 300),
  };
  if (!fix.rewrite || fix.reasons.length === 0) {
    return problem(502, 'model_failed', 'Something went wrong on our side while reading that. Try again.');
  }
  // Pasted prompts are kept for a day, only so both versions can be run.
  await store.set(`fix:${fixId}`, fix, DAY_TTL);
  await bump(store, usedKey, 1);
  await bump(store, `spend:${today()}`, found.cost ?? 0);
  return reply(fix, used + 1);
}

/** POST /api/fix/run { fixId, which: 'before' | 'after' } -> { output } */
export async function handleFixRun(request) {
  const { body, error } = await readBody(request);
  if (error) return error;
  const fixId = typeof body?.fixId === 'string' && /^[a-f0-9]{64}$/.test(body.fixId) ? body.fixId : null;
  const which = body?.which === 'before' || body?.which === 'after' ? body.which : null;
  if (!fixId || !which) return problem(400, 'no_fix', 'Fix a prompt first.');

  const store = await getStore();
  const runKey = `fixrun:${fixId}:${which}`;
  const cached = await store.get(runKey);
  if (cached) return json(200, { output: cached.output });

  // Run the text we stored, never text sent by the browser.
  const fix = await store.get(`fix:${fixId}`);
  if (!fix) return problem(404, 'fix_expired', 'That fix has expired. Fix the prompt again.');
  if (await spendCapHit(store)) return problem(503, 'spend_cap', BUDGET_MESSAGE);

  let result;
  try {
    result = await runBrief(null, which === 'before' ? fix.prompt : fix.rewrite);
  } catch (err) {
    return modelProblem(err);
  }
  await store.set(runKey, { output: result.text }, DAY_TTL);
  await bump(store, `spend:${today()}`, result.cost);
  return json(200, { output: result.text });
}
