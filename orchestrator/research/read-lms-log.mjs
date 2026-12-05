// Turns the `lms log stream --source model --json` capture into one line per model step:
// prompt size, what the model did (tool call or answer), and its words. Also writes the full
// steps to a JSON file for review.
//   node research/read-lms-log.mjs <log.jsonl> [byte offset] [--only-side-chat] [--out file.json]
import { openSync, readSync, fstatSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const [file, offsetArg] = args;
const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
const fd = openSync(file, 'r');
const size = fstatSync(fd).size;
const offset = Number(offsetArg ?? 0);
const buf = Buffer.alloc(size - offset);
readSync(fd, buf, 0, buf.length, offset);
const lines = buf.toString('utf8').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('{'));

const steps = [];
let pending = null;
for (const line of lines) {
  let ev;
  try {
    ev = JSON.parse(line);
  } catch {
    continue;
  }
  const d = ev.data ?? {};
  if (d.type === 'llm.prediction.input') pending = { at: new Date(ev.timestamp).toLocaleTimeString(), input: d.input ?? '' };
  if (d.type === 'llm.prediction.output' && pending) {
    const output = d.output ?? '';
    const call = /<function=([\w_]+)>([\s\S]*?)<\/function>/.exec(output);
    const params = call ? Object.fromEntries([...call[2].matchAll(/<parameter=([\w_]+)>\s*([\s\S]*?)\s*<\/parameter>/g)].map((m) => [m[1], m[2].slice(0, 200)])) : null;
    const sideChat = pending.input.includes("side panel of the user's browser");
    steps.push({ at: pending.at, sideChat, inputChars: pending.input.length, tool: call?.[1] ?? null, params, said: output.replace(/<tool_call>[\s\S]*$/, '').replace(/<\/?think>/g, '').trim(), output });
    pending = null;
  }
}
const shown = args.includes('--only-side-chat') ? steps.filter((s) => s.sideChat) : steps;
shown.forEach((s, i) => {
  const what = s.tool ? `${s.tool} ${JSON.stringify(s.params)}` : 'ANSWER';
  console.log(`${String(i + 1).padStart(3)} ${s.at} in=${s.inputChars} ${what.slice(0, 150)}\n      ${s.said.replace(/\s+/g, ' ').slice(0, 260)}`);
});
if (pending) console.log(`(last request had no output: ${pending.input.length} characters in, ${pending.at})`);
if (out) writeFileSync(out, JSON.stringify(shown, null, 2));
