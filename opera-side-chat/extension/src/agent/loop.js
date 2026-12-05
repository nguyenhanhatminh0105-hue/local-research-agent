// The agent loop: ask the model, run any tools it calls, feed the results back, repeat.
// Chats and searches run it in the background service worker (watch mode runs it in the panel).

import { compactMessages, shrinkOldPages } from './context.js';

const abortError = () => new DOMException('Stopped', 'AbortError');

// A reply that ran out of room (finish reason "length") without calling a tool is not an answer:
// on 2026-11-22 a whole search ended at "Let me open some of these". The model is told and asked
// to act, a couple of times at most.
const MAX_CUT_OFFS = 2;
export const CUT_OFF_NUDGE = 'Your last reply was cut off because it ran out of room. Keep your thinking to a sentence or two. If there is a next step, call its tool now; if you are finished, give the final answer now.';

// A reply that keeps repeating the same text is stopped as soon as that shows, and the step is
// asked again with thinking off. On 2026-12-05 qwen3.6-35b-a3b repeated one paragraph of its
// thinking for 8,000 tokens (two minutes) before the length limit ended it. A second loop in a
// row ends the run with finishReason 'loop'.
const LOOP_TAIL = 300;
const LOOP_CHECK_EVERY = 400; // characters of new text between checks

// True when the last LOOP_TAIL characters already appeared twice before: the text is going round.
export function isLooping(text, tail = LOOP_TAIL) {
  const t = String(text).trimEnd();
  if (t.length < tail * 4) return false;
  const last = t.slice(-tail);
  let n = 0;
  for (let i = t.indexOf(last); i >= 0 && i < t.length - tail; i = t.indexOf(last, i + 1)) n++;
  return n >= 2;
}

// `messages` is appended to in place, so the work so far survives a stop or an error.
// `maxContextTokens` sets how much history is kept (see compactMessages); small agents use less.
// `latestPageOnly` keeps only the newest page whole (see shrinkOldPages), for short site agents.
// `stopWhen` is checked before each step, after the last step's tool results are in: when it
// returns true the run ends with finishReason 'stopped', so the caller can ask for a closing reply.
export async function runAgent({ chat, executor, messages, onEvent = () => {}, signal, maxSteps = 200, thinking = true, maxContextTokens, maxTokens, latestPageOnly = false, stopWhen }) {
  let cutOffs = 0;
  let loopedLast = false; // the previous call was stopped for looping: this one runs with thinking off
  for (let step = 0; step < maxSteps; step++) {
    if (signal?.aborted) throw abortError();
    if (stopWhen?.()) return { messages, final: '', finishReason: 'stopped' };

    let content = '';
    let reasoning = '';
    let checkedAt = 0;
    let calls = [];
    let finishReason = null;
    let looping = false;
    // Its own abort, so a looping reply can be cut off without stopping the whole run.
    const call = new AbortController();
    const relay = () => call.abort();
    signal?.addEventListener('abort', relay, { once: true });
    const watch = (text) => {
      if (text.length - checkedAt < LOOP_CHECK_EVERY) return false;
      checkedAt = text.length;
      return isLooping(text);
    };
    const history = compactMessages(latestPageOnly ? shrinkOldPages(messages) : messages, maxContextTokens ? { maxTokens: maxContextTokens } : undefined);
    try {
      for await (const ev of chat({ messages: history, tools: executor.schemas, signal: call.signal, thinking: loopedLast ? false : thinking, ...(maxTokens ? { maxTokens } : {}) })) {
        if (ev.type === 'content') {
          content += ev.text;
          onEvent(ev);
          if (watch(content)) looping = true;
        } else if (ev.type === 'reasoning') {
          reasoning += ev.text;
          onEvent(ev);
          if (watch(reasoning)) looping = true;
        } else if (ev.type === 'tool_calls') {
          calls = ev.calls;
        } else if (ev.type === 'done') {
          finishReason = ev.finishReason;
        }
        if (looping) {
          call.abort();
          break;
        }
      }
    } catch (e) {
      if (!(looping && e?.name === 'AbortError' && !signal?.aborted)) throw e;
    } finally {
      signal?.removeEventListener('abort', relay);
    }
    if (signal?.aborted) throw abortError();

    if (looping) {
      if (loopedLast) return { messages, final: '', finishReason: 'loop' };
      loopedLast = true;
      step--; // the stopped reply doesn't use up a step
      continue;
    }
    loopedLast = false;

    if (!calls.length) {
      messages.push({ role: 'assistant', content });
      if (finishReason === 'length' && cutOffs < MAX_CUT_OFFS) {
        cutOffs++;
        messages.push({ role: 'user', content: CUT_OFF_NUDGE });
        continue;
      }
      return { messages, final: content, finishReason };
    }

    messages.push({
      role: 'assistant',
      content,
      tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })),
    });
    for (const call of calls) {
      if (signal?.aborted) throw abortError();
      const result = await executor.execute(call.name, call.args);
      messages.push({ role: 'tool', tool_call_id: call.id, content: result.text });
      if (result.images?.length) {
        messages.push({
          role: 'user',
          content: [{ type: 'text', text: `Image from the ${call.name} tool:` }, ...result.images.map((url) => ({ type: 'image_url', image_url: { url } }))],
        });
      }
      onEvent({ type: 'tool', name: call.name, args: call.args, result });
    }
  }

  const final = `I stopped after ${maxSteps} steps without finishing. Ask me to continue, or try a narrower request.`;
  messages.push({ role: 'assistant', content: final });
  return { messages, final, finishReason: 'max_steps' };
}
