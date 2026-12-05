import { estimateTokens, compactMessages, shrinkOldPages } from '../../extension/src/agent/context.js';

const image = (id) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${id}` } });
const total = (messages) => messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);

// Measured on 2026-11-27 from LM Studio's own counts: research pages ran 2.8 to 3.2 characters per
// token (2.8 on French Amazon pages). At 3.5, a "9k" history was really about 11k tokens.
test('estimateTokens counts 2.8 characters per token and 1000 per image', () => {
  expect(estimateTokens('a'.repeat(280))).toBe(100);
  expect(estimateTokens('abc')).toBe(2);
  expect(estimateTokens([{ type: 'text', text: 'a'.repeat(28) }, image('x')])).toBe(1010);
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

// Site agents keep only their newest page whole. A shrunk line never changes again, so the start
// of the prompt stays the same from step to step and LM Studio can reuse it.
const base = () => [{ role: 'system', content: 'SYSTEM' }, { role: 'user', content: 'FIRST REQUEST' }];
const call = (id) => ({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: 'open_page', arguments: '{}' } }] });
const reply = (id, content) => ({ role: 'tool', tool_call_id: id, content });
const page = (n, title) => `URL: https://a/${n}\nTitle: ${title}\n\nbody ${n} ` + 'x'.repeat(500);
const toolTexts = (messages) => messages.filter((m) => m.role === 'tool').map((m) => m.content);

test('only the newest full page stays whole', () => {
  const messages = [...base(), call('1'), reply('1', page(1, 'One')), call('2'), reply('2', page(2, 'Two')), call('3'), reply('3', page(3, 'Three'))];
  const out = shrinkOldPages(messages);
  expect(toolTexts(out)).toEqual(['[earlier page: https://a/1 | One]', '[earlier page: https://a/2 | Two]', page(3, 'Three')]);
  expect(messages[3].content).toBe(page(1, 'One'));
});

test('shrunk lines never change on later steps', () => {
  const messages = [...base(), call('1'), reply('1', page(1, 'One')), call('2'), reply('2', page(2, 'Two')), call('3'), reply('3', page(3, 'Three'))];
  const before = shrinkOldPages(messages);
  messages.push(call('4'), reply('4', page(4, 'Four')));
  const after = shrinkOldPages(messages);
  expect(after.slice(0, 6)).toEqual(before.slice(0, 6));
  expect(after[7].content).toBe('[earlier page: https://a/3 | Three]');
});

test('errors, refusals and short replies are never shrunk', () => {
  const others = ['ERROR: element 9 not found, call read_page again', 'BLOCKED: a captcha on www.amazon.ca. Stop using this site.', 'REFUSED: that led to ads.example.net, which is not an approved site. Went back.', 'Note saved (1 so far).'];
  const messages = [...base(), ...others.flatMap((text, i) => [call(`o${i}`), reply(`o${i}`, text)]), call('p'), reply('p', page(1, 'One'))];
  expect(toolTexts(shrinkOldPages(messages))).toEqual([...others, page(1, 'One')]);
});

test('a shrunk change reply still names its page', () => {
  const change = 'New on this page (https://a/1; earlier content and element numbers still apply):\nCHARLIE';
  const nothing = 'Nothing new on this page (https://a/1) since the last read.';
  const messages = [...base(), call('1'), reply('1', page(1, 'One')), call('2'), reply('2', change), call('3'), reply('3', nothing)];
  expect(toolTexts(shrinkOldPages(messages))).toEqual([page(1, 'One'), change, nothing]);
  messages.push(call('4'), reply('4', page(2, 'Two')));
  expect(toolTexts(shrinkOldPages(messages))).toEqual(['[earlier page: https://a/1 | One]', '[earlier update to https://a/1]', '[earlier update to https://a/1]', page(2, 'Two')]);
});
