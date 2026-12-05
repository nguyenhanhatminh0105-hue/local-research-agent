// Prints the planner's and the report step's replies (and each site agent's closing line) from a
// log capture, so a staged run can be checked without opening the panel.
//   node research/staged-outputs.mjs <log.jsonl>
import { readFileSync } from 'node:fs';

const lines = readFileSync(process.argv[2], 'utf8').split('\n').filter((l) => l.trim().startsWith('{'));
let input = null;
for (const line of lines) {
  let ev;
  try {
    ev = JSON.parse(line);
  } catch {
    continue;
  }
  const d = ev.data ?? {};
  if (d.type === 'llm.prediction.input') input = d.input ?? '';
  if (d.type !== 'llm.prediction.output' || !input) continue;
  const out = (d.output ?? '').replace(/^[\s\S]*<\/think>/, '').trim();
  const step = /# Research step: (plan|one site|check|report)/.exec(input)?.[1];
  const site = /Site: (.+)/.exec(input)?.[1]?.trim();
  if (step === 'plan' || step === 'report') console.log(`\n===== ${step} =====\n${out}`);
  if (step === 'one site' && !/<tool_call>/.test(d.output ?? '')) console.log(`\n----- ${site} finished -----\n${out.slice(0, 600)}`);
  if (step === 'check' && !/<tool_call>/.test(d.output ?? '')) console.log(`\n----- check finished -----\n${out.slice(0, 300)}`);
  input = null;
}
