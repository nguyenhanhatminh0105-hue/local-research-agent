// A/B test of another model against a recorded staged search, without the browser: replays recorded
// steps (the exact rendered prompts from a `lms log stream --source model --json` capture) through
// /v1/completions, one at a time, and compares each reply with what the recorded model did.
//   node research/moe-ab.mjs <raw.jsonl> --model <id> [--sample 40] [--offset 0] [--skip report,check,plan] [--no-think site,plan] [--out results.json]
// --no-think: replay those step kinds with thinking off (the empty think block the chat template writes then).
// Steps: every plan step, an even sample of site-agent steps, the last check step, the last report step.
// Speed: time to first token (reading the prompt) and writing speed, measured from the stream.
// Same chat template family only (Qwen3.5 / 3.6 / 4 share <|im_start|> and <function=...> calls).

import { readFileSync, writeFileSync } from 'node:fs';
import { extractJson, validateReport, normalizeReport } from '../../opera-side-chat/extension/src/report/schema.js';

const args = process.argv.slice(2);
const flag = (name, dflt) => (args.includes(name) ? args[args.indexOf(name) + 1] : dflt);
const file = args[0];
const model = flag('--model');
const sample = Number(flag('--sample', 40));
const outFile = flag('--out', `ab-${String(model).replace(/[^\w.-]+/g, '_')}.json`);
if (!file || !model) throw new Error('usage: node research/moe-ab.mjs <raw.jsonl> --model <id> [--sample 40] [--out file]');

// LM Studio logs a step's input and output together when the step completes, so they pair up in order.
const pairs = [];
const lines = readFileSync(file, 'utf8').split('\n').filter((l) => l.trim().startsWith('{'));
for (let i = 0; i < lines.length - 1; i++) {
  const a = JSON.parse(lines[i]).data ?? {};
  if (a.type !== 'llm.prediction.input') continue;
  const b = JSON.parse(lines[i + 1]).data ?? {};
  if (b.type !== 'llm.prediction.output') continue;
  const kind = (a.input.match(/# Research step: (plan|one site|check|report)/) ?? [])[1];
  if (kind) pairs.push({ kind, input: a.input, recorded: b.output, recordedStats: b.stats });
}
const of = (k) => pairs.filter((p) => p.kind === k);
const site = of('one site');
const step = Math.max(1, Math.floor(site.length / sample));
const skipKinds = String(flag('--skip', '')).split(',').filter(Boolean); // e.g. --skip report,check
// --offset N picks a different, equally spread set of site steps, so two replays can run side by side.
const offset = Number(flag('--offset', 0)) % step;
const picked = [...of('plan'), ...site.filter((_, i) => i % step === offset).slice(0, sample), ...of('check').slice(-1), ...of('report').slice(-1)].filter((p) => !skipKinds.some((k) => p.kind.includes(k)));

const call = (text) => {
  const m = String(text).match(/<function=([\w-]+)>([\s\S]*?)<\/function>/);
  if (!m) return null;
  const params = Object.fromEntries([...m[2].matchAll(/<parameter=([\w-]+)>\n?([\s\S]*?)\n?<\/parameter>/g)].map(([, k, v]) => [k, v.trim()]));
  return { name: m[1], params };
};
const afterThink = (t) => String(t).split('</think>').at(-1).trim();
const jsonLine = (t) => { try { return extractJson(afterThink(t)); } catch { return null; } };

async function complete(prompt, maxTokens) {
  const started = performance.now();
  let first = null, text = '', usage = null, finish = null;
  const res = await fetch('http://127.0.0.1:1234/v1/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, prompt, max_tokens: maxTokens, stream: true, stream_options: { include_usage: true } }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  const dec = new TextDecoder(); let buf = '';
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
      if (!line.startsWith('data:') || line === 'data: [DONE]') continue;
      const j = JSON.parse(line.slice(5));
      const piece = j.choices?.[0]?.text ?? '';
      if (piece && first === null) first = performance.now();
      text += piece;
      if (j.choices?.[0]?.finish_reason) finish = j.choices[0].finish_reason;
      if (j.usage) usage = j.usage;
    }
  }
  const end = performance.now();
  return { text, finish, usage, ttft: ((first ?? end) - started) / 1000, total: (end - started) / 1000 };
}

const noThink = String(flag('--no-think', '')).split(',').filter(Boolean);
const promptFor = (p) => (noThink.some((k) => p.kind.includes(k)) ? p.input.replace(/<think>\n$/, '<think>\n\n</think>\n\n') : p.input);

const results = [];
for (const [n, p] of picked.entries()) {
  const r = await complete(promptFor(p), p.kind === 'report' ? 12000 : 2000);
  const rec = call(p.recorded), got = call(r.text);
  const row = { n, kind: p.kind, finish: r.finish, ttft: +r.ttft.toFixed(2), total: +r.total.toFixed(2), promptTokens: r.usage?.prompt_tokens, outTokens: r.usage?.completion_tokens, recorded: rec?.name ?? (jsonLine(p.recorded) ? 'JSON' : 'text'), got: got?.name ?? (jsonLine(r.text) ? 'JSON' : 'text') };
  row.sameAction = row.recorded === row.got;
  if (rec && got && rec.name === got.name) row.sameTarget = JSON.stringify(rec.params) === JSON.stringify(got.params);
  if (p.kind === 'report') {
    const j = jsonLine(r.text);
    const v = j ? validateReport(normalizeReport(j)) : { ok: false, errors: ['not JSON'] };
    row.reportOk = v.ok; row.reportErrors = v.errors?.slice(0, 3);
  }
  row.reply = p.kind === 'report' ? r.text : r.text.slice(0, 600); // a whole report, to compare its contents
  row.recordedReply = String(p.recorded).slice(0, 600);
  results.push(row);
  console.log(`${String(n).padStart(3)} ${p.kind.padEnd(8)} ttft ${row.ttft}s total ${row.total}s out ${row.outTokens} | 27B: ${row.recorded} -> ${model}: ${row.got}${row.sameTarget === false ? ' (other target)' : ''}${p.kind === 'report' ? ` report ${row.reportOk ? 'OK' : 'FAILED ' + row.reportErrors}` : ''}`);
}

const siteRows = results.filter((r) => r.kind === 'one site');
const sum = (rows, k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
const summary = {
  model, noThink, steps: results.length,
  siteSameAction: `${siteRows.filter((r) => r.sameAction).length}/${siteRows.length}`,
  siteSameTarget: `${siteRows.filter((r) => r.sameTarget).length}/${siteRows.filter((r) => r.sameTarget !== undefined).length}`,
  siteNoCallNoJson: siteRows.filter((r) => r.got === 'text').length,
  avgTtft: +(sum(results, 'ttft') / results.length).toFixed(2),
  promptTokPerSec: Math.round(sum(results, 'promptTokens') / sum(results, 'ttft')),
  writeTokPerSec: Math.round(sum(results, 'outTokens') / (sum(results, 'total') - sum(results, 'ttft'))),
  avgOutTokens: Math.round(sum(results, 'outTokens') / results.length),
  totalMinutes: +(sum(results, 'total') / 60).toFixed(1),
  report: results.filter((r) => r.kind === 'report').map((r) => (r.reportOk ? 'OK' : `FAILED ${r.reportErrors}`)),
};
console.log(summary);
writeFileSync(outFile, JSON.stringify({ summary, results }, null, 1));
