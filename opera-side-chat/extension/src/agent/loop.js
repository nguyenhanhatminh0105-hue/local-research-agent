// The agent loop: ask the model, run any tools it calls, feed the results back, repeat.
// It runs in the side panel page, so closing the panel stops it.

import { compactMessages } from './context.js';

const abortError = () => new DOMException('Stopped', 'AbortError');

// `messages` is appended to in place, so the work so far survives a stop or an error.
export async function runAgent({ chat, executor, messages, onEvent = () => {}, signal, maxSteps = 200, thinking = true }) {
  for (let step = 0; step < maxSteps; step++) {
    if (signal?.aborted) throw abortError();

    let content = '';
    let calls = [];
    let finishReason = null;
    for await (const ev of chat({ messages: compactMessages(messages), tools: executor.schemas, signal, thinking })) {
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
