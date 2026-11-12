import { estimateTokens, compactMessages } from '../../extension/src/agent/context.js';

const image = (id) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${id}` } });
const total = (messages) => messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);

test('estimateTokens counts 4 characters per token and 1000 per image', () => {
  expect(estimateTokens('a'.repeat(400))).toBe(100);
  expect(estimateTokens('abc')).toBe(1);
  expect(estimateTokens([{ type: 'text', text: 'a'.repeat(40) }, image('x')])).toBe(1010);
  expect(estimateTokens(null)).toBe(0);
});

function longConversation() {
  const messages = [{ role: 'system', content: 'SYSTEM' }, { role: 'user', content: 'FIRST REQUEST' }];
  for (let i = 0; i < 60; i++) {
    messages.push({ role: 'assistant', content: '', tool_calls: [{ id: `c${i}`, type: 'function', function: { name: 'open_page', arguments: '{}' } }] });
    messages.push({ role: 'tool', tool_call_id: `c${i}`, content: `page ${i} ` + 'x'.repeat(4000) });
    if (i % 20 === 0) messages.push({ role: 'user', content: [{ type: 'text', text: 'shot' }, image(`img${i}`)] });
  }
  return messages;
}

test('a long search is trimmed to fit, keeping the start and the recent end', () => {
  const messages = longConversation();
  expect(total(messages)).toBeGreaterThan(24000);
  const compact = compactMessages(messages);
  expect(total(compact)).toBeLessThanOrEqual(24000);
  expect(compact.length).toBe(messages.length);
  expect(compact[0]).toEqual(messages[0]);
  expect(compact[1]).toEqual(messages[1]);
  expect(compact.slice(-6)).toEqual(messages.slice(-6));
  expect(compact[3].content).toBe('[old page content removed; see notes]');
});

test('only the most recent image is kept', () => {
  const compact = compactMessages(longConversation());
  const images = compact.flatMap((m) => (Array.isArray(m.content) ? m.content.filter((p) => p.type === 'image_url') : []));
  expect(images).toEqual([image('img40')]);
});

test('tool call pairs stay intact so the model server accepts the history', () => {
  const compact = compactMessages(longConversation());
  compact.forEach((m, i) => {
    if (m.role === 'tool') expect(compact.slice(0, i).some((p) => p.tool_calls?.some((c) => c.id === m.tool_call_id))).toBe(true);
  });
});

test('a short conversation is returned unchanged and the input is never modified', () => {
  const short = [{ role: 'system', content: 's' }, { role: 'user', content: [{ type: 'text', text: 'look' }, image('a')] }];
  expect(compactMessages(short)).toEqual(short);
  const long = longConversation();
  const copy = JSON.parse(JSON.stringify(long));
  compactMessages(long);
  expect(long).toEqual(copy);
});
