// Seeing the user's own tab: screenshots, area selection, recording and reading the page.
// These act on whatever the user is looking at, so they need the all-sites permission,
// asked for once. (The research tools are separately locked to approved sites in code.)

import { extractPageInPage } from './page-scripts.js';
import { cropDataUrl, scaleImageToDataUrl } from '../media/frames.js';

const ALL_SITES = { origins: ['<all_urls>'] };
const UNREADABLE = "This page can't be read by extensions.";

// Must be called from a click, because the browser only shows the prompt then.
export async function ensureAllSites(chromeApi) {
  if (await chromeApi.permissions.contains(ALL_SITES)) return true;
  if (await chromeApi.permissions.request(ALL_SITES)) return true;
  throw new Error('Permission to see pages was not given.');
}

export async function currentUserTab(chromeApi) {
  const [tab] = await chromeApi.tabs.query({ active: true, lastFocusedWindow: true, windowType: 'normal' });
  const found = tab || (await chromeApi.tabs.query({ active: true, windowType: 'normal' }))[0];
  if (!found) throw new Error('No open tab found.');
  if (!/^https?:/.test(found.url || '')) throw new Error(UNREADABLE);
  return found;
}

async function rawScreenshot(chromeApi, tab) {
  return chromeApi.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
}

export async function captureCurrentTab(chromeApi) {
  await ensureAllSites(chromeApi);
  const tab = await currentUserTab(chromeApi);
  const dataUrl = await rawScreenshot(chromeApi, tab);
  return scaleImageToDataUrl(await (await fetch(dataUrl)).blob());
}

// Injected into the page: lets the user drag a box, resolves with it in device pixels (null if cancelled).
function selectAreaInPage() {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;cursor:crosshair;background:rgba(0,0,0,.25)';
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;border:2px solid #fa1e4e;background:rgba(255,255,255,.15);display:none';
    overlay.appendChild(box);
    let start = null;
    const finish = (rect) => {
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
      // Give the page two frames to repaint without the overlay before the screenshot.
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(rect)));
    };
    const onKey = (e) => {
      if (e.key === 'Escape') finish(null);
    };
    overlay.addEventListener('mousedown', (e) => {
      start = { x: e.clientX, y: e.clientY };
      box.style.display = 'block';
    });
    overlay.addEventListener('mousemove', (e) => {
      if (!start) return;
      box.style.left = Math.min(start.x, e.clientX) + 'px';
      box.style.top = Math.min(start.y, e.clientY) + 'px';
      box.style.width = Math.abs(e.clientX - start.x) + 'px';
      box.style.height = Math.abs(e.clientY - start.y) + 'px';
    });
    overlay.addEventListener('mouseup', (e) => {
      if (!start) return;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.abs(e.clientX - start.x);
      const h = Math.abs(e.clientY - start.y);
      finish(w < 5 || h < 5 ? null : { x: Math.min(start.x, e.clientX) * dpr, y: Math.min(start.y, e.clientY) * dpr, w: w * dpr, h: h * dpr });
    });
    document.addEventListener('keydown', onKey, true);
    document.documentElement.appendChild(overlay);
  });
}

// Resolves with a data URL, or null if the user pressed Escape.
export async function captureArea(chromeApi) {
  await ensureAllSites(chromeApi);
  const tab = await currentUserTab(chromeApi);
  const [injection] = await chromeApi.scripting.executeScript({ target: { tabId: tab.id }, func: selectAreaInPage });
  if (!injection?.result) return null;
  return cropDataUrl(await rawScreenshot(chromeApi, tab), injection.result);
}

async function tabStream(chromeApi, tab) {
  try {
    const id = await chromeApi.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    return await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: id } } });
  } catch {
    // Fall back to the browser's own "choose what to share" picker.
    return navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  }
}

// Starts recording the user's tab. `done` resolves with the video when it stops (by itself after maxSeconds).
export async function recordTab(chromeApi, { maxSeconds = 30, onTick = () => {} } = {}) {
  await ensureAllSites(chromeApi);
  const stream = await tabStream(chromeApi, await currentUserTab(chromeApi));
  const recorder = new MediaRecorder(stream);
  const chunks = [];
  let seconds = 0;
  recorder.ondataavailable = (e) => chunks.push(e.data);
  const timer = setInterval(() => {
    onTick(++seconds);
    if (seconds >= maxSeconds) stop();
  }, 1000);
  const stop = () => {
    clearInterval(timer);
    if (recorder.state !== 'inactive') recorder.stop();
  };
  const done = new Promise((resolve) => {
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      resolve(new Blob(chunks, { type: recorder.mimeType || 'video/webm' }));
    };
  });
  stream.getVideoTracks()[0]?.addEventListener('ended', stop);
  recorder.start(1000);
  return { stop, done };
}

export async function readCurrentPage(chromeApi) {
  await ensureAllSites(chromeApi);
  const tab = await currentUserTab(chromeApi);
  let injection;
  try {
    [injection] = await chromeApi.scripting.executeScript({ target: { tabId: tab.id }, func: extractPageInPage, args: [{}] });
  } catch {
    throw new Error(UNREADABLE);
  }
  if (!injection?.result) throw new Error(UNREADABLE);
  const { url, title, text } = injection.result;
  return { url, title, text };
}
