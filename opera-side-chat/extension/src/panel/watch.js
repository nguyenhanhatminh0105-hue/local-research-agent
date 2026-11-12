// Watch mode in the panel: the "Watch this" button, the watch list in settings, and the
// re-checks themselves. Silent by design: no notifications, only an unread dot.

import * as db from '../store/db.js';
import { createWatchRunner } from '../watch/scheduler.js';
import { diffReports } from '../report/diff.js';
import { renderWatchUpdate } from './render.js';
import { runTurn, RESEARCH_SKILL } from './session.js';

const getWatches = () => db.getKv('watches', []);
const setWatches = (watches) => db.setKv('watches', watches);

const INSTRUCTION = {
  secondHand: 'Check the second-hand sites only (Facebook Marketplace and Kijiji) for new listings that fit, and re-check the price and availability of every item already in the report.',
  full: 'Check all the sites again for new listings that fit, and re-check the price and availability of every item already in the report.',
};

export function initWatch({ messageActions, settingsSections, getCurrent, isBusy, useThinking, showMessage, refreshUnread }) {
  async function runCheck(watch, kind, signal) {
    if (isBusy()) return false;
    const message = await db.getMessage(watch.messageId);
    if (!message?.report) {
      await setWatches((await getWatches()).filter((w) => w.conversationId !== watch.conversationId));
      return true;
    }
    const before = watch.report || message.report;
    const out = await runTurn({
      conversationId: watch.conversationId,
      signal,
      thinking: useThinking(),
      loadSkills: [RESEARCH_SKILL],
      extraUserText: `Watch mode: re-check the report below. ${INSTRUCTION[kind]} Then return the full updated report in the same JSON shape.\n\nEarlier report:\n${JSON.stringify(before)}`,
    });
    if (out.error) throw out.error;
    if (out.result.kind !== 'report') throw new Error('The re-check did not produce a report.');

    const diff = diffReports(before, out.result.report);
    watch.report = out.result.report;
    if (!diff.any) return true;
    const saved = await db.addMessage(watch.conversationId, { role: 'assistant', content: renderWatchUpdate(diff), meta: { watch: true } });
    if (getCurrent()?.id === watch.conversationId) showMessage(saved);
    else await db.setUnread(watch.conversationId, true).then(refreshUnread);
    return true;
  }

  const runner = createWatchRunner({
    getWatches,
    saveWatch: async (watch) => setWatches((await getWatches()).map((w) => (w.conversationId === watch.conversationId ? watch : w))),
    runCheck,
  });

  async function toggle(m) {
    const watches = await getWatches();
    const watching = watches.some((w) => w.conversationId === m.conversationId);
    if (watching) {
      await setWatches(watches.filter((w) => w.conversationId !== m.conversationId));
    } else {
      const now = Date.now();
      const title = (await db.listConversations()).find((c) => c.id === m.conversationId)?.title || 'Search';
      await setWatches([...watches, { conversationId: m.conversationId, messageId: m.id, title, lastSecondHand: now, lastFull: now }]);
    }
    return !watching;
  }

  messageActions.push(async (m, actions) => {
    if (!m.report) return;
    const button = document.createElement('button');
    const label = (watching) => (button.textContent = watching ? 'Stop watching' : 'Watch this');
    button.title = 'Re-checks this search while the panel is open';
    button.onclick = async () => label(await toggle(m));
    actions.append(button);
    label((await getWatches()).some((w) => w.conversationId === m.conversationId && w.messageId === m.id));
  });

  settingsSections.push(async () => {
    const watches = await getWatches();
    document.getElementById('set-watches').replaceChildren(...watches.map((w) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = w.title;
      const stop = document.createElement('button');
      stop.textContent = 'Stop watching';
      stop.onclick = async () => {
        await setWatches((await getWatches()).filter((x) => x.conversationId !== w.conversationId));
        li.remove();
      };
      li.append(name, stop);
      return li;
    }));
  });

  runner.start();
  window.addEventListener('pagehide', () => runner.stop());
  return runner;
}
