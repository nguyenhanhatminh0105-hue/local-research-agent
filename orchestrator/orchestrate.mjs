// Has the local model (LM Studio) implement a task until the project's checks pass.
//
//   node orchestrate.mjs <task.json> [--feedback review.md] [--rounds N]
//
// Each round is stateless, to fit the model's 32k-token memory: it gets the brief, the
// read-only context files, the current version of every file it may write, and (after the
// first round) the failing check output or a reviewer's notes. It answers with whole files.
// Only files listed as writable are accepted. Every round is logged to runs/<task>/.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { MODEL, buildPrompt as buildTaskPrompt, keepTypography, parseFiles, streamChatReliably, systemPrompt } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : null;
};
const feedbackFile = flag('--feedback');
const roundsArg = flag('--rounds');
const taskFile = resolve(args[0] ?? '');
if (!existsSync(taskFile)) {
  console.error('usage: node orchestrate.mjs <task.json> [--feedback review.md] [--rounds N]');
  process.exit(2);
}

const task = JSON.parse(readFileSync(taskFile, 'utf8'));
const taskDir = dirname(taskFile);
const repo = resolve(task.repo);
const maxRounds = Number(roundsArg ?? task.maxRounds ?? 6);
// One folder per run (runs/<task>/<time>/), so a later run never overwrites an earlier one's evidence.
const runDir = join(taskDir, 'runs', basename(taskFile, '.json'), new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
mkdirSync(runDir, { recursive: true });

const readRepo = (p) => (existsSync(join(repo, p)) ? readFileSync(join(repo, p), 'utf8') : null);
// The committed version too, so typography the model flattened in an earlier run can still be restored.
const committed = (p) => {
  const r = spawnSync('git', ['-C', repo, 'show', `HEAD:${p}`], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout : '';
};
const brief = readFileSync(resolve(taskDir, task.brief), 'utf8');
const writable = new Set(task.writable);

// The @coding skill and its list of known mistakes ride along as standing rules, and the answer
// starts with a requirements checklist (micro-tested 2026-11-22: the 1 px border the brief named
// was left out in 0/5 replies without it and included in 3/5 with it; see FLAWS.md).
const SYSTEM_PROMPT = systemPrompt(undefined, { checklist: true });

const buildPrompt = (notes) =>
  buildTaskPrompt({ brief, context: (task.context ?? []).map((p) => [p, readRepo(p)]), writable: [...writable].map((p) => [p, readRepo(p)]), notes });

// A transport failure (dropped stream, dead engine, context overflow) is retried, not counted as
// a round; if LM Studio stays down the run stops without spending rounds.
async function askReliably(prompt, logName) {
  try {
    return await ask(prompt, logName);
  } catch (err) {
    console.error(`\n${err.message}. Stopping without spending more rounds.`);
    console.error('Check that LM Studio is running, the model is loaded (lms ps), and no other job is using the model at the same time.');
    process.exit(3);
  }
}

async function ask(prompt, logName) {
  const onRetry = (err, attempt, tries) => console.log(`\n  LM Studio problem (${err.message}); waiting 20 s, then retrying (attempt ${attempt}/${tries})`);
  const { content, reasoning, finish, usage } = await streamChatReliably({ system: SYSTEM_PROMPT, prompt, maxTokens: task.maxTokens ?? 20000 }, { onRetry });
  writeFileSync(join(runDir, `${logName}.prompt.md`), prompt);
  writeFileSync(join(runDir, `${logName}.reply.md`), `<!-- finish: ${finish}; tokens: ${JSON.stringify(usage)} -->\n\n# Reasoning\n\n${reasoning}\n\n# Answer\n\n${content}`);
  return { content, finish, usage, reasoningChars: reasoning.length };
}

function runChecks() {
  const results = [];
  for (const command of task.checks) {
    const r = spawnSync(command, { cwd: repo, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    results.push({ command, ok: r.status === 0, output: `${r.stdout ?? ''}${r.stderr ?? ''}` });
    if (r.status !== 0) break;
  }
  return results;
}

// Keeps the useful part of a failing test run: the failure details, not the passing noise.
function summarize(output) {
  const lines = output
    .replace(/\x1b\[[0-9;]*m/g, '') // colour codes
    .split(/\r?\n/)
    .filter((l) => !/^\s*✔|^ℹ (duration|cancelled|skipped|todo|suites)|^\s+at .+[\\/]node_modules[\\/]|^\s+at (async )?[\w.<>]+ \(node:/.test(l));
  const text = lines.join('\n');
  const browserAt = text.indexOf('Browser check found');
  if (browserAt >= 0) return text.slice(browserAt, browserAt + 6000);
  const failAt = text.indexOf('✖ failing tests');
  const focus = failAt >= 0 ? text.slice(failAt) : text;
  return focus.length > 6000 ? `${focus.slice(0, 6000)}\n…(cut)` : focus;
}

// When a failing check names a line in a file the model may write ("web/src/x.js:12:5"),
// quote that line so the model fixes the exact line instead of resending the file unchanged.
function quoteNamedLines(output) {
  const quotes = [];
  for (const p of writable) {
    const name = p.split('/').pop().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const m of output.matchAll(new RegExp(`${name}[:(](\\d+)`, 'g'))) {
      const n = Number(m[1]);
      const line = readRepo(p)?.split(/\r?\n/)[n - 1];
      const entry = `${p} line ${n}: ${line?.trim()}`;
      if (line !== undefined && !quotes.includes(entry)) quotes.push(entry);
    }
  }
  return quotes.slice(0, 6);
}

const snapshot = () => Object.fromEntries([...writable].map((p) => [p, readRepo(p)]));
function restore(files) {
  for (const [p, text] of Object.entries(files)) {
    if (text === null) continue;
    mkdirSync(dirname(join(repo, p)), { recursive: true });
    writeFileSync(join(repo, p), text);
  }
}
// How far an attempt got: checks passed in order first, then fewer reported problems.
function score(results) {
  const failed = results.find((r) => !r.ok);
  // A check that crashed reports only a line or two, but it measured nothing: count it as worst.
  const crashed = failed && /could not finish/i.test(failed.output);
  const problemCount = !failed ? 0 : crashed ? 99 : Number(/found (\d+) problem/.exec(failed.output)?.[1] ?? /ℹ fail (\d+)/.exec(failed.output)?.[1] ?? 99);
  return results.filter((r) => r.ok).length * 1000 - problemCount;
}
// The files as they are before round 1 count as an attempt too, so a worse first round is undone.
let best = (() => {
  const results = runChecks();
  console.log(`starting point: ${results.map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.command.split(' ').slice(0, 3).join(' ')}`).join(', ')}`);
  return { round: 0, score: score(results), files: snapshot(), failed: results.find((r) => !r.ok) };
})();

let notes = feedbackFile ?`# Reviewer notes: fix all of these\n\n${readFileSync(resolve(feedbackFile), 'utf8')}` : null;
const startedAt = Date.now();
const summary = { task: basename(taskFile), model: MODEL, startedAt: new Date().toISOString(), feedback: feedbackFile ? basename(feedbackFile) : null, rounds: [] };
const saveSummary = (outcome) => writeFileSync(join(runDir, 'summary.json'), JSON.stringify({ ...summary, outcome }, null, 2));
for (let round = 1; round <= maxRounds; round++) {
  const t0 = Date.now();
  process.stdout.write(`\n[round ${round}/${maxRounds}] asking ${MODEL}… `);
  const reply = await askReliably(buildPrompt(notes), `round-${round}`);
  const files = parseFiles(reply.content);
  console.log(`${Math.round((Date.now() - t0) / 1000)} s, ${reply.usage?.completion_tokens ?? '?'} tokens (thinking ${reply.reasoningChars} chars), finish=${reply.finish}, ${files.length} file(s)`);

  const rejected = files.filter((f) => !writable.has(f.path));
  const accepted = files.filter((f) => writable.has(f.path));
  // Files sent back exactly as they were, after a failing round: the model didn't change anything.
  const unchanged = round > 1 ? accepted.filter((f) => readRepo(f.path)?.replace(/\r\n/g, '\n') === f.body.replace(/\r\n/g, '\n')).map((f) => f.path) : [];
  for (const f of accepted) {
    const { body, restored } = keepTypography(f.body, `${committed(f.path)}\n${readRepo(f.path) ?? ''}`);
    f.body = body;
    mkdirSync(dirname(join(repo, f.path)), { recursive: true });
    writeFileSync(join(repo, f.path), f.body);
    console.log(`  wrote ${f.path} (${f.body.split('\n').length} lines${restored ? `; put back typographic quotes on ${restored} line(s)` : ''})`);
  }
  for (const f of rejected) console.log(`  REJECTED ${f.path} (not writable)`);

  const problems = [];
  if (reply.finish === 'length') problems.push('Your answer was cut off because it was too long. Send only the files that still need changes, and keep them complete.');
  if (reply.finish === 'loop') problems.push('Your thinking went in circles: you wrote the same paragraph over and over, so you were stopped before sending any files. As soon as you know the change, stop thinking and send the files.');
  if (!accepted.length) problems.push('Your answer contained no usable files. Use the exact === FILE: path === … === END FILE === format.');
  if (rejected.length) problems.push(`You sent files you may not write: ${rejected.map((f) => f.path).join(', ')}. Only write: ${[...writable].join(', ')}.`);
  if (unchanged.length) problems.push(`You sent ${unchanged.join(', ')} back EXACTLY as it was, so nothing changed and the same checks fail again. Find the line the failure points to and change it.`);

  const results = runChecks();
  for (const r of results) console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.command}`);
  const failed = results.find((r) => !r.ok);
  writeFileSync(join(runDir, `round-${round}.checks.txt`), results.map((r) => `$ ${r.command}\n${r.output}`).join('\n\n'));
  summary.rounds.push({
    round,
    seconds: Math.round((Date.now() - t0) / 1000),
    completionTokens: reply.usage?.completion_tokens ?? null,
    thinkingChars: reply.reasoningChars,
    finish: reply.finish,
    files: accepted.map((f) => f.path),
    rejected: rejected.map((f) => f.path),
    unchanged,
    passed: results.filter((r) => r.ok).map((r) => r.command),
    failed: failed?.command ?? null,
    problems: [...problems, ...(failed ? summarize(failed.output).split('\n').filter((l) => /^- /.test(l)) : [])],
  });

  if (!failed && !problems.length) {
    saveSummary('pass');
    console.log(`\nAll checks pass after ${round} round(s), ${Math.round((Date.now() - startedAt) / 60000)} min. Logs: ${runDir}`);
    process.exit(0);
  }

  // A round that makes things worse is undone, and the model is told so.
  const attempt = { round, score: score(results) - problems.length, files: snapshot(), failed };
  const regressed = best !== null && attempt.score < best.score;
  if (regressed) {
    restore(best.files);
    console.log(`  worse than round ${best.round}: undone, back to round ${best.round}'s files`);
  } else {
    best = attempt;
  }
  const target = regressed ? best.failed : failed;

  notes = [
    '# What went wrong last round: fix it',
    regressed ? `Your last answer made things WORSE, so it was thrown away. The files below are back to your better version from round ${best.round}. Start from them, change only what the problems below need, and leave everything else exactly as it is. What the thrown-away answer broke:\n\n\`\`\`\n${summarize(failed?.output ?? problems.join('\n'))}\n\`\`\`` : '',
    ...problems,
    target ? `${regressed ? 'Still to fix in the kept version: the' : 'The'} command \`${target.command}\` failed. Its output:\n\n\`\`\`\n${summarize(target.output)}\n\`\`\`` : '',
    target && quoteNamedLines(target.output).length ? `The failure points at these lines. Quote each one, say why it is wrong, and change it:\n\n${quoteNamedLines(target.output).map((q) => `- ${q}`).join('\n')}` : '',
    feedbackFile ? `\nAlso still apply these reviewer notes:\n\n${readFileSync(resolve(feedbackFile), 'utf8')}` : '',
  ].filter(Boolean).join('\n\n');
}
saveSummary('fail');
console.log(`\nStopped after ${maxRounds} rounds with checks still failing. Logs: ${runDir}`);
process.exit(1);
