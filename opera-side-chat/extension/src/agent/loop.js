// The agent loop: ask the model, run any tools it calls, feed the results back, repeat.
// It runs in the side panel page, so closing the panel stops it.

import { compactMessages, shrinkOldPages } from './context.js';

const abortError = () => new DOMException('Stopped', 'AbortError');

// A reply that ran out of room (finish reason "length") without calling a tool is not an answer:
// on 2026-11-22 a whole search ended at "Let me open some of these". The model is told and asked
// to act, a couple of times at most.
const MAX_CUT_OFFS = 2;
export const CUT_OFF_NUDGE = 'Your last reply was cut off because it ran out of room. Keep your thinking to a sentence or two. If there is a next step, call its tool now; if you are finished, give the final answer now.';

// `messages` is appended to in place, so the work so far survives a stop or an error.
// `maxContextTokens` sets how much history is kept (see compactMessages); small agents use less.
// `latestPageOnly` keeps only the newest page whole (see shrinkOldPages), for short site agents.
// `stopWhen` is checked before each step, after the last step's tool results are in: when it
// returns true the run ends with finishReason 'stopped', so the caller can ask for a closing reply.
export async function runAgent({ chat, executor, messages, onEvent = () => {}, signal, maxSteps = 200, thinking = true, maxContextTokens, maxTokens, latestPageOnly = false, stopWhen }) {
  let cutOffs = 0;
  for (let step = 0; step < maxSteps; step++) {
    if (signal?.aborted) throw abortError();
    if (stopWhen?.()) return { messages, final: '', finishReason: 'stopped' };

    let content = '';
    let calls = [];
    let finishReason = null;
    const history = compactMessages(latestPageOnly ? shrinkOldPages(messages) : messages, maxContextTokens ? { maxTokens: maxContextTokens } : undefined);
    for await (const ev of chat({ messages: history, tools: executor.schemas, signal, thinking, ...(maxTokens ? { maxTokens } : {}) })) {
      if (ev.type === 'content') {
        content += ev.text;
        onEvent(ev);
      } else if (ev.type === 'reasoning') {
        onEvent(ev);
      } else if (ev.type === 'tool_calls') {
        calls = ev.calls;
      } else if (ev.type === 'done') {
        finishReason = ev.finishReason;
      }
    }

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
