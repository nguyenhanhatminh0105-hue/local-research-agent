// Live monitor for the local model: one line per model step, from LM Studio's own log stream.
//
//   node monitor.mjs                 follow live (starts `lms log stream`), Ctrl+C for a summary
//   node monitor.mjs --file <jsonl>  replay a saved capture
//
// Each line: time, job (side chat / research worker / planner / report / coding), seconds since the
// previous step of that job, prompt size, and what the model did. Flags mark the patterns behind
// the failures seen so far:
//   REPEAT     the same action twice in a row (stuck clicking one element)
//   REVISIT    the same click as one of the last 4 steps (re-opened a listing it already read)
//   BIG        prompt over ~24k tokens (the 32k context filled up and cut the final answer)
//   NARRATES   more than 1,500 characters of prose before acting (spends the reply budget)
//   CUT-OFF    ended without a tool call and without a report (the "Let me open..." ending)
//   LOOP       the same 300 characters repeated in the reply

import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

const file = process.argv.includes('--file') ? process.argv[process.argv.indexOf('--file') + 1] : null;
const TOKENS_PER_CHAR = 1 / 3.5; // measured on this model's research prompts (about 3.5 characters per token)

function jobOf(input) {
  if (input.includes('# Research step: plan')) return 'planner';
  if (input.includes('# Research step: one site')) return 'worker';
  if (input.includes('# Research step: report')) return 'report';
  if (input.includes('# Research step: check')) return 'check';
  if (input.includes("side panel of the user's browser")) return 'side chat';
  if (input.includes('careful senior JavaScript engineer')) return 'coding';
  return 'other';
}

function looping(text, tail = 300) {
  const t = text.trimEnd();
  if (t.length < tail * 4) return false;
  const last = t.slice(-tail);
  let n = 0;
  for (let i = t.indexOf(last); i >= 0 && i < t.length - tail; i = t.indexOf(last, i + 1)) n++;
  return n >= 2;
}

const lastAt = new Map();
const recent = new Map();
const labels = new Map(); // key -> short label, for STUCK lines
const finished = new Set(); // worker keys that gave their closing reply
const stats = { steps: 0, flags: {}, byJob: {} };
let pending = null;

// STUCK: a site agent with no step for 3 minutes while it hasn't closed. On 2026-11-29 a Best Buy
// page stopped answering twice and held its agent (and the whole run) until its window was closed;
// the other agent kept going, so a whole-run "no step" alarm never fired.
const STUCK_MS = 180000;
const warned = new Set();
function checkStuck(now = Date.now()) {
  for (const [key, at] of lastAt) {
    if (!key.startsWith('worker:') || finished.has(key) || now - at < STUCK_MS || warned.has(`${key}@${at}`)) continue;
    warned.add(`${key}@${at}`);
    console.log(`${new Date(now).toLocaleTimeString()}  STUCK ${labels.get(key)}: no step for ${Math.round((now - at) / 1000)}s (last: ${(recent.get(key) ?? []).at(-1)?.slice(0, 60)})`);
  }
}

// `lm` is LM Studio's own record of the step: real prompt tokens, the wait before the first
// token (reading the prompt) and the time spent writing. Older captures without it fall back to
// an estimate from the prompt's length.
function onStep(at, input, output, lm = {}) {
  if (file) checkStuck(at); // replays use the log's own clock
  const job = jobOf(input);
  // The worker prompt names its site; show it so parallel workers can be told apart.
  const site = job === 'worker' ? /Site: (.+)/.exec(input)?.[1]?.trim() : null;
  const key = site ? `${job}:${site}` : job;
  // Short labels, so parallel workers stay apart in the 22-character column.
  const SHORT = { Saskatchewan: 'SK', Alberta: 'AB', Manitoba: 'MB' };
  const label = site
    ? site.replace(/^Facebook Marketplace/, 'FB').replace(/^Reddit r\/CanadianHardwareSwap.*/, 'Reddit HWS').replace(/\((\w+)\)/, (_, p) => SHORT[p] ?? p)
    : job;
  const gap = lastAt.has(key) ? Math.round((at - lastAt.get(key)) / 1000) : null;
  lastAt.set(key, at);
  const call = /<function=([\w_]+)>([\s\S]*?)<\/function>/.exec(output);
  const params = call ? Object.fromEntries([...call[2].matchAll(/<parameter=([\w_]+)>\s*([\s\S]*?)\s*<\/parameter>/g)].map((m) => [m[1], m[2].slice(0, 80)])) : null;
  const action = call ? `${call[1]} ${JSON.stringify(params)}` : /\{\s*"(verdict|items|places|mustHaves|site)"/.test(output) ? 'JSON result' : 'ANSWER';
  const answerText = output.replace(/^[\s\S]*<\/think>/, '').replace(/<tool_call>[\s\S]*$/, '').trim();
  const flags = [];
  const history = recent.get(key) ?? [];
  // REPEAT: the same action twice in a row (stuck on one element). REVISIT: the same click as one of
  // the last 4 steps, after re-opening the search (forgot it already opened that listing). A go_back
  // or scroll between listings is routine, so those only count when back to back.
  if (call && history.at(-1) === action) flags.push('REPEAT');
  else if (call?.[1] === 'click' && history.includes(action)) flags.push('REVISIT');
  const promptTokens = lm.promptTokensCount ?? Math.round(input.length * TOKENS_PER_CHAR);
  if (promptTokens > 24000) flags.push('BIG');
  if (answerText.length > 1500 && call) flags.push('NARRATES');
  if (!call && action === 'ANSWER' && (job === 'side chat' || job === 'worker')) flags.push('CUT-OFF');
  if (looping(output)) flags.push('LOOP');
  recent.set(key, [...history, action].slice(-4));
  labels.set(key, label);
  if (job === 'worker' && !call) finished.add(key);
  else if (job === 'worker') finished.delete(key); // a re-run of the same site starts over
  stats.steps++;
  stats.byJob[job] = (stats.byJob[job] ?? 0) + 1;
  for (const f of flags) stats.flags[f] = (stats.flags[f] ?? 0) + 1;
  const time = new Date(at).toLocaleTimeString();
  const tokens = Math.round(promptTokens / 100) / 10;
  const wait = lm.timeToFirstTokenSec;
  const timing = wait == null ? '' : ` wait ${Math.round(wait)}s write ${Math.round((lm.totalTimeSec ?? wait) - wait)}s`;
  console.log(`${time}  ${label.padEnd(22).slice(0, 22)} ${gap === null ? '   -' : `${String(gap).padStart(3)}s`}  ${String(tokens).padStart(5)}k tok${timing}  ${action.slice(0, 90)}${flags.length ? `   << ${flags.join(' ')}` : ''}`);
}

function onLine(line) {
  if (!line.trim().startsWith('{')) return;
  let ev;
  try {
    ev = JSON.parse(line);
  } catch {
    return;
  }
  const d = ev.data ?? {};
  if (d.type === 'llm.prediction.input') pending = { at: ev.timestamp, input: d.input ?? '' };
  if (d.type === 'llm.prediction.output' && pending) {
    onStep(ev.timestamp, pending.input, d.output ?? '', d.stats ?? {});
    pending = null;
  }
}

function summary() {
  console.log(`\n${stats.steps} steps. By job: ${Object.entries(stats.byJob).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}. Flags: ${Object.entries(stats.flags).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}.`);
}

console.log('time        job                     gap   prompt     action');
if (file) {
  const rl = createInterface({ input: createReadStream(file, 'utf8') });
  rl.on('line', onLine);
  rl.on('close', summary);
} else {
  const lms = spawn(`${process.env.USERPROFILE}\\.lmstudio\\bin\\lms.exe`, ['log', 'stream', '--source', 'model', '--json'], { stdio: ['ignore', 'pipe', 'ignore'] });
  createInterface({ input: lms.stdout }).on('line', onLine);
  setInterval(() => checkStuck(), 30000);
  process.on('SIGINT', () => {
    summary();
    lms.kill();
    process.exit(0);
  });
}
