// Streaming client for LM Studio's OpenAI-compatible server. This is the extension's
// only network destination of its own.

export class LmUnavailableError extends Error {
  constructor(message = 'LM Studio is not reachable') {
    super(message);
    this.name = 'LmUnavailableError';
  }
}

export class LmHttpError extends Error {
  constructor(status, body) {
    super(`LM Studio returned HTTP ${status}: ${String(body).slice(0, 300)}`);
    this.name = 'LmHttpError';
    this.status = status;
  }
}

// The only switch that turns Qwen3.5's thinking off through LM Studio (see docs/spike-results.md).
export const THINKING_OFF_PARAMS = { reasoning_effort: 'none' };

const isAbort = (e) => e?.name === 'AbortError';

export async function checkServer({ baseUrl, fetchImpl = fetch }) {
  try {
    const res = await fetchImpl(`${baseUrl}/v1/models`);
    if (!res.ok) return { ok: false };
    const json = await res.json();
    return { ok: true, models: (json.data || []).map((m) => m.id) };
  } catch {
    return { ok: false };
  }
}

export async function* streamChat({ baseUrl, model, messages, tools = undefined, maxTokens = 8000, thinking = true, signal, fetchImpl = fetch }) {
  const body = { model, messages, stream: true, max_tokens: maxTokens, stream_options: { include_usage: true } };
  if (tools?.length) body.tools = tools;
  if (!thinking) Object.assign(body, THINKING_OFF_PARAMS);

  let res;
  try {
    res = await fetchImpl(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new LmUnavailableError();
  }
  if (!res.ok) throw new LmHttpError(res.status, await res.text().catch(() => ''));

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const toolCalls = [];
  let buffer = '';
  let finishReason = null;
  let usage = null;
  let sawDone = false;

  const finishedCalls = () => toolCalls.filter(Boolean).map((c) => {
    let args;
    try {
      args = c.arguments ? JSON.parse(c.arguments) : {};
    } catch {
      args = { __raw: c.arguments };
    }
    return { id: c.id, name: c.name, args };
  });

  while (!sawDone) {
    let chunk;
    try {
      chunk = await reader.read();
    } catch (e) {
      if (isAbort(e)) throw e;
      throw new LmUnavailableError('LM Studio stopped answering');
    }
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') {
        sawDone = true;
        break;
      }
      let json;
      try {
        json = JSON.parse(data);
      } catch {
        continue;
      }
      if (json.error) throw new LmHttpError(500, typeof json.error === 'string' ? json.error : json.error.message);
      if (json.usage) usage = json.usage;
      const choice = json.choices?.[0];
      if (!choice) continue;
      const delta = choice.delta || {};
      if (delta.reasoning_content) yield { type: 'reasoning', text: delta.reasoning_content };
      if (delta.content) yield { type: 'content', text: delta.content };
      for (const tc of delta.tool_calls || []) {
        const i = tc.index ?? 0;
        toolCalls[i] ??= { id: '', name: '', arguments: '' };
        if (tc.id) toolCalls[i].id = tc.id;
        if (tc.function?.name) toolCalls[i].name = tc.function.name;
        if (tc.function?.arguments) toolCalls[i].arguments += tc.function.arguments;
      }
      if (choice.finish_reason) finishReason = choice.finish_reason;
    }
  }

  // A stream that just stops is LM Studio dying mid-answer, not a finished reply.
  if (!sawDone && !finishReason) throw new LmUnavailableError('LM Studio stopped answering');

  const calls = finishedCalls();
  if (calls.length) yield { type: 'tool_calls', calls };
  yield { type: 'done', finishReason, usage };
}
