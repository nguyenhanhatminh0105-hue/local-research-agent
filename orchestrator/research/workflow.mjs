// Where the time goes in a run: per model request, how many prompt tokens were processed (and how
// long that took), how many tokens were generated (and how long), from LM Studio's server log.
//   node research/workflow.mjs <server log> <from HH:MM> <to HH:MM>
import { readFileSync } from 'node:fs';

const [file, from, to] = process.argv.slice(2);
const inRange = (line) => {
  const m = /^\[\d{4}-\d\d-\d\d (\d\d:\d\d):\d\d\]/.exec(line);
  return m ? m[1] >= from && m[1] <= to : null;
};
const tasks = new Map();
let current = null;
let keep = false;
for (const line of readFileSync(file, 'utf8').split('\n')) {
  const r = inRange(line);
  if (r !== null) keep = r;
  if (!keep) continue;
  const pp = /task (\d+) \| prompt processing, n_tokens = +(\d+), progress = ([\d.]+), t = +([\d.]+) s/.exec(line);
  if (pp) {
    const t = tasks.get(pp[1]) ?? { id: pp[1] };
    t.promptTokens = Math.round(Number(pp[2]) / Number(pp[3]));
    t.promptSeconds = Number(pp[4]) / Number(pp[3]);
    tasks.set(pp[1], t);
    current = pp[1];
  }
  const gen = /task (\d+) \| n_gen = +(\d+), tg = +([\d.]+) t\/s/.exec(line);
  if (gen) {
    const t = tasks.get(gen[1]) ?? { id: gen[1] };
    t.genTokens = Number(gen[2]);
    t.genRate = Number(gen[3]);
    tasks.set(gen[1], t);
  }
  const rel = /release: id +\d+ \| task (\d+) \| stop processing: n_tokens = (\d+)/.exec(line);
  if (rel) {
    const t = tasks.get(rel[1]) ?? { id: rel[1] };
    t.totalTokens = Number(rel[2]);
    tasks.set(rel[1], t);
  }
}
const rows = [...tasks.values()].filter((t) => t.totalTokens);
let pSec = 0;
let gSec = 0;
let pTok = 0;
let gTok = 0;
for (const t of rows) {
  const generated = Math.max(0, t.totalTokens - (t.promptTokens ?? 0));
  const gs = t.genRate ? generated / t.genRate : 0;
  pSec += t.promptSeconds ?? 0;
  gSec += gs;
  pTok += t.promptTokens ?? 0;
  gTok += generated;
  console.log(`task ${t.id}: context ${t.totalTokens} tokens, prompt processed ${t.promptTokens ?? 0} (${Math.round(t.promptSeconds ?? 0)} s), generated ${generated} (${Math.round(gs)} s)`);
}
console.log(`\n${rows.length} requests: prompt processing ${Math.round(pSec)} s for ${pTok} tokens, generation ${Math.round(gSec)} s for ${gTok} tokens`);
console.log(`average context ${Math.round(rows.reduce((s, t) => s + t.totalTokens, 0) / rows.length)} tokens; largest ${Math.max(...rows.map((t) => t.totalTokens))}`);
