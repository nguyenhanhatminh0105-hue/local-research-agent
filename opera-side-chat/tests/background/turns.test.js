import { createTurnService } from '../../extension/src/background/turns.js';

const RESEARCH = 'product-research';

function fakeDb() {
  const messages = [];
  const unread = new Map();
  let id = 0;
  return {
    messages,
    unread,
    openDb: async () => {},
    addMessage: async (conversationId, fields) => {
      const m = { id: ++id, conversationId, createdAt: id, ...fields };
      messages.push(m);
      return m;
    },
    setUnread: async (conversationId, value) => unread.set(conversationId, value),
  };
}

const reply = (final, extra = {}) => ({ final, reasoning: '', steps: [], result: { kind: 'text' }, error: null, finishReason: 'stop', ...extra });

// Each call to the fake runTurn runs the next script: (args) => out.
function setup(scripts, { lmDown = () => false } = {}) {
  const db = fakeDb();
  const notes = [];
  const calls = [];
  const runTurn = async (args) => {
    calls.push(args);
    const script = scripts[calls.length - 1] ?? (() => reply('ok'));
    return script(args);
  };
  const service = createTurnService({ runTurn, db, researchSkill: RESEARCH, isLmDown: lmDown, notify: (msg) => notes.push(msg) });
  return { db, notes, calls, service, types: () => notes.map((n) => n.type) };
}

test('runs a turn without the panel and saves both messages', async () => {
  const { db, notes, calls, service } = setup([({ onEvent }) => {
    onEvent({ type: 'reasoning', text: 'hm' });
    onEvent({ type: 'tool', name: 'open_page', args: { url: 'https://www.kijiji.ca/b-saskatchewan/fan/k0l9009' }, result: { text: 'URL: ...' } });
    onEvent({ type: 'content', text: 'Done.' });
    return reply('Done.', { reasoning: 'hm', steps: [{ name: 'open_page', args: { url: 'https://www.kijiji.ca/x' }, text: 'URL: ...' }] });
  }]);
  expect(await service.send({ conversationId: 7, text: 'hello', loadSkills: [], thinking: false })).toBe(true);
  expect(calls[0]).toMatchObject({ conversationId: 7, thinking: false, loadSkills: [] });
  expect(db.messages.map((m) => [m.role, m.content])).toEqual([['user', 'hello'], ['assistant', 'Done.']]);
  expect(db.messages[1]).toMatchObject({ reasoning: 'hm', steps: ['Opened www.kijiji.ca'], meta: {} });
  // Nobody was looking, so the chat gets the unread dot.
  expect(db.unread.get(7)).toBe(true);
  expect(notes.filter((n) => n.type === 'event').map((n) => n.ev)).toEqual([
    { type: 'reasoning', text: 'hm' },
    { type: 'tool', line: 'Opened www.kijiji.ca' },
    { type: 'content', text: 'Done.' },
  ]);
  expect(notes.map((n) => n.type)).toEqual(['busy', 'user-message', 'turn-start', 'event', 'event', 'event', 'turn-done', 'busy']);
  expect(notes.at(-1)).toEqual({ type: 'busy', busy: false, conversationId: 7 });
});

test('no unread dot for the chat the panel is showing', async () => {
  const { db, service } = setup([]);
  service.panelOpened();
  service.viewing(7);
  await service.send({ conversationId: 7, text: 'hi' });
  expect(db.unread.has(7)).toBe(false);
});

test('a queue of research requests runs each in turn; Stop ends the queue', async () => {
  let service;
  const first = setup([() => reply('{"report":1}'), () => reply('{"report":2}')]);
  await first.service.send({ conversationId: 1, text: '@product-research fans @product-research case', loadSkills: [RESEARCH] });
  expect(first.db.messages.filter((m) => m.role === 'user').map((m) => m.content)).toEqual(['@product-research fans', '@product-research case']);
  expect(first.calls).toHaveLength(2);

  const stopped = setup([({ signal }) => new Promise((resolve) => {
    signal.addEventListener('abort', () => resolve(reply('', { error: Object.assign(new Error('Stopped'), { name: 'AbortError' }) })));
    setTimeout(() => service.stop(), 5);
  })]);
  service = stopped.service;
  await service.send({ conversationId: 1, text: '@product-research fans @product-research case', loadSkills: [RESEARCH] });
  expect(stopped.calls).toHaveLength(1);
  expect(stopped.db.messages.at(-1).meta).toEqual({ error: 'stopped', errorText: 'Stopped' });
});

test('one job at a time', async () => {
  let release;
  const { service } = setup([() => new Promise((r) => (release = () => r(reply('a'))))]);
  const running = service.send({ conversationId: 1, text: 'one' });
  await new Promise((r) => setTimeout(r, 0));
  expect(await service.send({ conversationId: 1, text: 'two' })).toBe(false);
  expect(await service.retry({ conversationId: 1 })).toBe(false);
  release();
  expect(await running).toBe(true);
});

test('status gives a reopened panel the turn so far', async () => {
  let release;
  const { service } = setup([({ onEvent }) => {
    onEvent({ type: 'reasoning', text: 'Planning' });
    onEvent({ type: 'tool', name: 'add_note', args: { note: { title: 'TL Wireless 3-pack' } }, result: { text: 'ok' } });
    return new Promise((r) => (release = () => r(reply('x'))));
  }]);
  expect(service.status()).toEqual({ busy: false });
  const running = service.send({ conversationId: 3, text: 'go' });
  await new Promise((r) => setTimeout(r, 0));
  expect(service.status()).toEqual({ busy: true, conversationId: 3, view: { reasoning: 'Planning', steps: ['Noted: TL Wireless 3-pack'], live: '', status: 'Working…' } });
  release();
  await running;
  expect(service.status()).toEqual({ busy: false });
});

test('asks the open panel to approve a site; with the panel closed the answer is no', async () => {
  const answers = [];
  const { notes, service } = setup([
    async ({ approveDomain }) => {
      const asking = approveDomain('example.ca', 'has the fan');
      const ask = notes.find((n) => n.type === 'approve');
      expect(ask).toMatchObject({ domain: 'example.ca', reason: 'has the fan' });
      service.answerApproval(ask.id, true);
      answers.push(await asking);
      return reply('a');
    },
    async ({ approveDomain }) => {
      const asking = approveDomain('other.ca', '');
      service.panelClosed(); // closing the panel answers no
      answers.push(await asking);
      answers.push(await approveDomain('third.ca', '')); // no panel: no without asking
      return reply('b');
    },
  ]);
  service.panelOpened();
  await service.send({ conversationId: 1, text: 'one' });
  await service.retry({ conversationId: 1 });
  expect(answers).toEqual([true, false, false]);
  expect(notes.filter((n) => n.type === 'approve').map((n) => n.domain)).toEqual(['example.ca', 'other.ca']);
});

test('marks failures the way the panel shows them', async () => {
  const lmError = new Error('LM Studio is not running');
  const { db, calls, service } = setup([
    () => reply('', { error: lmError }),
    () => reply(''),
    () => reply('{bad', { result: { kind: 'broken', errors: ['no verdict'] } }),
  ], { lmDown: (e) => e === lmError });
  // LM Studio down ends a queue too.
  await service.send({ conversationId: 1, text: '@product-research a @product-research b', loadSkills: [RESEARCH] });
  expect(calls).toHaveLength(1);
  await service.retry({ conversationId: 1 });
  await service.retry({ conversationId: 1 });
  expect(db.messages.filter((m) => m.role === 'assistant').map((m) => m.meta)).toEqual([
    { error: 'lm-down', errorText: 'LM Studio is not running' },
    { error: 'length' },
    { broken: ['no verdict'] },
  ]);
});

test('a crash still frees the runner and tells the panel', async () => {
  const { notes, service } = setup([() => { throw new Error('boom'); }]);
  await service.send({ conversationId: 1, text: 'x' });
  expect(notes.find((n) => n.type === 'error')).toEqual({ type: 'error', message: 'boom' });
  expect(service.status()).toEqual({ busy: false });
});
