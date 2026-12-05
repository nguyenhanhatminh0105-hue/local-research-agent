// Re-runs only the report step of a staged search, from a log capture, when the panel's report was
// cut off (on 2026-11-29 the report step thought for 36,000 characters, hit its 12,000-token limit
// and wrote 79 characters of JSON). Sends the same system prompt and notes again, with thinking off
// by default, then checks the result with the extension's own report checks.
//   node research/rerun-report.mjs <log.jsonl> [--think] [--nth N] [--out report.json]
// --nth picks which report step in the capture (1 = first, default: the last one).

import { readFileSync, writeFileSync } from 'node:fs';
import { extractJson, validateReport, normalizeReport, groundReport, VisitLedger } from '../../opera-side-chat/extension/src/report/schema.js';

const args = process.argv.slice(2);
const file = args[0];
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const think = args.includes('--think');
const nth = Number(flag('--nth') ?? 0);
const outFile = flag('--out') ?? file.replace(/\.jsonl$/, `-report${nth || ''}.json`);
if (!file) throw new Error('usage: node research/rerun-report.mjs <log.jsonl> [--think] [--nth N] [--out file]');

// Every report-step prompt in the capture, and every page any agent opened (for the link check).
const inputs = [];
const ledger = new VisitLedger();
for (const line of readFileSync(file, 'utf8').split('\n')) {
  if (!line.trim().startsWith('{')) continue;
  const d = JSON.parse(line).data ?? {};
  if (d.type !== 'llm.prediction.input') continue;
  if (d.input.includes('# Research step: report')) inputs.push(d.input);
  for (const m of d.input.matchAll(/^URL: (https?:\S+)/gm)) ledger.add(m[1]);
  for (const m of d.input.matchAll(/\[earlier page: (https?:\S+)/g)) ledger.add(m[1]);
}
const input = nth ? inputs[nth - 1] : inputs.at(-1);
if (!input) throw new Error('no report step in this capture');

// The capture is the rendered chat template: <|im_start|>role\n...<|im_end|>
const messages = [...input.matchAll(/<\|im_start\|>(system|user)\n([\s\S]*?)<\|im_end\|>/g)].map(([, role, content]) => ({ role, content }));

const started = Date.now();
const res = await fetch('http://127.0.0.1:1234/v1/chat/completions', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ model: 'qwen/qwen3.5-27b', messages, max_tokens: 12000, stream: false, ...(think ? {} : { reasoning_effort: 'none' }) }),
});
const json = await res.json();
const choice = json.choices?.[0];
const final = choice?.message?.content ?? '';
console.log(`finish=${choice?.finish_reason} tokens=${json.usage?.completion_tokens} seconds=${Math.round((Date.now() - started) / 1000)}`);
writeFileSync(outFile.replace(/\.json$/, '.raw.txt'), final);

let parsed;
try {
  parsed = extractJson(final);
} catch {
  console.log('NOT VALID JSON (cut off?) - raw reply saved next to the output');
  process.exit(1);
}
const normalized = normalizeReport(parsed);
const check = validateReport(normalized);
console.log(check.ok ? 'report checks: OK' : `report checks FAILED: ${check.errors.join('; ')}`);
const { report, unverified } = groundReport(normalized, ledger);
writeFileSync(outFile, JSON.stringify({ report, unverified }, null, 1));
console.log(`unverified links: ${unverified.length}${unverified.length ? ` (${unverified.map((u) => u.name ?? u).join('; ')})` : ''}`);
console.log(`saved ${outFile}`);
