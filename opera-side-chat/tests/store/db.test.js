import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../extension/src/store/db.js';

beforeEach(async () => {
  db.closeDb();
  globalThis.indexedDB = new IDBFactory();
  await db.openDb();
});

const tick = () => new Promise((r) => setTimeout(r, 5));

test('most recently used conversation is listed first', async () => {
  const a = await db.createConversation('A');
  await tick();
  const b = await db.createConversation('B');
  expect((await db.listConversations()).map((c) => c.id)).toEqual([b.id, a.id]);
  await tick();
  await db.addMessage(a.id, { role: 'user', content: 'hi' });
  expect((await db.listConversations()).map((c) => c.id)).toEqual([a.id, b.id]);
});

test('messages come back in order with seq numbers', async () => {
  const a = await db.createConversation();
  expect(a.title).toBe('New chat');
  await db.addMessage(a.id, { role: 'user', content: 'one' });
  await db.addMessage(a.id, { role: 'assistant', content: 'two', reasoning: 'hm' });
  const msgs = await db.getMessages(a.id);
  expect(msgs.map((m) => [m.seq, m.role, m.content])).toEqual([[1, 'user', 'one'], [2, 'assistant', 'two']]);
  expect(msgs[1].reasoning).toBe('hm');
  expect(msgs[0].id).toBeTruthy();
});

test('messages of other conversations are not mixed in', async () => {
  const a = await db.createConversation();
  const b = await db.createConversation();
  await db.addMessage(a.id, { role: 'user', content: 'a1' });
  await db.addMessage(b.id, { role: 'user', content: 'b1' });
  expect((await db.getMessages(b.id)).map((m) => m.content)).toEqual(['b1']);
});

test('updateMessage patches a message', async () => {
  const a = await db.createConversation();
  const m = await db.addMessage(a.id, { role: 'assistant', content: 'par' });
  await db.updateMessage(m.id, { content: 'partial answer', report: { items: [] } });
  const [got] = await db.getMessages(a.id);
  expect(got.content).toBe('partial answer');
  expect(got.report).toEqual({ items: [] });
  expect((await db.getMessage(m.id)).content).toBe('partial answer');
});

test('deleting a conversation removes its messages', async () => {
  const a = await db.createConversation();
  await db.addMessage(a.id, { role: 'user', content: 'x' });
  await db.deleteConversation(a.id);
  expect(await db.listConversations()).toEqual([]);
  expect(await db.getMessages(a.id)).toEqual([]);
});

test('rename and unread', async () => {
  const a = await db.createConversation();
  await db.renameConversation(a.id, 'Monitors');
  await db.setUnread(a.id, true);
  const [c] = await db.listConversations();
  expect(c.title).toBe('Monitors');
  expect(c.unread).toBe(true);
});

test('settings have defaults and merge', async () => {
  expect(await db.getSettings()).toEqual({ baseUrl: 'http://127.0.0.1:1234', model: 'qwen/qwen3.5-27b' });
  await db.saveSettings({ model: 'x' });
  expect(await db.getSettings()).toEqual({ baseUrl: 'http://127.0.0.1:1234', model: 'x' });
});

test('kv round trip with fallback', async () => {
  expect(await db.getKv('missing', [])).toEqual([]);
  await db.setKv('approvedDomains', ['shop.example.ca']);
  expect(await db.getKv('approvedDomains', [])).toEqual(['shop.example.ca']);
});

test('attachments with data survive a round trip', async () => {
  const a = await db.createConversation();
  const bytes = new Uint8Array([1, 2, 3]);
  await db.addMessage(a.id, { role: 'user', content: 'see', attachments: [{ kind: 'image', dataUrl: 'data:image/jpeg;base64,AAAA', bytes }] });
  const [m] = await db.getMessages(a.id);
  expect(m.attachments[0].dataUrl).toBe('data:image/jpeg;base64,AAAA');
  expect(Array.from(m.attachments[0].bytes)).toEqual([1, 2, 3]);
});
