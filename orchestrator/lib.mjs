// Shared pieces for driving the local model: the system prompt with a skill's rules, the task
// prompt, the streaming call to LM Studio (with the loop guard), and the reply parser.
// Used by orchestrate.mjs (the build loop) and skilltest.mjs (skill wording micro-tests).

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const LM = process.env.LM_URL ?? 'http://127.0.0.1:1234';
export const MODEL = process.env.LM_MODEL ?? 'qwen/qwen3.5-27b';
export const SKILLS_ROOT = join(process.env.USERPROFILE ?? '', '.lmstudio', 'skills');

export const SYSTEM = `You are a careful senior JavaScript engineer working in an existing project.
You implement exactly what the brief asks, so that the project's tests pass, and you match the style of the surrounding code.

How to answer:
- Reply with one or more complete files in exactly this format, and nothing else outside it:
=== FILE: relative/path/from/project/root ===
<the complete file contents>
=== END FILE ===
- Always send the WHOLE file, never a fragment, a diff, "..." or "rest unchanged".
- Only send files listed under "Files you may write". Never edit tests.
- If a file needs no change, don't send it.
- Copy every line you are not changing exactly as it is. If such a line contains typographic quotes (“ ” ’) that you can't type, write a plain " or ' in their place and change nothing else on the line: the tool puts the original characters back. Never reword or re-quote a line to get around a character.
- Plain modern JavaScript (ES modules), no new dependencies.`;

// A required slot at the top of the answer. The model skips a "list the requirements first"
// rule when it is only advice in the skill, so the answer format itself asks for the list.
// parseFiles ignores everything outside the file blocks.
export const CHECKLIST_FORMAT = `
Start your answer with a checklist, before any file:
=== CHECKLIST ===
1. <one requirement from the brief or a review note> -> <file and the line or rule that does it>
2. ...
=== END CHECKLIST ===
One line for every "must", "keep", "don't" and "also" in the brief and the review notes, and one for every value or part the brief names (for example "the card's own padding and border": one line for the padding, one for the border). Then send the files.`;

/** The system prompt with a coding skill's SKILL.md and known-mistakes list as standing rules. */
export function systemPrompt(skillDir = join(SKILLS_ROOT, 'coding'), { checklist = false } = {}) {
  const read = (file) => (existsSync(join(skillDir, file)) ? readFileSync(join(skillDir, file), 'utf8').replace(/^---[\s\S]*?---\s*/, '') : '');
  const rules = [read('SKILL.md'), read('references/known-mistakes.md')].filter(Boolean).join('\n\n');
  const base = checklist ? `${SYSTEM}\n${CHECKLIST_FORMAT}` : SYSTEM;
  const tail = checklist ? 'Here, skip the "End every answer with" section of those rules: reply with the checklist and the files only.' : 'Here, skip the "End every answer with" section of those rules: reply with files only.';
  return rules ? `${base}\n\n# Your coding rules\n\n${rules}\n\n${tail}` : base;
}

export function fence(path, text) {
  return `--- ${path} ---\n${text ?? '(this file does not exist yet)'}\n--- end of ${path} ---`;
}

/** The user message for one round. `context` and `writable` are [path, text] pairs. */
export function buildPrompt({ brief, context = [], writable, notes }) {
  const parts = [`# Brief\n\n${brief}`];
  if (context.length) parts.push(`# Read-only context\n\n${context.map(([p, t]) => fence(p, t)).join('\n\n')}`);
  parts.push(`# Files you may write (current versions)\n\n${writable.map(([p, t]) => fence(p, t)).join('\n\n')}`);
  if (notes) parts.push(notes);
  parts.push('Now send the files.');
  return parts.join('\n\n');
}

// True when the newest stretch of text has already been written twice before: the model is
// repeating itself word for word and will do so until it runs out of tokens.
export function isLooping(raw, tail = 300) {
  const text = raw.trimEnd();
  if (text.length < tail * 4) return false;
  const last = text.slice(-tail);
  let count = 0;
  for (let i = text.indexOf(last); i >= 0 && i < text.length - tail; i = text.indexOf(last, i + 1)) count++;
  return count >= 2;
}

/**
 * One streamed chat completion. Sampling is left to the model's own defaults (LM Studio applies
 * them from model.yaml: temperature 1.0, top-k 20, top-p 0.95, presence penalty 1.5 for Qwen3.5);
 * a low temperature made its thinking loop until the token limit. A looping reply is cut off
 * early and comes back with finish "loop".
 */
export async function streamChat({ system, prompt, maxTokens = 20000 }) {
  const stop = new AbortController();
  const res = await fetch(`${LM}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: stop.signal,
    body: JSON.stringify({ model: MODEL, stream: true, stream_options: { include_usage: true }, max_tokens: maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] }),
  });
  if (!res.ok) throw new Error(`LM Studio HTTP ${res.status}: ${await res.text()}`);
  let content = '';
  let reasoning = '';
  let finish = null;
  let usage = null;
  let buffer = '';
  let checkedAt = 0;
  const decoder = new TextDecoder();
  try {
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith('data:') || line === 'data: [DONE]') continue;
        const json = JSON.parse(line.slice(5));
        if (json.usage) usage = json.usage;
        const choice = json.choices?.[0];
        if (choice?.delta?.content) content += choice.delta.content;
        if (choice?.delta?.reasoning_content) reasoning += choice.delta.reasoning_content;
        if (choice?.finish_reason) finish = choice.finish_reason;
      }
      const written = reasoning.length + content.length;
      if (written - checkedAt > 1500) {
        checkedAt = written;
        if (isLooping(reasoning) || isLooping(content)) {
          finish = 'loop';
          stop.abort();
          break;
        }
      }
    }
  } catch (err) {
    if (finish !== 'loop') throw err;
  }
  return { content, reasoning, finish, usage };
}

// LM Studio sometimes drops a stream mid-answer: its engine dies ("terminated", then "No engine
// protocol runtime is registered"), or two requests together overflow the shared context ("Context
// size has been exceeded"). That is a transport failure, not the model's answer, so it is retried
// after a pause. Throws once every try has failed.
export async function streamChatReliably(opts, { tries = 3, waitMs = 20000, onRetry = () => {} } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const reply = await streamChat(opts);
      if (reply.finish) return reply;
      throw new Error(`the stream ended without a finish reason after ${reply.content.length + reply.reasoning.length} characters`);
    } catch (err) {
      if (attempt >= tries) throw new Error(`LM Studio failed ${tries} times in a row (${err.message})`);
      onRetry(err, attempt + 1, tries);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}

// The model can't reliably type typographic quotes (“ ” ‘ ’): when it rewrites a whole file it
// turns them into plain " and ', and to keep the string valid it may also switch the quotes around
// it ('what’s' becomes "what's"), even when told not to. So for original lines that contain
// typographic quotes, a new line that matches once every quote mark is ignored is the original line.
// Lines that were plain ASCII are never restored, so a real fix ('Couldn't' → "Couldn't") stays.
// The same goes for other non-ASCII runs: a `// ── Inside a room ────…` divider came back shorter.
// So the comparison drops every non-ASCII character and every quote mark (dropped, not replaced,
// because the model sometimes loses one altogether: 'You’ve reached today’s' came back as
// 'Youve reached today's'), and only lines that contained non-ASCII characters are restored.
const TYPOGRAPHIC = /[^\x00-\x7F]/;
const quoteless = (line) => line.replace(/[^\x00-\x7F]|['"]/g, '');
export function keepTypography(body, original) {
  if (!original) return { body, restored: 0 };
  const byFlat = new Map();
  for (const line of original.split('\n')) if (TYPOGRAPHIC.test(line)) byFlat.set(quoteless(line), line);
  let restored = 0;
  const lines = body.split('\n').map((line) => {
    const orig = byFlat.get(quoteless(line));
    if (orig === undefined || orig === line) return line;
    restored++;
    return orig;
  });
  return { body: lines.join('\n'), restored };
}

// Pulls "=== FILE: path ===" blocks out of the reply, tolerating a code fence around the contents.
// A block ends at "=== END FILE ===", at the next file header, or at the end of the reply
// (the model often stops without writing the closing line).
export function parseFiles(reply) {
  const files = [];
  const re = /^=== FILE: (.+?) ===[ \t]*\r?\n([\s\S]*?)(?:^=== END FILE ===[ \t]*$|(?=^=== FILE: )|$(?![\s\S]))/gm;
  for (const m of reply.matchAll(re)) {
    let body = m[2].replace(/\s*$/, '\n'); // always exactly one newline at the end, even when the reply stops right after "}"
    const fenced = body.match(/^```[\w-]*\r?\n([\s\S]*?)\r?\n```\s*$/);
    if (fenced) body = `${fenced[1]}\n`;
    // The model sometimes closes a file with the prompt's context fence instead ("--- END FILE ---",
    // "--- end of web/x.js ---"); that line is never part of the file.
    body = body.replace(/\n?^[-=]{3} ?(END FILE|end of [^\n]*?) ?[-=]{3}[ \t]*\n$/im, '\n');
    files.push({ path: m[1].trim().replace(/\\/g, '/').replace(/^\.\//, ''), body });
  }
  return files;
}
