// Micro-tests for skill wording: replays a task from its original starting files, several times,
// with a chosen version of the coding skill, and scores every reply against the mistakes the
// model really made. Nothing is written to the project.
//
//   node skilltest.mjs <scenario> --skill <skill dir> --label <name> [--reps 5] [--parallel 1]
//
// Run it only while nothing else uses the model (see the note on --parallel below).
//
// Scenarios live in skilltests/scenarios.mjs. Replies and scores go to skilltests/out/<scenario>/<label>/.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { buildPrompt, parseFiles, streamChatReliably, systemPrompt } from './lib.mjs';
import { scenarios } from './skilltests/scenarios.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const scenario = scenarios[args[0]];
if (!scenario) {
  console.error(`usage: node skilltest.mjs <${Object.keys(scenarios).join('|')}> --skill <dir> --label <name> [--reps 5] [--parallel 2]`);
  process.exit(2);
}
const skillDir = resolve(opt('--skill', join(process.env.USERPROFILE, '.lmstudio', 'skills', 'coding')));
const label = opt('--label', 'current');
const reps = Number(opt('--reps', 5));
// One request at a time by default: with the model loaded at 32k context, LM Studio shares that
// context between all running requests, and two large ones overflow it (both get killed).
const parallel = Number(opt('--parallel', 1));

const task = JSON.parse(readFileSync(scenario.task, 'utf8'));
const repo = resolve(task.repo);
const show = (path) => execFileSync('git', ['-C', repo, 'show', `${scenario.base}:${path}`], { encoding: 'utf8' });
const start = Object.fromEntries(task.writable.map((p) => [p, show(p)]));
const prompt = buildPrompt({
  brief: readFileSync(resolve(dirname(scenario.task), task.brief), 'utf8'),
  context: (task.context ?? []).map((p) => [p, show(p)]),
  writable: Object.entries(start),
});
// --checklist: the answer format asks for a requirements checklist before the files.
const system = systemPrompt(skillDir, { checklist: args.includes('--checklist') });
const outDir = join('skilltests', 'out', args[0], label);
mkdirSync(outDir, { recursive: true });

const results = [];
let next = 0;
async function worker() {
  while (next < reps) {
    const rep = ++next;
    const t0 = Date.now();
    // Transport failures are retried, so a score is always the model's real answer.
    const reply = await streamChatReliably({ system, prompt, maxTokens: task.maxTokens ?? 16000 }, { onRetry: (err) => console.log(`  ${label} rep ${rep}: LM Studio problem (${err.message}), retrying`) });
    const files = Object.fromEntries(parseFiles(reply.content).map((f) => [f.path, f.body]));
    const score = reply.finish === 'stop' ? scenario.score(files, start) : { [`answered (finish=${reply.finish})`]: false };
    const seconds = Math.round((Date.now() - t0) / 1000);
    results.push({ rep, seconds, finish: reply.finish, score });
    writeFileSync(join(outDir, `rep-${rep}.md`), `<!-- finish ${reply.finish}, ${seconds} s -->\n${JSON.stringify(score, null, 2)}\n\n# Reasoning\n\n${reply.reasoning}\n\n# Answer\n\n${reply.content}`);
    const failed = Object.entries(score).filter(([, ok]) => !ok).map(([k]) => k);
    console.log(`  ${label} rep ${rep}: ${seconds} s, ${failed.length ? `FAIL ${failed.join('; ')}` : 'all pass'}`);
  }
}
console.log(`${args[0]} × ${reps} with ${label} (${skillDir})`);
await Promise.all(Array.from({ length: parallel }, worker));

const rules = [...new Set(results.flatMap((r) => Object.keys(r.score)))];
const table = rules.map((rule) => `${String(results.filter((r) => r.score[rule] === true).length).padStart(2)}/${reps}  ${rule}`);
const allPass = results.filter((r) => Object.values(r.score).every(Boolean)).length;
const summary = `${args[0]} with ${label}: ${allPass}/${reps} replies pass every rule\n${table.join('\n')}`;
writeFileSync(join(outDir, 'summary.txt'), `${summary}\n`);
writeFileSync(join(outDir, 'results.json'), JSON.stringify(results, null, 2));
console.log(`\n${summary}`);
