// Watch mode timing. It lives in the side panel page, so it only runs while the panel is
// open: closing the panel destroys the page, and stop() aborts a check in progress.

export const SECOND_HAND_MS = 30 * 60 * 1000; // Marketplace and Kijiji
export const FULL_MS = 24 * 60 * 60 * 1000; // everything else
const TICK_MS = 60 * 1000;

export function dueChecks(watch, now) {
  return { secondHand: now - watch.lastSecondHand >= SECOND_HAND_MS, full: now - watch.lastFull >= FULL_MS };
}

export function createWatchRunner({ getWatches, saveWatch, runCheck, now = Date.now, setIntervalImpl = setInterval, clearIntervalImpl = clearInterval }) {
  let timer = null;
  let stopped = false;
  let running = null; // AbortController of the check in progress

  // Runs every check that is due, one at a time. An overdue check runs once, however long it was missed.
  async function pass() {
    if (running || stopped) return;
    for (const watch of await getWatches()) {
      if (stopped) return;
      const due = dueChecks(watch, now());
      const kind = due.full ? 'full' : due.secondHand ? 'secondHand' : null;
      if (!kind) continue;
      running = new AbortController();
      const { signal } = running;
      let ran = true;
      try {
        // runCheck returns false when it could not start (the user is mid-chat): try again next tick.
        ran = (await runCheck(watch, kind, signal)) !== false;
      } catch {
        // A failed check (LM Studio closed, a site down) is skipped until its next turn.
      }
      running = null;
      if (signal.aborted) return;
      if (!ran) continue;
      const stamp = now();
      await saveWatch({ ...watch, lastSecondHand: stamp, ...(kind === 'full' ? { lastFull: stamp } : {}) });
    }
  }

  return {
    start() {
      stopped = false;
      timer = setIntervalImpl(pass, TICK_MS);
      pass();
    },
    // Aborts the check in progress (the user started chatting); the schedule carries on.
    interrupt() {
      running?.abort();
    },
    stop() {
      stopped = true;
      if (timer !== null) clearIntervalImpl(timer);
      timer = null;
      running?.abort();
    },
  };
}
