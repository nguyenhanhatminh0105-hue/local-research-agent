// The message box: text, attachments (images, screenshots, recordings, page text) and the @ skill picker.

import { captureCurrentTab, captureArea, recordTab, readCurrentPage } from '../browser/capture.js';
import { scaleImageToDataUrl, videoToFrames } from '../media/frames.js';

const $ = (id) => document.getElementById(id);

export function createComposer({ getSkills, onSend, onStop, onError }) {
  const input = $('input');
  const sendBtn = $('btn-send');
  const tray = $('attachments');
  const menu = $('skill-menu');
  const recordBtn = $('btn-record');
  let attachments = [];
  let busy = false;
  let recording = null;
  let menuItems = [];
  let menuIndex = 0;

  // ----- attachments -----
  function renderTray() {
    tray.replaceChildren(...attachments.map((a, i) => {
      const el = document.createElement('div');
      const remove = document.createElement('button');
      remove.className = 'x';
      remove.textContent = '×';
      remove.setAttribute('aria-label', 'Remove attachment');
      remove.onclick = () => {
        attachments.splice(i, 1);
        renderTray();
      };
      if (a.kind === 'image') {
        el.className = 'att';
        const img = document.createElement('img');
        img.src = a.dataUrl;
        img.alt = 'Attached image';
        el.append(img, remove);
      } else {
        el.className = 'att chip';
        el.append(a.kind === 'frames' ? `${a.name} (${a.frames.length} frames)` : `Page: ${a.title || a.url}`, remove);
      }
      return el;
    }));
  }

  function add(attachment) {
    attachments.push(attachment);
    renderTray();
    input.focus();
  }

  async function addFile(file) {
    if (file.type.startsWith('image/')) add({ kind: 'image', dataUrl: await scaleImageToDataUrl(file) });
    else if (file.type.startsWith('video/')) add({ kind: 'frames', name: 'video', frames: await videoToFrames(file) });
    else throw new Error('Only images and videos can be attached.');
  }

  const guarded = (fn) => async (...args) => {
    try {
      await fn(...args);
    } catch (e) {
      onError(e);
    }
  };

  $('btn-attach').onclick = () => $('file').click();
  $('file').onchange = guarded(async (e) => {
    for (const file of e.target.files) await addFile(file);
    e.target.value = '';
  });
  $('btn-shot').onclick = guarded(async () => add({ kind: 'image', dataUrl: await captureCurrentTab(chrome) }));
  $('btn-area').onclick = guarded(async () => {
    const dataUrl = await captureArea(chrome);
    if (dataUrl) add({ kind: 'image', dataUrl });
  });
  $('btn-page').onclick = guarded(async () => add({ kind: 'page', ...(await readCurrentPage(chrome)) }));

  recordBtn.onclick = guarded(async () => {
    if (recording) {
      recording.stop();
      return;
    }
    const time = $('record-time');
    recording = await recordTab(chrome, { maxSeconds: 30, onTick: (s) => (time.textContent = `${s}s`) });
    recordBtn.classList.add('active');
    recordBtn.title = 'Stop recording';
    time.textContent = '0s';
    try {
      const blob = await recording.done;
      time.textContent = '…';
      add({ kind: 'frames', name: 'tab recording', frames: await videoToFrames(blob) });
    } finally {
      recording = null;
      recordBtn.classList.remove('active');
      recordBtn.title = 'Record this tab (up to 30 seconds)';
      time.textContent = '';
    }
  });

  input.addEventListener('paste', guarded(async (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    for (const file of files) await addFile(file);
  }));
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', guarded(async (e) => {
    e.preventDefault();
    for (const file of e.dataTransfer?.files || []) await addFile(file);
  }));

  // ----- @ skill picker -----
  const mention = () => input.value.slice(0, input.selectionStart).match(/(^|\s)@([\w-]*)$/);

  async function updateMenu() {
    const m = mention();
    const all = m ? await getSkills() : [];
    menuItems = m ? all.filter((s) => s.name.startsWith(m[2].toLowerCase())) : [];
    menuIndex = 0;
    menu.hidden = menuItems.length === 0;
    menu.replaceChildren(...menuItems.map((s, i) => {
      const b = document.createElement('button');
      b.className = i === menuIndex ? 'sel' : '';
      const small = document.createElement('small');
      small.textContent = s.description;
      b.append(`@${s.name}`, small);
      b.onmousedown = (e) => {
        e.preventDefault();
        pick(s);
      };
      return b;
    }));
  }

  function pick(skill) {
    const before = input.value.slice(0, input.selectionStart).replace(/@[\w-]*$/, `@${skill.name} `);
    input.value = before + input.value.slice(input.selectionStart);
    input.selectionStart = input.selectionEnd = before.length;
    menu.hidden = true;
    menuItems = [];
    input.focus();
  }

  function autosize() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight + 2, 160) + 'px';
  }

  input.addEventListener('input', () => {
    autosize();
    updateMenu();
  });

  // ----- sending -----
  async function submit() {
    if (busy) return onStop();
    const text = input.value.trim();
    if (!text && !attachments.length) return;
    const names = (await getSkills()).map((s) => s.name);
    const loadSkills = [...text.matchAll(/(?:^|\s)@([\w-]+)/g)].map((m) => m[1]).filter((n) => names.includes(n));
    const sending = attachments;
    attachments = [];
    input.value = '';
    renderTray();
    autosize();
    menu.hidden = true;
    onSend({ text, attachments: sending, loadSkills });
  }

  input.addEventListener('keydown', (e) => {
    if (!menu.hidden && menuItems.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        menuIndex = (menuIndex + (e.key === 'ArrowDown' ? 1 : menuItems.length - 1)) % menuItems.length;
        [...menu.children].forEach((b, i) => b.classList.toggle('sel', i === menuIndex));
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pick(menuItems[menuIndex]);
        return;
      }
      if (e.key === 'Escape') {
        menu.hidden = true;
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  });
  sendBtn.onclick = submit;

  return {
    setBusy(value) {
      busy = value;
      sendBtn.textContent = busy ? 'Stop' : 'Send';
      sendBtn.classList.toggle('primary', !busy);
    },
    focus: () => input.focus(),
  };
}
