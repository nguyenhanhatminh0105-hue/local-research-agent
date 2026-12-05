// Checks the loop detector on real replies: one that looped, and normal ones that must not trip it.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { isLooping } from './lib.mjs';
const reasoningOf = (file) => {
  const text = readFileSync(file, 'utf8');
  return text.slice(text.indexOf('# Reasoning') + 11, text.indexOf('# Answer'));
};

const looped = reasoningOf('fixtures/looping-reasoning.md');
assert.equal(isLooping(looped), true, 'the 69k-character looping reply must be caught');
// It must be caught early, not at the end: find the first point where the detector trips.
let at = 0;
for (let n = 1500; n <= looped.length; n += 1500) if (isLooping(looped.slice(0, n))) { at = n; break; }
assert.ok(at > 0 && at < 12000, `caught after ${at} characters`);

let normal = 0;
const replies = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? replies(join(dir, e.name)) : e.name.endsWith('.reply.md') ? [join(dir, e.name)] : []));
for (const path of replies('tasks/runs')) {
  {
    const text = readFileSync(path, 'utf8');
    if (/finish: (length|loop)/.test(text)) continue; // known loops and cut-offs are not "normal"
    if (text.length < 2000) continue;
    assert.equal(isLooping(reasoningOf(path)), false, `false alarm on ${path}`);
    normal++;
  }
}
assert.ok(normal >= 10, `checked ${normal} normal replies`);
assert.equal(isLooping('short'), false);
console.log(`loop detector OK: caught the loop after ${at} characters; no false alarms on ${normal} normal replies`);
