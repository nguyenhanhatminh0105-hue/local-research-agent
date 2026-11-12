import { runAgent } from '../../extension/src/agent/loop.js';
import { buildSystemPrompt } from '../../extension/src/agent/prompt.js';

// A fake model: each entry is the list of events one model call produces.
function scripted(turns) {
  const seen = [];
  const chat = async function* (request) {
    // snapshot: the loop keeps appending to the same array after the call
    seen.push({ ...request, messages: structuredClone(request.messages) });
    const turn = turns.shift();
    if (!turn) throw new Error('model called more times than scripted');
    for (const ev of turn) {
      if (typeof ev === 'function') await ev();
      else yield ev;
    }
  };
  return { chat, seen };
}
const done = (finishReason = 'stop') => ({ type: 'done', finishReason, usage: null });
const fakeExecutor = (results = {}) => {
  const calls = [];
  return { calls, schemas: [{ type: 'function', function: { name: 'open_page', parameters: { type: 'object' } } }], execute: async (name, args) => { calls.push([name, args]); return results[name] ?? { text: 'ok' }; } };
};
const start = () => [{ role: 'system', content: 'sys' }, { role: 'user', content: 'find a monitor' }];

test('runs a tool call, feeds the result back, and returns the final answer', async () => {
  const { chat, seen } = scripted([
    [{ type: 'reasoning', text: 'hm' }, { type: 'tool_calls', calls: [{ id: 'c1', name: 'open_page', args: { url: 'https://www.kijiji.ca' } }] }, done('tool_calls')],
    [{ type: 'content', text: 'Do' }, { type: 'content', text: 'ne' }, done()],
  ]);
  const executor = fakeExecutor({ open_page: { text: 'PAGE TEXT' } });
  const events = [];
  const messages = start();
  const result = await runAgent({ chat, executor, messages, onEvent: (e) => events.push(e) });

  expect(executor.calls).toEqual([['open_page', { url: 'https://www.kijiji.ca' }]]);
  expect(result.final).toBe('Done');
  expect(messages.slice(2)).toEqual([
    { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'open_page', arguments: '{"url":"https://www.kijiji.ca"}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'PAGE TEXT' },
    { role: 'assistant', content: 'Done' },
  ]);
  expect(seen[0].tools).toBe(executor.schemas);
  expect(seen[1].messages.at(-1)).toEqual({ role: 'tool', tool_call_id: 'c1', content: 'PAGE TEXT' });
  expect(events.map((e) => e.type)).toEqual(['reasoning', 'tool', 'content', 'content']);
  expect(events[1]).toMatchObject({ type: 'tool', name: 'open_page', result: { text: 'PAGE TEXT' } });
});

test('images from a tool are passed to the model as a following user message', async () => {
  const { chat, seen } = scripted([
    [{ type: 'tool_calls', calls: [{ id: 'c1', name: 'screenshot', args: {} }] }, done('tool_calls')],
    [{ type: 'content', text: 'I see it' }, done()],
  ]);
  const executor = fakeExecutor({ screenshot: { text: 'Screenshot attached.', images: ['data:image/jpeg;base64,AA'] } });
  await runAgent({ chat, executor, messages: start(), onEvent: () => {} });
  const last = seen[1].messages.at(-1);
  expect(last.role).toBe('user');
  expect(last.content).toContainEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AA' } });
});

test('stopping mid-run rejects with AbortError and keeps the work so far', async () => {
  const controller = new AbortController();
  const { chat } = scripted([
    [{ type: 'tool_calls', calls: [{ id: 'c1', name: 'open_page', args: { url: 'https://www.kijiji.ca' } }] }, done('tool_calls')],
    [{ type: 'content', text: 'par' }, () => { controller.abort(); throw new DOMException('aborted', 'AbortError'); }],
  ]);
  const messages = start();
  const err = await runAgent({ chat, executor: fakeExecutor(), messages, onEvent: () => {}, signal: controller.signal }).catch((e) => e);
  expect(err.name).toBe('AbortError');
  expect(messages.some((m) => m.role === 'tool')).toBe(true);
});

test('an already-stopped run does not call the model', async () => {
  const controller = new AbortController();
  controller.abort();
  const { chat, seen } = scripted([[done()]]);
  const err = await runAgent({ chat, executor: fakeExecutor(), messages: start(), onEvent: () => {}, signal: controller.signal }).catch((e) => e);
  expect(err.name).toBe('AbortError');
  expect(seen.length).toBe(0);
});

test('a run that never finishes stops at the step limit', async () => {
  const loopForever = Array.from({ length: 3 }, (_, i) => [{ type: 'tool_calls', calls: [{ id: `c${i}`, name: 'open_page', args: {} }] }, done('tool_calls')]);
  const { chat } = scripted(loopForever);
  const result = await runAgent({ chat, executor: fakeExecutor(), messages: start(), onEvent: () => {}, maxSteps: 3 });
  expect(result.final).toMatch(/stopped after 3 steps/i);
});

test('the thinking setting is passed to the model', async () => {
  const { chat, seen } = scripted([[{ type: 'content', text: 'hi' }, done()]]);
  await runAgent({ chat, executor: fakeExecutor(), messages: start(), onEvent: () => {}, thinking: false });
  expect(seen[0].thinking).toBe(false);
});

test('the system prompt states the date and lists skills', () => {
  const prompt = buildSystemPrompt({ today: '2026-11-11', skills: [{ name: 'product-research', description: 'Researches products' }] });
  expect(prompt).toContain('2026-11-11');
  expect(prompt).toContain('- product-research: Researches products');
  expect(prompt).toContain('use_skill');
});
