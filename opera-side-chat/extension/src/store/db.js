// Chat history and settings, kept inside the extension (IndexedDB). Nothing here is sent anywhere.

const DB_NAME = 'local-side-chat';
const DEFAULT_SETTINGS = { baseUrl: 'http://127.0.0.1:1234', model: 'qwen/qwen3.5-27b' };

let dbPromise = null;

const req = (r) => new Promise((resolve, reject) => {
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});

const txDone = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error);
});

export function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => {
      const db = open.result;
      db.createObjectStore('conversations', { keyPath: 'id' });
      db.createObjectStore('messages', { keyPath: 'id' }).createIndex('byConversation', ['conversationId', 'seq']);
      db.createObjectStore('kv');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return dbPromise.then(() => {});
}

export function closeDb() {
  dbPromise?.then((db) => db.close()).catch(() => {});
  dbPromise = null;
}

async function stores(names, mode) {
  await openDb();
  const tx = (await dbPromise).transaction(names, mode);
  return { tx, get: (n) => tx.objectStore(n) };
}

const conversationRange = (id) => IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]);

export async function createConversation(title = 'New chat') {
  const now = Date.now();
  const conversation = { id: crypto.randomUUID(), title, createdAt: now, updatedAt: now, unread: false };
  const { tx, get } = await stores(['conversations'], 'readwrite');
  get('conversations').add(conversation);
  await txDone(tx);
  return conversation;
}

export async function listConversations() {
  const { get } = await stores(['conversations'], 'readonly');
  const all = await req(get('conversations').getAll());
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getMessages(conversationId) {
  const { get } = await stores(['messages'], 'readonly');
  return req(get('messages').index('byConversation').getAll(conversationRange(conversationId)));
}

export async function addMessage(conversationId, fields) {
  const { tx, get } = await stores(['conversations', 'messages'], 'readwrite');
  const existing = await req(get('messages').index('byConversation').getAllKeys(conversationRange(conversationId)));
  const message = { ...fields, id: crypto.randomUUID(), conversationId, seq: existing.length + 1, createdAt: Date.now() };
  get('messages').add(message);
  const conversation = await req(get('conversations').get(conversationId));
  if (conversation) get('conversations').put({ ...conversation, updatedAt: Date.now() });
  await txDone(tx);
  return message;
}

export async function getMessage(id) {
  const { get } = await stores(['messages'], 'readonly');
  return req(get('messages').get(id));
}

export async function updateMessage(id, patch) {
  const { tx, get } = await stores(['messages'], 'readwrite');
  const message = await req(get('messages').get(id));
  if (!message) throw new Error(`message ${id} not found`);
  const next = { ...message, ...patch };
  get('messages').put(next);
  await txDone(tx);
  return next;
}

async function patchConversation(id, patch) {
  const { tx, get } = await stores(['conversations'], 'readwrite');
  const conversation = await req(get('conversations').get(id));
  if (conversation) get('conversations').put({ ...conversation, ...patch });
  await txDone(tx);
}

export const renameConversation = (id, title) => patchConversation(id, { title });
export const setUnread = (id, unread) => patchConversation(id, { unread });

export async function deleteConversation(id) {
  const { tx, get } = await stores(['conversations', 'messages'], 'readwrite');
  get('conversations').delete(id);
  const keys = await req(get('messages').index('byConversation').getAllKeys(conversationRange(id)));
  for (const key of keys) get('messages').delete(key);
  await txDone(tx);
}

export async function getKv(key, fallback) {
  const { get } = await stores(['kv'], 'readonly');
  const value = await req(get('kv').get(key));
  return value === undefined ? fallback : value;
}

export async function setKv(key, value) {
  const { tx, get } = await stores(['kv'], 'readwrite');
  get('kv').put(value, key);
  await txDone(tx);
}

export async function getSettings() {
  return { ...DEFAULT_SETTINGS, ...(await getKv('settings', {})) };
}

export async function saveSettings(patch) {
  await setKv('settings', { ...(await getKv('settings', {})), ...patch });
}
