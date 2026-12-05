// The separate window research happens in, so the user's own tabs are never touched.
// It is a popup-type window: Opera GX adds its own pinned tab to normal windows, which
// breaks screenshots (see docs/spike-results.md).
//
// Research runs in a private window, signed out, so stores can't tie the searches to the user
// or to their history. Sites that only work signed in (needsSignIn, such as Facebook Marketplace)
// get a second, normal window. If a private window can't be opened, research stops: it never
// falls back to browsing in the normal window.

const LOAD_TIMEOUT_MS = 30000;
const POLL_MS = 250;

export class PrivateWindowError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PrivateWindowError';
    this.fatal = true; // stops the whole turn instead of being handed to the model as text
  }
}

const NOT_ALLOWED = 'Research runs in private windows, but this extension isn\'t allowed to open them. In opera://extensions, open Details on Local Side Chat, turn on "Allow in private mode", then try again.';
const NOT_PRIVATE = 'Opera opened the research window as a normal window instead of a private one, so research stopped before visiting any site.';

export async function assertPrivateAllowed(chromeApi) {
  if (!(await chromeApi.extension.isAllowedIncognitoAccess())) throw new PrivateWindowError(NOT_ALLOWED);
}

export function createResearchWindow(chromeApi, { sleep = (ms) => new Promise((r) => setTimeout(r, ms)), needsSignIn = () => false } = {}) {
  const slots = { private: null, signedIn: null };
  let mode = 'private'; // the window the page tools act on: the one used last

  async function alive(slot) {
    if (!slot) return false;
    try {
      await chromeApi.windows.get(slot.windowId);
      await chromeApi.tabs.get(slot.tabId);
      return true;
    } catch {
      return false; // the user closed it
    }
  }

  async function open(which) {
    const isPrivate = which === 'private';
    if (isPrivate) await assertPrivateAllowed(chromeApi);
    const win = await chromeApi.windows.create({ url: 'about:blank', type: 'popup', focused: false, width: 1280, height: 900, ...(isPrivate ? { incognito: true } : {}) });
    if (isPrivate && win.incognito !== true) {
      await chromeApi.windows.remove(win.id).catch(() => {});
      throw new PrivateWindowError(NOT_PRIVATE);
    }
    return { windowId: win.id, tabId: win.tabs[0].id };
  }

  async function ensure() {
    if (!(await alive(slots[mode]))) slots[mode] = await open(mode);
    return slots[mode];
  }

  // Loads the address and returns the address the tab ended up on (after redirects).
  // Web addresses pick their window; about:blank stays in the current one.
  async function navigate(url) {
    if (/^https?:/i.test(url)) mode = needsSignIn(url) ? 'signedIn' : 'private';
    const { tabId } = await ensure();
    await chromeApi.tabs.update(tabId, { url });
    return settle();
  }

  // Waits until the tab has finished loading, then returns its address.
  async function settle() {
    const { tabId } = await ensure();
    let tab = await chromeApi.tabs.get(tabId);
    for (let waited = 0; tab.status !== 'complete' && waited < LOAD_TIMEOUT_MS; waited += POLL_MS) {
      await sleep(POLL_MS);
      tab = await chromeApi.tabs.get(tabId);
    }
    return tab.url;
  }

  // Closing the private window ends its session, so its cookies are gone by the next search.
  async function close() {
    for (const which of Object.keys(slots)) {
      if (slots[which]) await chromeApi.windows.remove(slots[which].windowId).catch(() => {});
      slots[which] = null;
    }
    mode = 'private';
  }

  return { ensure, navigate, settle, close };
}
