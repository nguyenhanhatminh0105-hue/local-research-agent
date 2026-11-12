import { streamChat, checkServer, LmUnavailableError, LmHttpError, THINKING_OFF_PARAMS } from '../../extension/src/lm/client.js';

const enc = new TextEncoder();
function sseResponse(chunks, { failAfter = false } = {}) {
  // pull-based so an error arrives after the queued chunks were read, like a dropped connection
  let i = 0;
  const body = new ReadableStream({
    pull(c) {
      if (i < chunks.length) c.enqueue(enc.encode(chunks[i++]));
      else if (failAfter) c.error(new TypeError('network error'));
      else c.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
const d = (o) => `data: ${JSON.stringify(o)}\n\n`;
const collect = async (gen) => { const out = []; for await (const e of gen) out.push(e); return out; };
const base = { baseUrl: 'http://127.0.0.1:1234', model: 'm', messages: [{ role: 'user', content: 'hi' }] };

test('streams reasoning then content', async () => {
  const fetchImpl = async () => sseResponse([
    d({ choices: [{ delta: { reasoning_content: 'Hm' } }] }),
    d({ choices: [{ delta: { content: 'Hel' } }] }),
    d({ choices: [{ delta: { content: 'lo' } }] }),
    d({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { completion_tokens: 3 } }),
    'data: [DONE]\n\n',
  ]);
  const ev = await collect(streamChat({ ...base, fetchImpl }));
  expect(ev).toEqual([
    { type: 'reasoning', text: 'Hm' },
    { type: 'content', text: 'Hel' },
    { type: 'content', text: 'lo' },
    { type: 'done', finishReason: 'stop', usage: { completion_tokens: 3 } },
  ]);
});

test('handles SSE lines split across network chunks', async () => {
  const whole = d({ choices: [{ delta: { content: 'Hello' } }] }) + d({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + 'data: [DONE]\n\n';
  const fetchImpl = async () => sseResponse([whole.slice(0, 17), whole.slice(17, 60), whole.slice(60)]);
  const ev = await collect(streamChat({ ...base, fetchImpl }));
  expect(ev[0]).toEqual({ type: 'content', text: 'Hello' });
  expect(ev.at(-1).type).toBe('done');
});

test('assembles tool calls split across chunks', async () => {
  const fetchImpl = async () => sseResponse([
    d({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'open_page', arguments: '{"url":"https://ww' } }] } }] }),
    d({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'w.kijiji.ca"}' } }] } }] }),
    d({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }),
    'data: [DONE]\n\n',
  ]);
  const ev = await collect(streamChat({ ...base, fetchImpl }));
  expect(ev[0]).toEqual({ type: 'tool_calls', calls: [{ id: 'c1', name: 'open_page', args: { url: 'https://www.kijiji.ca' } }] });
  expect(ev[1]).toMatchObject({ type: 'done', finishReason: 'tool_calls' });
});

test('unparseable tool arguments are kept raw', async () => {
  const fetchImpl = async () => sseResponse([
    d({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'click', arguments: '{"n": ' } }] } }] }),
    d({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }),
    'data: [DONE]\n\n',
  ]);
  const ev = await collect(streamChat({ ...base, fetchImpl }));
  expect(ev[0].calls[0].args).toEqual({ __raw: '{"n": ' });
});

test('connection refused', async () => {
  const fetchImpl = async () => { throw new TypeError('Failed to fetch'); };
  await expect(collect(streamChat({ ...base, fetchImpl }))).rejects.toBeInstanceOf(LmUnavailableError);
});

test('stream cut before DONE', async () => {
  const fetchImpl = async () => sseResponse([d({ choices: [{ delta: { content: 'par' } }] })], { failAfter: true });
  const got = [];
  await expect((async () => { for await (const e of streamChat({ ...base, fetchImpl })) got.push(e); })()).rejects.toBeInstanceOf(LmUnavailableError);
  expect(got).toEqual([{ type: 'content', text: 'par' }]);
});

test('stream that ends without DONE or finish is treated as cut', async () => {
  const fetchImpl = async () => sseResponse([d({ choices: [{ delta: { content: 'par' } }] })]);
  await expect(collect(streamChat({ ...base, fetchImpl }))).rejects.toBeInstanceOf(LmUnavailableError);
});

test('http error', async () => {
  const fetchImpl = async () => new Response('{"error":"bad"}', { status: 400 });
  const err = await collect(streamChat({ ...base, fetchImpl })).catch((e) => e);
  expect(err).toBeInstanceOf(LmHttpError);
  expect(err.status).toBe(400);
});

test('abort is passed through as AbortError', async () => {
  const fetchImpl = async () => { throw new DOMException('aborted', 'AbortError'); };
  const err = await collect(streamChat({ ...base, fetchImpl })).catch((e) => e);
  expect(err.name).toBe('AbortError');
});

test('request body', async () => {
  const bodies = [];
  const fetchImpl = async (url, init) => { bodies.push({ url, body: JSON.parse(init.body) }); return sseResponse([d({ choices: [{ delta: {}, finish_reason: 'stop' }] }), 'data: [DONE]\n\n']); };
  const tools = [{ type: 'function', function: { name: 'x', parameters: {} } }];
  await collect(streamChat({ ...base, tools, fetchImpl }));
  await collect(streamChat({ ...base, thinking: false, fetchImpl }));
  expect(bodies[0].url).toBe('http://127.0.0.1:1234/v1/chat/completions');
  expect(bodies[0].body).toMatchObject({ model: 'm', stream: true, max_tokens: 8000, tools });
  expect(bodies[0].body.reasoning_effort).toBeUndefined();
  expect(THINKING_OFF_PARAMS).toEqual({ reasoning_effort: 'none' });
  expect(bodies[1].body).toMatchObject(THINKING_OFF_PARAMS);
  expect(bodies[1].body.tools).toBeUndefined();
});

test('checkServer', async () => {
  const ok = await checkServer({ baseUrl: 'http://127.0.0.1:1234', fetchImpl: async () => new Response('{"data":[{"id":"qwen/qwen3.5-27b"}]}') });
  expect(ok).toEqual({ ok: true, models: ['qwen/qwen3.5-27b'] });
  const down = await checkServer({ baseUrl: 'http://127.0.0.1:1234', fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  expect(down).toEqual({ ok: false });
});
