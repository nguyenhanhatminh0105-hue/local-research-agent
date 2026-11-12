import { dueChecks, createWatchRunner, SECOND_HAND_MS, FULL_MS } from '../../extension/src/watch/scheduler.js';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const NOW = 1_800_000_000_000;

function harness(watches, { checkTakesMs = 0 } = {}) {
  const state = { now: NOW, ticks: [], cleared: false, running: 0, maxRunning: 0, ran: [], aborted: [] };
  const pending = [];
  const runner = createWatchRunner({
    getWatches: async () => watches,
    saveWatch: async (w) => { Object.assign(watches.find((x) => x.conversationId === w.conversationId), w); },
    runCheck: (watch, kind, signal) => new Promise((resolve) => {
      state.running++;
      state.maxRunning = Math.max(state.maxRunning, state.running);
      state.ran.push([watch.conversationId, kind]);
      signal.addEventListener('abort', () => { state.aborted.push(watch.conversationId); state.running--; resolve(); });
      const finish = () => { state.running--; resolve(); };
      if (checkTakesMs) pending.push(finish);
      else finish();
    }),
    now: () => state.now,
    setIntervalImpl: (fn, ms) => { state.ticks.push({ fn, ms }); return 1; },
    clearIntervalImpl: () => { state.cleared = true; },
  });
  const tick = async (advanceMs = MIN) => { state.now += advanceMs; await state.ticks[0].fn(); };
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return { runner, state, tick, settle, finishNext: () => pending.shift()?.() };
}

const watch = (id, secondHandAgo, fullAgo) => ({ conversationId: id, messageId: 'm' + id, lastSecondHand: NOW - secondHandAgo, lastFull: NOW - fullAgo });

test('dueChecks', () => {
  expect(dueChecks(watch('a', 31 * MIN, 2 * HOUR), NOW)).toEqual({ secondHand: true, full: false });
  expect(dueChecks(watch('a', 29 * MIN, 2 * HOUR), NOW)).toEqual({ secondHand: false, full: false });
  expect(dueChecks(watch('a', 10 * MIN, 25 * HOUR), NOW)).toEqual({ secondHand: false, full: true });
  expect(SECOND_HAND_MS).toBe(30 * MIN);
  expect(FULL_MS).toBe(24 * HOUR);
});

test('an overdue second-hand check runs once when the panel opens', async () => {
  const watches = [watch('a', 31 * MIN, 2 * HOUR)];
  const h = harness(watches);
  h.runner.start();
  await h.settle();
  expect(h.state.ran).toEqual([['a', 'secondHand']]);
  expect(watches[0].lastSecondHand).toBe(NOW);
  expect(h.state.ticks[0].ms).toBe(MIN);
});

test('an overdue full check covers the second-hand one', async () => {
  const watches = [watch('a', 26 * HOUR, 25 * HOUR)];
  const h = harness(watches);
  h.runner.start();
  await h.settle();
  expect(h.state.ran).toEqual([['a', 'full']]);
  expect(watches[0].lastFull).toBe(NOW);
  expect(watches[0].lastSecondHand).toBe(NOW);
});

test('missed checks are not made up one by one', async () => {
  const watches = [watch('a', 5 * HOUR, 6 * HOUR)];
  const h = harness(watches);
  h.runner.start();
  await h.settle();
  await h.tick();
  expect(h.state.ran).toEqual([['a', 'secondHand']]);
});

test('two watches due at once run one after another', async () => {
  const watches = [watch('a', 31 * MIN, HOUR), watch('b', 31 * MIN, HOUR)];
  const h = harness(watches, { checkTakesMs: 1 });
  h.runner.start();
  await h.settle();
  expect(h.state.ran).toEqual([['a', 'secondHand']]);
  h.finishNext();
  await h.settle();
  expect(h.state.ran).toEqual([['a', 'secondHand'], ['b', 'secondHand']]);
  h.finishNext();
  await h.settle();
  expect(h.state.maxRunning).toBe(1);
});

test('a tick while a check is still running does not start another', async () => {
  const watches = [watch('a', 31 * MIN, HOUR), watch('b', 31 * MIN, HOUR)];
  const h = harness(watches, { checkTakesMs: 1 });
  h.runner.start();
  await h.settle();
  await h.tick();
  expect(h.state.maxRunning).toBe(1);
  expect(h.state.ran.length).toBe(1);
});

test('stopping aborts the running check and ends the schedule', async () => {
  const watches = [watch('a', 31 * MIN, HOUR), watch('b', 31 * MIN, HOUR)];
  const h = harness(watches, { checkTakesMs: 1 });
  h.runner.start();
  await h.settle();
  h.runner.stop();
  await h.settle();
  expect(h.state.aborted).toEqual(['a']);
  expect(h.state.cleared).toBe(true);
  expect(h.state.ran).toEqual([['a', 'secondHand']]);
  expect(watches[0].lastSecondHand).toBe(NOW - 31 * MIN);
});

test('a fresh watch waits 30 minutes of open-panel time', async () => {
  const watches = [watch('a', 0, 0)];
  const h = harness(watches);
  h.runner.start();
  await h.settle();
  for (let i = 0; i < 29; i++) await h.tick();
  expect(h.state.ran).toEqual([]);
  await h.tick();
  expect(h.state.ran).toEqual([['a', 'secondHand']]);
});

test('a failing check does not stop later ones', async () => {
  const watches = [watch('a', 31 * MIN, HOUR), watch('b', 31 * MIN, HOUR)];
  const ran = [];
  const runner = createWatchRunner({
    getWatches: async () => watches,
    saveWatch: async () => {},
    runCheck: async (w) => { ran.push(w.conversationId); if (w.conversationId === 'a') throw new Error('boom'); },
    now: () => NOW,
    setIntervalImpl: () => 1,
    clearIntervalImpl: () => {},
  });
  runner.start();
  await new Promise((r) => setTimeout(r, 0));
  expect(ran).toEqual(['a', 'b']);
});

test('a check that reports it did not run (returns false) is tried again next tick', async () => {
  const watches = [watch('a', 31 * MIN, HOUR)];
  let busy = true;
  const ran = [];
  const ticks = [];
  const runner = createWatchRunner({
    getWatches: async () => watches,
    saveWatch: async (w) => { Object.assign(watches[0], w); },
    runCheck: async () => { ran.push(busy ? 'skipped' : 'ran'); return !busy; },
    now: () => NOW,
    setIntervalImpl: (fn) => { ticks.push(fn); return 1; },
    clearIntervalImpl: () => {},
  });
  runner.start();
  await new Promise((r) => setTimeout(r, 0));
  expect(watches[0].lastSecondHand).toBe(NOW - 31 * MIN);
  busy = false;
  await ticks[0]();
  expect(ran).toEqual(['skipped', 'ran']);
  expect(watches[0].lastSecondHand).toBe(NOW);
});

test('interrupt aborts the running check but keeps the schedule going', async () => {
  const watches = [watch('a', 31 * MIN, HOUR)];
  const h = harness(watches, { checkTakesMs: 1 });
  h.runner.start();
  await h.settle();
  h.runner.interrupt();
  await h.settle();
  expect(h.state.aborted).toEqual(['a']);
  expect(h.state.cleared).toBe(false);
  h.tick(); // not awaited: the restarted check stays running in this harness
  await h.settle();
  expect(h.state.ran).toEqual([['a', 'secondHand'], ['a', 'secondHand']]);
});
