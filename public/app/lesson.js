// The lesson loop: learn one skill, write a brief, watch a real model run it,
// see what fell short, retry, and compare first try with retry.
import { h, icon, streakBadge } from './dom.js';
import { renderMarkdown, markAdded } from './markdown.js';
import { getDraft, setDraft, recordLesson, streakCount, lessonStatus } from './progress.js';

async function post(path, body) {
  let res;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("We couldn't reach the server. Check your connection and try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw new Error(data?.error?.message ?? 'Something went wrong on our side. Your brief is fine, so try again.');
  }
  return data;
}

export function mountLesson({ root, unit, lesson, navigate }) {
  const attempts = []; // { brief, output, runId, grade }
  let draft = getDraft(lesson.id);
  let hintShown = false;
  const index = unit.lessons.findIndex((l) => l.id === lesson.id);
  const next = unit.lessons[index + 1] ?? null;

  document.title = `${lesson.title} · Nine to Fluent`;

  function bar(step) {
    return h(
      'div',
      { class: 'lesson-bar' },
      h('a', { class: 'icon-btn', href: '/', 'aria-label': 'Close lesson' }, icon('close')),
      h('progress', { class: 'steps', max: '4', value: String(step), 'aria-label': `Step ${step} of 4` }),
      streakBadge(streakCount()),
    );
  }

  function show(step, nodes, focusHeading = true) {
    root.replaceChildren(bar(step), h('div', { class: 'stage' }, nodes));
    window.scrollTo(0, 0);
    if (focusHeading) root.querySelector('h1')?.focus({ preventScroll: true });
  }

  const eyebrow = () => h('p', { class: 'eyebrow' }, `Unit ${unit.number} · ${lesson.skill}`);

  function learn() {
    show(1, [
      h('div', { class: 'stage-head' }, eyebrow(), h('h1', { tabindex: '-1' }, lesson.title)),
      h('div', { class: 'prose' }, lesson.teach.map((p) => h('p', null, p))),
      h('div', { class: 'card limits' }, h('p', { class: 'card-label' }, 'To be honest'), h('p', null, lesson.limits)),
      h('div', { class: 'spacer' }),
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => brief() }, 'Try it')),
    ]);
  }

  function material() {
    return [
      lesson.attached &&
        h(
          'div',
          { class: 'card' },
          h('p', { class: 'card-label' }, `${lesson.attachedLabel} (the AI gets this too)`),
          h('p', { class: 'mono' }, lesson.attached),
        ),
      lesson.known.length > 0 &&
        h(
          'div',
          { class: 'card is-quiet' },
          h('p', { class: 'card-label' }, lesson.knownLabel),
          h('ul', { class: 'facts' }, lesson.known.map((fact) => h('li', null, fact))),
        ),
    ];
  }

  function brief(errorMessage = '') {
    const last = attempts.at(-1);
    const field = h('textarea', {
      id: 'brief',
      rows: '5',
      maxlength: '1500',
      placeholder: lesson.placeholder,
      'aria-describedby': 'brief-help',
      autocapitalize: 'sentences',
      oninput: () => {
        draft = field.value;
        setDraft(lesson.id, draft);
      },
    });
    field.value = draft;
    const hint = h('p', { class: 'help', id: 'hint', hidden: !hintShown }, lesson.hint);
    const hintButton = h(
      'button',
      {
        class: 'btn is-ghost',
        type: 'button',
        'aria-expanded': String(hintShown),
        'aria-controls': 'hint',
        onclick: () => {
          hintShown = !hintShown;
          hint.hidden = !hintShown;
          hintButton.setAttribute('aria-expanded', String(hintShown));
          hintButton.textContent = hintShown ? 'Hide the hint' : 'Show me a hint';
        },
      },
      hintShown ? 'Hide the hint' : 'Show me a hint',
    );
    const status = h('p', { class: 'status', role: 'status' });
    const runButton = h('button', { class: 'btn', type: 'submit' }, attempts.length ? 'Run it again' : 'Run it');

    const form = h(
      'form',
      {
        class: 'stage',
        novalidate: true,
        onsubmit: async (event) => {
          event.preventDefault();
          const text = field.value.trim();
          if (!text) {
            status.replaceChildren('Write a brief first, then run it.');
            field.focus();
            return;
          }
          runButton.disabled = true;
          field.readOnly = true;
          status.replaceChildren(h('span', { class: 'dot' }), 'Running your brief on a real model');
          try {
            const run = await post('/api/run', { lessonId: lesson.id, brief: text });
            attempts.push({ brief: text, output: run.output, runId: run.runId, grade: null });
            result();
          } catch (error) {
            brief(error.message);
          }
        },
      },
      h('div', { class: 'stage-head' }, eyebrow(), h('h1', { tabindex: '-1' }, lesson.task)),
      material(),
      last?.grade?.tryAdding &&
        h(
          'div',
          { class: 'card try-adding' },
          h('p', { class: 'card-label' }, 'Try adding'),
          h('p', { class: 'mono' }, last.grade.tryAdding),
        ),
      errorMessage && h('div', { class: 'card alert', role: 'alert' }, h('p', null, errorMessage)),
      h(
        'div',
        { class: 'field' },
        h('label', { for: 'brief' }, 'Your brief to the AI'),
        field,
        h(
          'p',
          { class: 'help', id: 'brief-help' },
          attempts.length ? 'Change your brief, then run it again.' : 'First tries are free, so just have a go.',
        ),
        hint,
      ),
      status,
      h('div', { class: 'actions' }, runButton, hintButton),
    );
    root.replaceChildren(bar(2), form);
    window.scrollTo(0, 0);
    root.querySelector('h1')?.focus({ preventScroll: true });
  }

  function attemptCard(label, attempt, { win = false, quiet = false, compareTo = null } = {}) {
    return h(
      'div',
      { class: `card${win ? ' is-win' : ''}${quiet ? ' is-quiet' : ''}` },
      h('p', { class: 'card-label' }, label),
      h('p', { class: 'mono' }, compareTo ? markAdded(compareTo.brief, attempt.brief) : attempt.brief),
      h('hr', { class: 'divider' }),
      h('p', { class: 'card-label' }, 'What the AI gave back'),
      renderMarkdown(attempt.output),
    );
  }

  function checkList(grade) {
    return h(
      'ul',
      { class: 'checks', 'aria-label': 'How the result measured up' },
      grade.checks.map((check) =>
        h(
          'li',
          { class: `check ${check.pass ? 'is-pass' : 'is-miss'}` },
          icon(check.pass ? 'check' : 'miss', 18),
          h(
            'span',
            null,
            h('span', { class: 'visually-hidden' }, check.pass ? 'Met: ' : 'Missed: '),
            check.label,
            !check.pass && h('span', { class: 'why' }, h('span', { class: 'tag' }, 'Missed'), check.note ? `: ${check.note}` : ''),
          ),
        ),
      ),
    );
  }

  async function result() {
    const attempt = attempts.at(-1);
    const first = attempts[0];
    const isRetry = attempts.length > 1;
    const cards = () =>
      isRetry
        ? [attemptCard('First try', first, { quiet: true }), attemptCard('Retry', attempt, { win: attempt.grade?.passed, compareTo: first })]
        : [attemptCard('Your brief', attempt, { win: attempt.grade?.passed })];

    if (!attempt.grade) {
      show(3, [
        h('div', { class: 'stage-head' }, eyebrow(), h('h1', { tabindex: '-1' }, "Here's what came back.")),
        cards(),
        h('p', { class: 'status', role: 'status' }, h('span', { class: 'dot' }), 'Checking it against the rubric'),
      ]);
      try {
        attempt.grade = await post('/api/grade', { runId: attempt.runId });
      } catch (error) {
        show(3, [
          h('div', { class: 'stage-head' }, eyebrow(), h('h1', { tabindex: '-1' }, "Here's what came back.")),
          cards(),
          h('div', { class: 'card alert', role: 'alert' }, h('p', null, error.message)),
          h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => result() }, 'Check it again')),
        ]);
        return;
      }
    }

    const { grade } = attempt;
    if (grade.passed) {
      recordLesson(lesson.id, 'passed', attempts.length);
      show(4, [
        h(
          'div',
          { class: 'stage-head pop' },
          eyebrow(),
          h('h1', { tabindex: '-1' }, isRetry ? 'That fixed it.' : "That's the one."),
          h('p', null, grade.feedback),
        ),
        cards(),
        checkList(grade),
        h('div', { class: 'spacer' }),
        h(
          'div',
          { class: 'actions' },
          next
            ? h('a', { class: 'btn', href: `/lesson/${next.id}` }, `Next: ${next.title}`)
            : h('a', { class: 'btn', href: '/' }, 'Finish the unit'),
          next && h('a', { class: 'btn is-ghost', href: '/' }, 'Back to lessons'),
        ),
      ]);
      return;
    }

    const moveOn = () => {
      if (lessonStatus(lesson.id) !== 'passed') recordLesson(lesson.id, 'review', attempts.length);
      navigate(next ? `/lesson/${next.id}` : '/');
    };
    show(3, [
      h(
        'div',
        { class: 'stage-head' },
        eyebrow(),
        h('h1', { tabindex: '-1' }, isRetry ? 'Closer. One more thing.' : "Close. Here's what was missing."),
        h('p', null, grade.feedback),
      ),
      grade.tryAdding &&
        h('div', { class: 'card try-adding' }, h('p', { class: 'card-label' }, 'Try adding'), h('p', { class: 'mono' }, grade.tryAdding)),
      cards(),
      checkList(grade),
      h(
        'div',
        { class: 'actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => brief() }, isRetry ? 'Try once more' : 'Try again'),
        isRetry && h('button', { class: 'btn is-ghost', type: 'button', onclick: moveOn }, 'Move on for now'),
      ),
      isRetry && h('p', { class: 'help' }, 'No rush. If you move on, this skill comes back later.'),
    ]);
  }

  learn();
}
