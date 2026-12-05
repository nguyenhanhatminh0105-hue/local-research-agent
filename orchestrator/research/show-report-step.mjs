// Prints one report step's JSON from a capture, compactly: verdict, items, rejected, places.
//   node research/show-report-step.mjs <log.jsonl> <n>   (n = 1 for the first report step)
import { readFileSync } from 'node:fs';
import { extractJson, normalizeReport } from '../../opera-side-chat/extension/src/report/schema.js';
let inp = ''; const outs = [];
for (const line of readFileSync(process.argv[2], 'utf8').split('\n')) {
  if (!line.trim().startsWith('{')) continue;
  const d = JSON.parse(line).data ?? {};
  if (d.type === 'llm.prediction.input') inp = d.input ?? '';
  if (d.type === 'llm.prediction.output' && inp.includes('# Research step: report')) outs.push(d.output);
}
const r = normalizeReport(extractJson(outs[Number(process.argv[3]) - 1].replace(/^[\s\S]*<\/think>/, '')));
const short = (s, n = 140) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n);
console.log('VERDICT:', r.verdict?.decision, 'item', r.verdict?.item, '|', short(r.verdict?.reason, 400));
console.log('\nITEMS:');
for (const [i, it] of (r.items ?? []).entries()) console.log(`${i + 1}. ${short(it.name, 70)} | ${short(it.where ?? it.site, 40)} | price ${it.price} | total ${it.total} | ${short(it.totalBreakdown, 90)} | ${short(it.link, 90)}`);
console.log('\nREJECTED:');
for (const it of r.rejected ?? []) console.log(`- ${short(it.name, 60)} | ${short(it.where ?? it.site, 30)} | ${it.total ?? it.price} | ${short(it.reason, 110)}`);
console.log('\nPLACES:');
for (const p of r.places ?? []) console.log(`- ${short(p.site ?? p.name, 34)} | ${p.result} | ${short(p.note, 80)} | ${short(p.url, 70)}`);
