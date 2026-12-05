import { readFileSync } from 'node:fs';
import { extractJson, validateReport, normalizeReport } from '../../opera-side-chat/extension/src/report/schema.js';
let inp = ''; const outs = [];
for (const line of readFileSync(process.argv[2], 'utf8').split('\n')) {
  if (!line.trim().startsWith('{')) continue;
  const d = JSON.parse(line).data ?? {};
  if (d.type === 'llm.prediction.input') inp = d.input ?? '';
  if (d.type === 'llm.prediction.output' && inp.includes('# Research step: report')) outs.push({ out: d.output, stats: d.stats, nudged: inp.includes('cut off') || inp.split('<|im_start|>').length > 4 });
}
outs.forEach((o, i) => {
  const answer = o.out.replace(/^[\s\S]*<\/think>/, '').trim();
  let verdict = 'not JSON';
  try { const r = normalizeReport(extractJson(answer)); const c = validateReport(r); verdict = c.ok ? `valid: ${r.verdict?.decision} item ${r.verdict?.item}, ${r.items?.length} items, ${r.rejected?.length} rejected` : `invalid: ${c.errors.slice(0, 3).join('; ')}`; } catch {}
  console.log(`#${i + 1} stop=${o.stats?.stopReason} tokens=${o.stats?.predictedTokensCount} turns=${o.nudged ? 'nudge' : 'first'} answerChars=${answer.length} -> ${verdict}`);
});
