// Runs chat turns and searches in the background service worker, so they keep going after the
// side panel closes (2026-12-05: the panel was closed during a search, and the search stopped
// right after its plan). The panel only shows what happens here: it sends requests, and this
// reports progress through `notify`. No chrome.* calls in here: background.js wires those in.
//
// Messages sent through notify:
//   busy {busy, conversationId}     a job started or ended (a job is one request or a queue)
//   user-message {conversationId, message}
//   turn-start {conversationId}
//   event {conversationId, ev}       ev is reasoning/content text, or {type: 'tool', line}
//   turn-done {conversationId, message, unread}
//   approve {id, domain, reason}     the model asks to visit a new site
//   approve-cancel {id}              that question no longer needs an answer
//   error {message}

import { renderToolEvent } from '../panel/tool-lines.js';
import { splitResearchRequests } from '../panel/turn-helpers.js';

export function createTurnService({ runTurn, db, researchSkill, isLmDown = () => false, notify = () => {} }) {
  let job = null; // { conversationId, stopped, controller, view }
  let panelOpen = false;
  let viewer = null; // the chat the panel shows; null while the panel is closed
  const approvals = new Map(); // id -> resolve
  let nextApproval = 1;

  function answerApproval(id, ok) {
    const resolve = approvals.get(id);
    if (!resolve) return;
    approvals.delete(id);
    resolve(ok === true);
  }

  // A new site needs the user's yes. With the panel closed nobody can answer, so it's no.
  function approveDomain(domain, reason) {
    const signal = job?.controller?.signal;
    if (!panelOpen || !signal || signal.aborted) return Promise.resolve(false);
    const id = nextApproval++;
    return new Promise((resolve) => {
      approvals.set(id, resolve);
      signal.addEventListener('abort', () => {
        if (approvals.has(id)) notify({ type: 'approve-cancel', id });
        answerApproval(id, false);
      }, { once: true });
      notify({ type: 'approve', id, domain, reason });
    });
  }

  async function respond({ conversationId, loadSkills, thinking }) {
    const controller = new AbortController();
    const view = { reasoning: '', steps: [], live: '', status: 'Working…' };
    Object.assign(job, { controller, view });
    notify({ type: 'turn-start', conversationId });

    const out = await runTurn({
      conversationId,
      signal: controller.signal,
      thinking,
      loadSkills,
      approveDomain,
      onEvent(ev) {
        let shown;
        if (ev.type === 'reasoning') {
          view.reasoning += ev.text;
          view.status = 'Thinking…';
          shown = { type: 'reasoning', text: ev.text };
        } else if (ev.type === 'content') {
          view.live += ev.text;
          view.status = 'Answering…';
          shown = { type: 'content', text: ev.text };
        } else if (ev.type === 'tool') {
          view.live = ''; // text before a tool call was a step, not the answer
          view.steps.push(renderToolEvent(ev));
          view.status = 'Working…';
          shown = { type: 'tool', line: view.steps.at(-1) };
        } else return;
        notify({ type: 'event', conversationId, ev: shown });
      },
    });

    const meta = {};
    if (out.error) {
      meta.error = out.error.name === 'AbortError' ? 'stopped' : isLmDown(out.error) ? 'lm-down' : 'failed';
      meta.errorText = out.error.message;
    } else if (!out.final.trim() && out.result.kind === 'text') {
      meta.error = 'length';
    }
    if (out.result.kind === 'broken') meta.broken = out.result.errors;

    const saved = await db.addMessage(conversationId, {
      role: 'assistant',
      content: out.final || view.live,
      reasoning: out.reasoning,
      steps: out.steps.map((s) => renderToolEvent({ name: s.name, args: s.args, result: { text: s.text } })),
      report: out.result.kind === 'report' ? out.result.report : undefined,
      unverified: out.result.kind === 'report' ? out.result.unverified : undefined,
      meta,
    });
    const unread = viewer !== conversationId;
    if (unread) await db.setUnread(conversationId, true);
    notify({ type: 'turn-done', conversationId, message: saved, unread });
    return saved;
  }

  // One job at a time, like the panel's Send button. Resolves false if another job is running.
  async function run(conversationId, work) {
    if (job) return false;
    job = { conversationId, stopped: false, controller: null, view: null };
    notify({ type: 'busy', busy: true, conversationId });
    try {
      await db.openDb?.();
      await work();
    } catch (e) {
      notify({ type: 'error', message: e?.message || String(e) });
    } finally {
      job = null;
      notify({ type: 'busy', busy: false, conversationId });
    }
    return true;
  }

  return {
    // Several "@product-research" requests in one message run one after the other, each with its
    // own report, so the user can queue products and walk away. Stop or LM Studio going down ends it.
    send: ({ conversationId, text, attachments = [], loadSkills = [], thinking = true }) =>
      run(conversationId, async () => {
        const parts = loadSkills.includes(researchSkill) ? splitResearchRequests(text, researchSkill) : [text];
        for (const [i, part] of parts.entries()) {
          if (job.stopped) break;
          const message = await db.addMessage(conversationId, { role: 'user', content: part, attachments: i === 0 ? attachments : [] });
          notify({ type: 'user-message', conversationId, message });
          const saved = await respond({ conversationId, loadSkills, thinking });
          if (saved.meta?.error === 'stopped' || saved.meta?.error === 'lm-down') break;
        }
      }),
    // Answers again after the panel hid a failed reply.
    retry: ({ conversationId, thinking = true }) => run(conversationId, () => respond({ conversationId, loadSkills: [], thinking })),
    stop() {
      if (!job) return;
      job.stopped = true;
      job.controller?.abort();
    },
    status: () => (job ? { busy: true, conversationId: job.conversationId, view: job.view && { ...job.view, steps: [...job.view.steps] } } : { busy: false }),
    panelOpened() {
      panelOpen = true;
    },
    panelClosed() {
      panelOpen = false;
      viewer = null;
      for (const id of [...approvals.keys()]) answerApproval(id, false);
    },
    viewing(conversationId) {
      viewer = conversationId;
    },
    answerApproval,
  };
}
