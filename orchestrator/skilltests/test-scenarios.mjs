// The scorers must fail the model's real bad answers and pass the reviewed, committed versions.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { parseFiles } from '../lib.mjs';
import { scenarios } from './scenarios.mjs';

// The UStudy UI repo these replies were written for (set USTUDY_UI if it lives elsewhere).
const repo = process.env.USTUDY_UI ?? join(homedir(), 'Projects/ustudy-ui');
const show = (rev, p) => execFileSync('git', ['-C', repo, 'show', `${rev}:${p}`], { encoding: 'utf8' });
const fails = (score) => Object.entries(score).filter(([, ok]) => !ok).map(([k]) => k).sort();

// focus-rings: the first run's round-2 answer (hard 32%→35% edge, " min").
const runs = 'tasks/runs/ui-b-focus-rings';
const first = readdirSync(runs).sort()[0];
const bad = readFileSync(join(runs, first, 'round-2.reply.md'), 'utf8').split('# Answer')[1];
const badFiles = Object.fromEntries(parseFiles(bad).map((f) => [f.path, f.body]));
const fStart = { 'web/src/styles/focus.css': show('cb6654a', 'web/src/styles/focus.css') };
// The " min" edit also counts as an unrelated rule change (.lengths span::after).
assert.deepEqual(fails(scenarios['focus-rings'].score(badFiles, fStart)), ["fade is gradual (band of 10 points or more)", "kept content: ' min' as it was", 'no quote-only edits', 'no unrelated rules changed'].sort());
const goodF = { 'web/src/styles/focus.css': show('e94c3b8', 'web/src/styles/focus.css') };
assert.deepEqual(fails(scenarios['focus-rings'].score(goodF, fStart)), []);

// habits-legend: the first answer (values repeated, no border) and the committed one.
const hPath = 'web/src/styles/habits.css';
const hStart = { [hPath]: show('cb6654a', hPath) };
const firstAnswer = hStart[hPath]
  .replace('margin-left: calc(240px + var(--s-5));', 'margin-left: calc(var(--s-5) + 240px + var(--s-5));')
  .replace('margin-right: calc(110px + var(--s-4));', 'margin-right: calc(var(--s-5) + 110px + var(--s-4));');
assert.deepEqual(fails(scenarios['habits-legend'].score({ [hPath]: firstAnswer }, hStart)), ['card measurements live in custom properties', 'legend margins include the 1px border'].sort());
assert.deepEqual(fails(scenarios['habits-legend'].score({ [hPath]: show('c4559b2', hPath) }, hStart)), []);

// assignments-tags: the model's first answer (quotes flattened, "what is due") vs the committed one.
const aJs = 'web/src/pages/assignments.js';
const aCss = 'web/src/styles/assignments.css';
const aStart = { [aJs]: show('cb6654a', aJs), [aCss]: show('cb6654a', aCss) };
const firstC = { [aJs]: readFileSync('fixtures/assignments-flattened.js', 'utf8'), [aCss]: show('7d1015c', aCss) };
assert.deepEqual(fails(scenarios['assignments-tags'].score(firstC, aStart)), ['no other line reworded or removed']);
assert.deepEqual(fails(scenarios['assignments-tags'].score({ [aJs]: show('7d1015c', aJs), [aCss]: show('7d1015c', aCss) }, aStart)), []);
console.log('scenario scorers OK: they fail the real bad answers and pass the reviewed versions');
