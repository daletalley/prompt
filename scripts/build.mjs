// Writes the browser-safe lesson data: no answer keys, no judge questions.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { units, publicUnit } from '../src/server/lessons.mjs';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/data');
mkdirSync(out, { recursive: true });
for (const unit of units) {
  writeFileSync(path.join(out, `${unit.id}.json`), JSON.stringify(publicUnit(unit)));
}
console.log(`Built ${units.length} unit file(s) in public/data`);
