import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const contentDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../content');

export const units = readdirSync(contentDir)
  .filter((name) => name.endsWith('.json'))
  .sort()
  .map((name) => JSON.parse(readFileSync(path.join(contentDir, name), 'utf8')));

const byId = new Map();
for (const unit of units) for (const lesson of unit.lessons) byId.set(lesson.id, { ...lesson, unitId: unit.id });

export const getLesson = (id) => byId.get(id) ?? null;

/** Changes whenever a lesson's task, material or rubric changes, so cached runs and grades expire with it. */
export function lessonVersion(lesson) {
  const { task, attached, criteria } = lesson;
  return createHash('sha256').update(JSON.stringify({ task, attached, criteria })).digest('hex').slice(0, 12);
}

/** What the browser is allowed to see: no answer keys, no judge questions. */
export function publicUnit(unit) {
  return {
    id: unit.id,
    number: unit.number,
    title: unit.title,
    summary: unit.summary,
    lessons: unit.lessons.map((l) => ({
      id: l.id,
      title: l.title,
      skill: l.skill,
      project: Boolean(l.project),
      teach: l.teach,
      limits: l.limits,
      task: l.task,
      attachedLabel: l.attachedLabel,
      attached: l.attached,
      known: l.known,
      knownLabel: l.knownLabel ?? '',
      placeholder: l.placeholder,
      hint: l.hint,
      criteria: l.criteria.map((c) => ({ id: c.id, label: c.label })),
    })),
  };
}
