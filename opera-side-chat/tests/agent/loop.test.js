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

test('a reply cut off at the length limit is continued, not taken as the answer', async () => {
  // 2026-11-22: the reply ran out of room at "Let me open some of these" and the whole search ended there.
  const { chat, seen } = scripted([
    [{ type: 'content', text: 'Let me open some of these' }, done('length')],
    [{ type: 'tool_calls', calls: [{ id: 'c1', name: 'open_page', args: { url: 'https://www.ebay.ca/itm/1' } }] }, done('tool_calls')],
    [{ type: 'content', text: '{"verdict":{}}' }, done()],
  ]);
  const result = await runAgent({ chat, executor: fakeExecutor(), messages: start(), onEvent: () => {} });
  expect(result.final).toBe('{"verdict":{}}');
  expect(seen[1].messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringMatching(/cut off/i) });
});

test('a reply that keeps getting cut off ends after two nudges', async () => {
  const cut = () => [{ type: 'content', text: 'thinking aloud' }, done('length')];
  const { chat, seen } = scripted([cut(), cut(), cut()]);
  const result = await runAgent({ chat, executor: fakeExecutor(), messages: start(), onEvent: () => {} });
  expect(seen.length).toBe(3);
  expect(result.finishReason).toBe('length');
});

test('a smaller context budget is passed to the history trimming', async () => {
  const messages = start();
  for (let i = 0; i < 20; i++) {
    messages.push({ role: 'assistant', content: '', tool_calls: [{ id: `c${i}`, type: 'function', function: { name: 'open_page', arguments: '{}' } }] });
    messages.push({ role: 'tool', tool_call_id: `c${i}`, content: 'x'.repeat(3500) });
  }
  const { chat, seen } = scripted([[{ type: 'content', text: 'ok' }, done()]]);
  await runAgent({ chat, executor: fakeExecutor(), messages, onEvent: () => {}, maxContextTokens: 5000 });
  expect(seen[0].messages.filter((m) => m.role === 'tool' && m.content.startsWith('x')).length).toBeLessThan(20);
});

test('latestPageOnly sends only the newest page whole', async () => {
  let n = 0;
  const executor = { ...fakeExecutor(), execute: async () => ({ text: `URL: https://a/${++n}\nTitle: P${n}\n\nbody` }) };
  const open = (id) => [{ type: 'tool_calls', calls: [{ id, name: 'open_page', args: { url: 'x' } }] }, done('tool_calls')];
  const { chat, seen } = scripted([open('c1'), open('c2'), [{ type: 'content', text: 'done' }, done()]]);
  await runAgent({ chat, executor, messages: start(), onEvent: () => {}, latestPageOnly: true });
  expect(seen[2].messages.filter((m) => m.role === 'tool').map((m) => m.content)).toEqual(['[earlier page: https://a/1 | P1]', 'URL: https://a/2\nTitle: P2\n\nbody']);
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
