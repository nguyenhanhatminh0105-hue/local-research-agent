import { createResearchWindow, PrivateWindowError } from '../../extension/src/browser/research-window.js';
import { needsSignIn } from '../../extension/src/guard/rules.js';

// A fake browser that remembers each window it opens, whether it is private, and where its tab is.
function fakeBrowser({ privateAllowed = true, honoursIncognito = true } = {}) {
  const windows = new Map();
  let nextId = 1;
  const tabOwner = (tabId) => [...windows.values()].find((w) => w.tabId === tabId);
  const chromeApi = {
    extension: { isAllowedIncognitoAccess: async () => privateAllowed },
    windows: {
      create: async (opts) => {
        const w = { id: nextId++, tabId: nextId++, incognito: Boolean(opts.incognito && honoursIncognito), type: opts.type, url: opts.url, open: true };
        windows.set(w.id, w);
        return { id: w.id, incognito: w.incognito, type: w.type, tabs: [{ id: w.tabId }] };
      },
      get: async (id) => {
        if (!windows.get(id)?.open) throw new Error('No window with id');
        return { id };
      },
      remove: async (id) => {
        if (windows.get(id)) windows.get(id).open = false;
      },
    },
    tabs: {
      get: async (id) => {
        const w = tabOwner(id);
        if (!w?.open) throw new Error('No tab with id');
        return { id, url: w.url, status: 'complete' };
      },
      update: async (id, { url }) => {
        tabOwner(id).url = url;
      },
    },
  };
  const all = () => [...windows.values()];
  return { chromeApi, all, open: () => all().filter((w) => w.open) };
}

const make = (browser) => createResearchWindow(browser.chromeApi, { sleep: async () => {}, needsSignIn });

test('a store opens in a private popup window', async () => {
  const browser = fakeBrowser();
  const rw = make(browser);
  await rw.navigate('https://www.amazon.ca/s?k=monitor');
  expect(browser.all()).toHaveLength(1);
  expect(browser.all()[0]).toMatchObject({ incognito: true, type: 'popup', url: 'https://www.amazon.ca/s?k=monitor' });
});

test('Marketplace opens in a separate signed-in window, and stores go back to the private one', async () => {
  const browser = fakeBrowser();
  const rw = make(browser);
  await rw.navigate('https://www.bestbuy.ca/en-ca/search?search=monitor');
  await rw.navigate('https://www.facebook.com/marketplace/saskatoon/search?query=monitor');
  await rw.navigate('https://www.kijiji.ca/b-saskatoon/monitor/k0l1700197');

  const [priv, signedIn] = browser.all();
  expect(browser.all()).toHaveLength(2);
  expect(signedIn).toMatchObject({ incognito: false, type: 'popup', url: 'https://www.facebook.com/marketplace/saskatoon/search?query=monitor' });
  expect(priv).toMatchObject({ incognito: true, url: 'https://www.kijiji.ca/b-saskatoon/monitor/k0l1700197' });
  // The page tools act on the window that was used last.
  expect((await rw.ensure()).tabId).toBe(priv.tabId);
});

test('blanking the page stays in the window it is on', async () => {
  const browser = fakeBrowser();
  const rw = make(browser);
  await rw.navigate('https://www.amazon.ca/');
  await rw.navigate('https://www.facebook.com/marketplace/');
  await rw.navigate('about:blank');
  const [priv, signedIn] = browser.all();
  expect(signedIn.url).toBe('about:blank');
  expect(priv.url).toBe('https://www.amazon.ca/');
});

test('without private access, nothing is opened and the run stops', async () => {
  const browser = fakeBrowser({ privateAllowed: false });
  const rw = make(browser);
  const err = await rw.navigate('https://www.amazon.ca/').catch((e) => e);
  expect(err).toBeInstanceOf(PrivateWindowError);
  expect(err.fatal).toBe(true);
  expect(err.message).toMatch(/Allow in private mode/);
  expect(browser.all()).toHaveLength(0);
});

test('a window that Opera opened as a normal one is closed before any site loads', async () => {
  const browser = fakeBrowser({ honoursIncognito: false });
  const rw = make(browser);
  const err = await rw.navigate('https://www.amazon.ca/').catch((e) => e);
  expect(err).toBeInstanceOf(PrivateWindowError);
  expect(browser.open()).toHaveLength(0);
  expect(browser.all()[0].url).toBe('about:blank');
});

test('close shuts both windows, and the next search starts a fresh private window', async () => {
  const browser = fakeBrowser();
  const rw = make(browser);
  await rw.navigate('https://www.facebook.com/marketplace/');
  await rw.navigate('https://www.amazon.ca/');
  await rw.close();
  expect(browser.open()).toHaveLength(0);

  await rw.navigate('https://www.newegg.ca/');
  expect(browser.open()).toHaveLength(1);
  expect(browser.open()[0]).toMatchObject({ incognito: true, url: 'https://www.newegg.ca/' });
});
