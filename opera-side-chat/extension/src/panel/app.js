// Side panel entry point: conversations, the message list, settings.
// All model work runs in this page, so closing the panel stops everything.

import * as db from '../store/db.js';
import { checkServer, LmUnavailableError } from '../lm/client.js';
import { ensureAllSites } from '../browser/capture.js';
import { createComposer } from './composer.js';
import { renderMarkdown, renderReport, reportToMarkdown, renderToolEvent } from './render.js';
import { runTurn, skills, RESEARCH_SKILL } from './session.js';
import { splitResearchRequests } from './turn-helpers.js';
import { initWatch } from './watch.js';

const LM_DOWN = "LM Studio isn't running. Open LM Studio, then press Retry.";
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const list = $('messages');
let current = null; // the open conversation
let controller = null; // set while the model is working
let watchRunner = null;

// ---------- banner ----------
let bannerRetry = null;
function showBanner(text, retry = null) {
  $('banner-text').textContent = text;
  $('banner-retry').hidden = !retry;
  bannerRetry = retry;
  $('banner').hidden = false;
}
const hideBanner = () => ($('banner').hidden = true);
$('banner-retry').onclick = () => bannerRetry?.();

function showError(e) {
  if (e?.name === 'AbortError' || e?.name === 'NotAllowedError') return;
  showBanner(e?.message || String(e));
  setTimeout(hideBanner, 6000);
}

async function checkLmStudio() {
  const { baseUrl } = await db.getSettings();
  const status = await checkServer({ baseUrl });
  if (status.ok) hideBanner();
  else showBanner(LM_DOWN, checkLmStudio);
  return status;
}

// ---------- messages ----------
const nearBottom = () => list.scrollHeight - list.scrollTop - list.clientHeight < 80;
function append(node) {
  const stick = nearBottom();
  list.querySelector('.empty')?.remove();
  list.append(node);
  if (stick) list.scrollTop = list.scrollHeight;
}

function userEl(m) {
  const node = el('div', { className: 'msg user' });
  const images = (m.attachments || []).flatMap((a) => (a.kind === 'image' ? [a.dataUrl] : a.kind === 'frames' ? a.frames.slice(0, 3).map((f) => f.dataUrl) : []));
  const chips = (m.attachments || []).filter((a) => a.kind !== 'image').map((a) => el('span', { className: 'chip' }, a.kind === 'frames' ? `${a.name}, ${a.frames.length} frames` : `Page: ${a.title || a.url}`));
  if (images.length || chips.length) node.append(el('div', { className: 'thumbs' }, ...images.map((src) => el('img', { src, alt: 'Attached image' })), ...chips));
  node.append(m.content || '');
  return node;
}

// An assistant message, both while it streams and once saved.
function assistantView() {
  const thinkText = el('pre');
  const think = el('details', { className: 'think', hidden: true }, el('summary', {}, 'Thinking…'), thinkText);
  const stepSummary = el('summary');
  const stepList = el('ul');
  const steps = el('details', { className: 'steps', hidden: true }, stepSummary, stepList);
  const status = el('div', { className: 'status' }, 'Working…');
  const body = el('div', { className: 'body' });
  const notes = el('div');
  const actions = el('div', { className: 'actions' });
  const root = el('div', { className: 'msg assistant' }, think, steps, status, body, notes, actions);
  let pendingHtml = null;

  const addStep = (line) => {
    steps.hidden = false;
    stepList.append(el('li', {}, line));
    stepSummary.textContent = line;
    stepList.scrollTop = stepList.scrollHeight;
  };

  return {
    root,
    addReasoning(text) {
      think.hidden = false;
      thinkText.textContent += text;
    },
    addStep,
    setStatus: (text) => (status.textContent = text),
    // Streams the answer as it is written; a research result is JSON, so that shows a status instead.
    setLive(text) {
      if (/^\s*(```|\{)/.test(text)) {
        status.textContent = 'Writing up the results…';
        return;
      }
      if (pendingHtml === null) {
        requestAnimationFrame(() => {
          const stick = nearBottom();
          body.innerHTML = renderMarkdown(pendingHtml);
          pendingHtml = null;
          if (stick) list.scrollTop = list.scrollHeight;
        });
      }
      pendingHtml = text;
    },
    clearLive: () => (body.innerHTML = ''),
    finish(m) {
      status.remove();
      think.hidden = !m.reasoning;
      think.querySelector('summary').textContent = 'Thinking';
      thinkText.textContent = m.reasoning || '';
      if (m.steps?.length) {
        steps.hidden = false;
        stepSummary.textContent = `${m.steps.length} step${m.steps.length === 1 ? '' : 's'}`;
        stepList.replaceChildren(...m.steps.map((line) => el('li', {}, line)));
      }
      const note = (text, bad = false) => notes.append(el('div', { className: `note${bad ? ' bad' : ''}` }, text));

      if (m.report) {
        body.innerHTML = renderReport(m.report, m.unverified || []);
      } else if (m.meta?.broken) {
        body.replaceChildren(el('p', {}, "I couldn't read the research result. Here's what the model returned:"), el('pre', {}, m.content));
        note(m.meta.broken.slice(0, 4).join('; '), true);
      } else {
        body.innerHTML = renderMarkdown(m.content || '');
      }

      const error = m.meta?.error;
      if (error === 'lm-down') {
        note(LM_DOWN, true);
        actions.append(el('button', { textContent: 'Retry', onclick: () => retry(m, root) }));
      } else if (error === 'stopped') {
        note('Stopped.');
      } else if (error === 'length') {
        note('The model ran out of room before answering. Try again, or switch Think off.', true);
        actions.append(el('button', { textContent: 'Retry', onclick: () => retry(m, root) }));
      } else if (error) {
        note(`Something went wrong: ${m.meta.errorText || 'unknown error'}`, true);
        actions.append(el('button', { textContent: 'Retry', onclick: () => retry(m, root) }));
      }

      if (m.report) actions.append(el('button', { textContent: 'Show full table', onclick: () => chrome.tabs.create({ url: chrome.runtime.getURL(`report.html?message=${m.id}`) }) }));
      if (m.content || m.report) actions.append(el('button', { textContent: 'Save as file', onclick: () => saveAsFile(m) }));
      for (const extra of messageActions) extra(m, actions);
    },
  };
}

// Other modules (watch mode) can add buttons to finished assistant messages.
export const messageActions = [];

function saveAsFile(m) {
  const text = m.report ? reportToMarkdown(m.report, m.unverified || []) : m.content;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  const day = new Date(m.createdAt).toISOString().slice(0, 10);
  chrome.downloads.download({ url, filename: `${m.report ? 'research' : 'chat'}-${day}.md`, saveAs: true }).catch(showError);
}

function messageEl(m) {
  if (m.role === 'user') return userEl(m);
  const view = assistantView();
  view.finish(m);
  return view.root;
}

async function renderConversation() {
  const messages = (await db.getMessages(current.id)).filter((m) => !m.meta?.hidden);
  list.replaceChildren(...messages.map(messageEl));
  if (!messages.length) {
    list.append(el('div', { className: 'empty' }, el('b', {}, 'Chat with the model on this PC'), 'Attach a screenshot, record the tab, read the page, or type @ to use a skill such as product-research.'));
  }
  list.scrollTop = list.scrollHeight;
  $('title').value = current.title;
}

// ---------- asking the model ----------
function askApproval(domain, reason) {
  return new Promise((resolve) => {
    const card = el('div', { className: 'card' }, el('b', {}, `Allow research on ${domain}?`), el('div', { className: 'note' }, reason || 'The assistant wants to check this site.'));
    const answer = async (ok) => {
      // The browser also has to let the extension read that site; this click is the moment to ask.
      if (ok) ok = await chrome.permissions.request({ origins: [`https://${domain}/*`, `https://*.${domain}/*`] }).catch(() => false);
      card.replaceChildren(`${ok ? 'Allowed' : 'Not allowed'}: ${domain}`);
      resolve(ok);
    };
    card.append(el('div', { className: 'row' }, el('button', { className: 'primary', textContent: 'Allow', onclick: () => answer(true) }), el('button', { textContent: "Don't allow", onclick: () => answer(false) })));
    append(card);
    controller?.signal.addEventListener('abort', () => resolve(false));
  });
}

async function respond({ loadSkills = [], conversation = current } = {}) {
  controller = new AbortController();
  composer.setBusy(true);
  const view = assistantView();
  append(view.root);
  let live = '';

  const out = await runTurn({
    conversationId: conversation.id,
    signal: controller.signal,
    thinking: $('think').checked,
    loadSkills,
    approveDomain: askApproval,
    onEvent(ev) {
      if (ev.type === 'reasoning') {
        view.addReasoning(ev.text);
        view.setStatus('Thinking…');
      } else if (ev.type === 'content') {
        live += ev.text;
        view.setStatus('Answering…');
        view.setLive(live);
      } else if (ev.type === 'tool') {
        live = '';
        view.clearLive();
        view.addStep(renderToolEvent(ev));
        view.setStatus('Working…');
      }
    },
  });

  const meta = {};
  if (out.error) {
    meta.error = out.error.name === 'AbortError' ? 'stopped' : out.error instanceof LmUnavailableError ? 'lm-down' : 'failed';
    meta.errorText = out.error.message;
    if (meta.error === 'lm-down') showBanner(LM_DOWN, checkLmStudio);
  } else if (!out.final.trim() && out.result.kind === 'text') {
    meta.error = 'length';
  }
  if (out.result.kind === 'broken') meta.broken = out.result.errors;

  const saved = await db.addMessage(conversation.id, {
    role: 'assistant',
    content: out.final || live,
    reasoning: out.reasoning,
    steps: out.steps.map((s) => renderToolEvent({ name: s.name, args: s.args, result: { text: s.text } })),
    report: out.result.kind === 'report' ? out.result.report : undefined,
    unverified: out.result.kind === 'report' ? out.result.unverified : undefined,
    meta,
  });
  controller = null;
  composer.setBusy(false);
  if (current?.id === conversation.id) view.finish(saved);
  else await db.setUnread(conversation.id, true).then(refreshUnread);
  return saved;
}

// Retry: hide the failed attempt from the model and the list, then ask again.
async function retry(m, node) {
  if (controller) return;
  await db.updateMessage(m.id, { meta: { ...m.meta, hidden: true } });
  node.remove();
  if ((await checkLmStudio()).ok) await respond();
}

async function send({ text, attachments, loadSkills }) {
  if (controller) return;
  // The user comes first: a watch re-check in progress gives way and runs again later.
  watchRunner?.interrupt();
  // Research screenshots need the all-sites permission; this keypress or click is the moment to ask.
  if (loadSkills.includes(RESEARCH_SKILL)) await ensureAllSites(chrome).catch(() => {});
  const conversation = current;
  if (conversation.title === 'New chat' && text) {
    conversation.title = text.replace(/\s+/g, ' ').slice(0, 48);
    await db.renameConversation(conversation.id, conversation.title);
    $('title').value = conversation.title;
  }
  // Several "@product-research" requests in one message run one after the other, each with its own
  // report, so the user can queue products and walk away. Stop (or LM Studio going down) ends the queue.
  const parts = loadSkills.includes(RESEARCH_SKILL) ? splitResearchRequests(text, RESEARCH_SKILL) : [text];
  for (const [i, part] of parts.entries()) {
    const message = await db.addMessage(conversation.id, { role: 'user', content: part, attachments: i === 0 ? attachments : [] });
    if (current?.id === conversation.id) {
      append(userEl(message));
      list.scrollTop = list.scrollHeight;
    }
    const saved = await respond({ loadSkills, conversation });
    if (saved.meta?.error === 'stopped' || saved.meta?.error === 'lm-down') break;
  }
}

const composer = createComposer({
  getSkills: () => skills.loadSkillIndex().catch(() => []),
  onSend: (payload) => send(payload).catch(showError),
  onStop: () => controller?.abort(),
  onError: showError,
});

// ---------- conversations ----------
async function openConversation(conversation) {
  current = conversation;
  if (conversation.unread) await db.setUnread(conversation.id, false);
  await renderConversation();
  refreshUnread();
}

async function newConversation() {
  const all = await db.listConversations();
  const empty = all.find((c) => c.title === 'New chat');
  await openConversation(empty && !(await db.getMessages(empty.id)).length ? empty : await db.createConversation());
  composer.focus();
}

export async function refreshUnread() {
  const all = await db.listConversations();
  $('unread-dot').hidden = !all.some((c) => c.unread && c.id !== current?.id);
}

async function renderChatList() {
  const all = await db.listConversations();
  $('chat-list').replaceChildren(...all.map((c) => el('li', { className: c.id === current?.id ? 'current' : '' },
    c.unread ? el('span', { className: 'dot', title: 'New update' }) : '',
    el('button', { className: 'open', textContent: c.title, onclick: async () => {
      $('drawer').hidden = true;
      await openConversation(c);
    } }),
    el('button', { className: 'icon', textContent: '×', title: 'Delete this chat', onclick: async () => {
      await db.deleteConversation(c.id);
      await db.setKv(`conv:${c.id}`, undefined);
      if (c.id === current?.id) await newConversation();
      renderChatList();
    } }),
  )));
}

$('btn-chats').onclick = async () => {
  await renderChatList();
  $('drawer').hidden = false;
};
$('btn-new').onclick = () => newConversation().catch(showError);
$('title').onchange = async (e) => {
  current.title = e.target.value.trim() || 'New chat';
  e.target.value = current.title;
  await db.renameConversation(current.id, current.title);
};
$('title').onkeydown = (e) => e.key === 'Enter' && e.target.blur();
for (const close of document.querySelectorAll('[data-close]')) close.onclick = () => ($(close.dataset.close).hidden = true);

// ---------- settings ----------
// Other modules (watch mode) can fill in parts of the settings sheet when it opens.
export const settingsSections = [];

async function openSettings() {
  const settings = await db.getSettings();
  $('set-url').value = settings.baseUrl;
  $('set-model').value = settings.model;
  $('set-status').textContent = '';
  $('set-prefs').value = await skills.readSkillFile(RESEARCH_SKILL, 'preferences.md').catch(() => '');
  $('set-allow-status').textContent = (await chrome.permissions.contains({ origins: ['<all_urls>'] })) ? 'Allowed.' : 'Not allowed yet.';
  const domains = await db.getKv('approvedDomains', []);
  $('set-domains').replaceChildren(...domains.map((d) => el('li', {}, el('span', {}, d), el('button', { textContent: 'Remove', onclick: async () => {
    await db.setKv('approvedDomains', (await db.getKv('approvedDomains', [])).filter((x) => x !== d));
    openSettings();
  } }))));
  for (const section of settingsSections) await section();
  $('settings').hidden = false;
}

$('btn-settings').onclick = () => openSettings().catch(showError);
$('set-save').onclick = async () => {
  await db.saveSettings({ baseUrl: $('set-url').value.trim().replace(/\/+$/, ''), model: $('set-model').value.trim() });
  const status = await checkLmStudio();
  $('set-status').textContent = status.ok ? `Connected. Models: ${status.models.join(', ')}` : LM_DOWN;
};
$('set-allow').onclick = async () => {
  const ok = await ensureAllSites(chrome).then(() => true, () => false);
  $('set-allow-status').textContent = ok ? 'Allowed.' : 'Not allowed.';
};
$('set-prefs-save').onclick = async () => {
  await db.setKv(`prefs:${RESEARCH_SKILL}`, $('set-prefs').value);
  $('set-prefs-save').textContent = 'Saved';
  setTimeout(() => ($('set-prefs-save').textContent = 'Save preferences'), 1500);
};

// ---------- start ----------
export const getCurrentConversation = () => current;
export const isBusy = () => controller !== null;
export { append as appendToList, messageEl, openConversation };

await db.openDb();
const existing = await db.listConversations();
await openConversation(existing[0] || (await db.createConversation()));
checkLmStudio();
composer.focus();

// Watch mode starts with the panel and stops with it.
watchRunner = initWatch({
  messageActions,
  settingsSections,
  getCurrent: () => current,
  isBusy: () => controller !== null,
  useThinking: () => $('think').checked,
  showMessage: (m) => append(messageEl(m)),
  refreshUnread,
});
