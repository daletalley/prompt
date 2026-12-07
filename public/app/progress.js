// Progress lives in this browser until accounts arrive. Storage can be
// blocked (private windows), so every read and write is guarded and the app
// works without it.

const KEY = 'ntf:v1';
const empty = () => ({ lessons: {}, streak: { count: 0, last: '' }, drafts: {} });

let state = load();

function load() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return parsed && typeof parsed === 'object' ? { ...empty(), ...parsed } : empty();
  } catch {
    return empty();
  }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Nothing to do: progress simply lasts for this visit.
  }
}

const day = (offset = 0) => {
  const d = new Date(Date.now() + offset * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const lessonStatus = (id) => state.lessons[id]?.status ?? null;

/** A streak only counts if it was kept up yesterday or today. */
export function streakCount() {
  const { count, last } = state.streak;
  return last === day() || last === day(-1) ? count : 0;
}

/** status: 'passed', or 'review' when the learner moved on and the skill should come back. */
export function recordLesson(id, status, attempts) {
  const previous = state.lessons[id]?.status;
  state.lessons[id] = { status: previous === 'passed' ? 'passed' : status, attempts, at: day() };
  if (state.streak.last !== day()) {
    state.streak = { count: state.streak.last === day(-1) ? state.streak.count + 1 : 1, last: day() };
  }
  delete state.drafts[id];
  save();
}

export const getDraft = (id) => state.drafts[id] ?? '';

export function setDraft(id, text) {
  state.drafts[id] = text.slice(0, 1500);
  save();
}
