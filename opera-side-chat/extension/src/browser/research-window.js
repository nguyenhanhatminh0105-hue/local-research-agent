// The separate window research happens in, so the user's own tabs are never touched.
// It is a popup-type window: Opera GX adds its own pinned tab to normal windows, which
// breaks screenshots (see docs/spike-results.md).

const LOAD_TIMEOUT_MS = 30000;
const POLL_MS = 250;

export function createResearchWindow(chromeApi, { sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let windowId = null;
  let tabId = null;

  async function ensure() {
    if (windowId !== null) {
      try {
        await chromeApi.windows.get(windowId);
        await chromeApi.tabs.get(tabId);
        return { windowId, tabId };
      } catch {
        // The user closed it. Open a fresh one below.
      }
    }
    const win = await chromeApi.windows.create({ url: 'about:blank', type: 'popup', focused: false, width: 1280, height: 900 });
    windowId = win.id;
    tabId = win.tabs[0].id;
    return { windowId, tabId };
  }

  // Loads the address and returns the address the tab ended up on (after redirects).
  async function navigate(url) {
    await ensure();
    await chromeApi.tabs.update(tabId, { url });
    return settle();
  }

  // Waits until the tab has finished loading, then returns its address.
  async function settle() {
    let tab = await chromeApi.tabs.get(tabId);
    for (let waited = 0; tab.status !== 'complete' && waited < LOAD_TIMEOUT_MS; waited += POLL_MS) {
      await sleep(POLL_MS);
      tab = await chromeApi.tabs.get(tabId);
    }
    return tab.url;
  }

  async function close() {
    if (windowId === null) return;
    await chromeApi.windows.remove(windowId).catch(() => {});
    windowId = null;
    tabId = null;
  }

  return { ensure, navigate, settle, close };
}
