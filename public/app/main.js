// Home page and router. Kept small: the lesson screen loads only when opened.
import { h, icon, streakBadge } from './dom.js';
import { lessonStatus, streakCount } from './progress.js';

const main = document.getElementById('main');
const header = document.querySelector('.site-header');
const footer = document.querySelector('.site-footer');
const homeMarkup = [...main.children];
let unitPromise;

const loadUnit = () =>
  (unitPromise ??= fetch('/data/unit-02.json').then((res) => {
    if (!res.ok) throw new Error('unit');
    return res.json();
  }));

function renderStreak() {
  header.querySelector('.streak')?.remove();
  const badge = streakBadge(streakCount());
  if (badge) header.append(badge);
}

function statusText(lesson, status, isNext) {
  if (status === 'passed') return 'Done';
  if (status === 'review') return 'Coming back for another go';
  if (isNext) return lesson.project ? 'Project, about 5 minutes' : 'About 5 minutes';
  return lesson.skill;
}

async function renderHome() {
  document.title = 'Nine to Fluent: get great results from AI at work';
  header.hidden = false;
  footer.hidden = false;
  main.replaceChildren(...homeMarkup);
  renderStreak();
  const slot = document.getElementById('unit');
  let unit;
  try {
    unit = await loadUnit();
  } catch {
    unitPromise = null;
    slot.replaceChildren(
      h('p', { class: 'note', role: 'alert' }, "We couldn't load the lessons. Check your connection and reload."),
    );
    return;
  }
  const nextId = unit.lessons.find((l) => lessonStatus(l.id) !== 'passed')?.id;
  slot.replaceChildren(
    h(
      'div',
      { class: 'unit-head' },
      h('p', { class: 'eyebrow' }, `Unit ${unit.number}`),
      h('h2', null, unit.title),
      h('p', { class: 'note' }, unit.summary),
    ),
    h(
      'ol',
      { class: 'lesson-list' },
      unit.lessons.map((lesson, i) => {
        const status = lessonStatus(lesson.id);
        const isNext = lesson.id === nextId;
        return h(
          'li',
          null,
          h(
            'a',
            {
              class: `lesson-link${status === 'passed' ? ' is-done' : ''}${isNext ? ' is-next' : ''}`,
              href: `/lesson/${lesson.id}`,
            },
            h('span', { class: 'num', 'aria-hidden': 'true' }, status === 'passed' ? icon('check', 16) : String(i + 1)),
            h(
              'span',
              { class: 'text' },
              h('span', { class: 'title' }, lesson.title),
              h('span', { class: 'meta' }, statusText(lesson, status, isNext)),
            ),
            h('span', { class: 'go' }, icon('arrow', 18)),
          ),
        );
      }),
    ),
  );
}

async function renderLesson(id) {
  header.hidden = true;
  footer.hidden = true;
  main.replaceChildren(h('p', { class: 'status', role: 'status' }, h('span', { class: 'dot' }), 'Opening the lesson'));
  try {
    const [unit, { mountLesson }] = await Promise.all([loadUnit(), import('./lesson.js')]);
    const lesson = unit.lessons.find((l) => l.id === id);
    if (!lesson) return navigate('/', true);
    mountLesson({ root: main, unit, lesson, navigate });
  } catch {
    unitPromise = null;
    main.replaceChildren(
      h('p', { class: 'note', role: 'alert' }, "We couldn't open that lesson. Check your connection and try again."),
      h('a', { class: 'btn is-outline', href: '/' }, 'Back to lessons'),
    );
  }
}

async function renderFix() {
  header.hidden = true;
  footer.hidden = true;
  main.replaceChildren(h('p', { class: 'status', role: 'status' }, h('span', { class: 'dot' }), 'Opening Fix'));
  try {
    const { mountFix } = await import('./fix.js');
    mountFix({ root: main });
  } catch {
    main.replaceChildren(
      h('p', { class: 'note', role: 'alert' }, "We couldn't open Fix. Check your connection and try again."),
      h('a', { class: 'btn is-outline', href: '/' }, 'Back home'),
    );
  }
}

function route() {
  const match = /^\/lesson\/([\w-]+)\/?$/.exec(location.pathname);
  window.scrollTo(0, 0);
  if (/^\/fix\/?$/.test(location.pathname)) return renderFix();
  return match ? renderLesson(match[1]) : renderHome();
}

export function navigate(path, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', path);
  return route();
}

document.addEventListener('click', (event) => {
  const link = event.target.closest?.('a[href^="/"]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  navigate(link.getAttribute('href'));
});
window.addEventListener('popstate', route);

route();
