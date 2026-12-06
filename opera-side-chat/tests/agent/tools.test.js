import { createResearchWindow } from '../../extension/src/browser/research-window.js';
import { createToolExecutor } from '../../extension/src/agent/tools.js';
import { VisitLedger } from '../../extension/src/report/schema.js';

const el = (o) => ({ tag: 'button', type: '', role: '', label: '', name: '', id: '', placeholder: '', autocomplete: '', inForm: false, formIsSearch: false, ...o });

function setup({ elements = {}, redirects = {}, pageText = 'Monitor $180 ' + 'listing details '.repeat(120), pageTexts = null, approve = async () => true, clickGoesTo = null, privateAllowed = true, pageLimits, backTo = 'https://www.kijiji.ca/back', hangReads = 0 } = {}) {
  const calls = { created: 0, navigated: [], acted: [], paced: [], slept: [], approvals: [], wentBack: 0 };
  const state = { windowOpen: false, url: 'about:blank', nextId: 1 };
  const chromeApi = {
    extension: { isAllowedIncognitoAccess: async () => privateAllowed },
    windows: {
      create: async (opts) => { calls.created++; calls.createOpts = opts; state.windowOpen = true; state.windowId = state.nextId++; state.tabId = state.nextId++; state.url = 'about:blank'; return { id: state.windowId, incognito: Boolean(opts.incognito), tabs: [{ id: state.tabId }] }; },
      get: async (id) => { if (!state.windowOpen || id !== state.windowId) throw new Error('No window with id'); return { id }; },
      remove: async () => { state.windowOpen = false; },
    },
    tabs: {
      get: async (id) => { if (!state.windowOpen || id !== state.tabId) throw new Error('No tab with id'); return { id, url: state.url, status: 'complete', title: 'T' }; },
      update: async (id, { url }) => { calls.navigated.push(url); state.url = redirects[url] || url; },
      goBack: async () => { calls.wentBack++; state.url = backTo; },
      captureVisibleTab: async () => 'data:image/jpeg;base64,SHOT',
    },
    scripting: {
      executeScript: async ({ func, args = [] }) => {
        // The real browser rejects undefined arguments ("Value is unserializable").
        if (args.some((a) => a === undefined)) throw new Error('Value is unserializable.');
        if (func.name === 'extractPageInPage') {
          // A page whose renderer stopped answering: the injection never settles.
          if (hangReads > 0) { hangReads--; return new Promise(() => {}); }
          calls.extractArgs = args;
          // An entry is page text, or a whole page ({ text, elements }).
          const next = pageTexts ? (pageTexts.length > 1 ? pageTexts.shift() : pageTexts[0]) : pageText;
          const content = typeof next === 'string' ? { text: next, elements: [{ n: 1, label: 'Next', kind: 'link' }] } : next;
          return [{ result: { url: state.url, title: 'T', truncated: false, ...content } }];
        }
        if (func.name === 'describeElementInPage') return [{ result: elements[args[0]] ?? null }];
        if (func.name === 'actOnElementInPage') { calls.acted.push(args); if (clickGoesTo) state.url = clickGoesTo; return [{ result: { ok: true } }]; }
        return [{ result: undefined }];
      },
    },
  };
  const sleep = async (ms) => { calls.slept.push(ms); };
  const ledger = new VisitLedger();
  const notes = [];
  const prefs = [];
  const executor = createToolExecutor({
    chromeApi,
    researchWindow: createResearchWindow(chromeApi, { sleep }),
    pacer: { wait: async (host) => { calls.paced.push(host); } },
    ledger,
    skills: {
      getSkill: async (name) => { if (name !== 'product-research') throw new Error(`Unknown skill "${name}"`); return { name, description: 'd', body: 'SKILL BODY' }; },
      readSkillFile: async (name, path) => `FILE ${path}`,
      savePreference: async (name, heading, line) => { prefs.push([name, heading, line]); return 'saved'; },
    },
    skillSuffix: (name) => (name === 'product-research' ? '\n\nFORMAT' : ''),
    extraDomains: () => [],
    approveDomain: async (domain, reason) => { calls.approvals.push([domain, reason]); return approve(domain); },
    notes,
    sleep,
    scriptTimeoutMs: 20,
    ...(pageLimits ? { pageLimits } : {}),
  });
  return { executor, calls, state, ledger, notes, prefs };
}

test('open_page paces, navigates, records the visit and returns the page', async () => {
  const { executor, calls, ledger } = setup();
  const r = await executor.execute('open_page', { url: 'https://www.temu.com/x' });
  expect(calls.paced).toEqual(['www.temu.com']);
  expect(calls.navigated).toEqual(['https://www.temu.com/x']);
  expect(ledger.has('https://www.temu.com/x')).toBe(true);
  expect(r.text).toContain('Monitor $180');
  expect(r.text).toContain('[1] link "Next"');
  expect(calls.createOpts).toMatchObject({ type: 'popup', width: 1280, height: 900 });
});

test('open_page refuses sites that are not approved', async () => {
  const { executor, calls, ledger } = setup();
  const r = await executor.execute('open_page', { url: 'https://randomshop.ca' });
  expect(r.text.startsWith('REFUSED:')).toBe(true);
  expect(calls.navigated).toEqual([]);
  expect(ledger.has('https://randomshop.ca')).toBe(false);
});

test('a redirect to a site that is not approved is undone and refused', async () => {
  const { executor, calls, ledger, state } = setup({ redirects: { 'https://www.amazon.ca/out': 'https://tracker.example.com/landing' } });
  const r = await executor.execute('open_page', { url: 'https://www.amazon.ca/out' });
  expect(r.text.startsWith('REFUSED:')).toBe(true);
  expect(state.url).toBe('about:blank');
  expect(ledger.has('https://tracker.example.com/landing')).toBe(false);
  expect(calls.navigated.at(-1)).toBe('about:blank');
});

test('clicking a purchase button is refused before anything happens', async () => {
  const { executor, calls } = setup({ elements: { 3: el({ label: 'Add to Cart' }) } });
  const r = await executor.execute('click', { n: 3 });
  expect(r.text.startsWith('REFUSED:')).toBe(true);
  expect(calls.acted).toEqual([]);
});

test('an allowed click acts, and the page it lands on is recorded', async () => {
  const { executor, calls, ledger } = setup({ elements: { 1: el({ tag: 'a', label: 'LG 27GR75Q' }) }, clickGoesTo: 'https://www.kijiji.ca/v-monitor/55' });
  await executor.execute('open_page', { url: 'https://www.kijiji.ca/b-monitor' });
  const r = await executor.execute('click', { n: 1 });
  expect(calls.acted).toEqual([[1, 'click', null]]);
  expect(ledger.has('https://www.kijiji.ca/v-monitor/55')).toBe(true);
  expect(r.text).toContain('https://www.kijiji.ca/v-monitor/55');
});

test('a click that leaves the approved sites goes back and is refused', async () => {
  const { executor, calls, ledger } = setup({ elements: { 1: el({ tag: 'a', label: 'Sponsored' }) }, clickGoesTo: 'https://ads.example.net/x' });
  await executor.execute('open_page', { url: 'https://www.kijiji.ca/b-monitor' });
  const r = await executor.execute('click', { n: 1 });
  expect(r.text.startsWith('REFUSED:')).toBe(true);
  expect(calls.wentBack).toBe(1);
  expect(ledger.has('https://ads.example.net/x')).toBe(false);
});

test('typing into a password field is refused', async () => {
  const { executor, calls } = setup({ elements: { 2: el({ tag: 'input', type: 'password' }) } });
  const r = await executor.execute('type', { n: 2, text: 'x' });
  expect(r.text.startsWith('REFUSED:')).toBe(true);
  expect(calls.acted).toEqual([]);
});

test('typing into a search box and pressing enter works', async () => {
  const { executor, calls } = setup({ elements: { 2: el({ tag: 'input', type: 'search' }) } });
  expect((await executor.execute('type', { n: 2, text: 'monitor' })).text).not.toMatch(/^(REFUSED|ERROR)/);
  expect((await executor.execute('press_enter', { n: 2 })).text).not.toMatch(/^(REFUSED|ERROR)/);
  expect(calls.acted).toEqual([[2, 'type', 'monitor'], [2, 'enter', null]]);
});

test('pressing enter in a box that is not a search box is refused', async () => {
  const { executor, calls } = setup({ elements: { 2: el({ tag: 'input', type: 'text', name: 'promo' }) } });
  expect((await executor.execute('press_enter', { n: 2 })).text.startsWith('REFUSED:')).toBe(true);
  expect(calls.acted).toEqual([]);
});

test('a stale element number is a soft error', async () => {
  const { executor } = setup();
  expect((await executor.execute('click', { n: 999 })).text).toBe('ERROR: element 999 not found, call read_page again');
});

test('a closed research window is reopened by the next tool', async () => {
  const { executor, calls, state } = setup();
  await executor.execute('open_page', { url: 'https://www.kijiji.ca/a' });
  state.windowOpen = false;
  const r = await executor.execute('open_page', { url: 'https://www.kijiji.ca/b' });
  expect(calls.created).toBe(2);
  expect(r.text).not.toMatch(/^ERROR/);
});

test('a research window that cannot be private stops the turn instead of reaching the model', async () => {
  const { executor, calls } = setup({ privateAllowed: false });
  const err = await executor.execute('open_page', { url: 'https://www.kijiji.ca/a' }).catch((e) => e);
  expect(err?.name).toBe('PrivateWindowError');
  expect(calls.navigated).toEqual([]);
});

test('a captcha page is reported as blocked', async () => {
  const { executor } = setup({ redirects: { 'https://www.amazon.ca/s?k=monitor': 'https://www.amazon.ca/errors/validateCaptcha' } });
  const r = await executor.execute('open_page', { url: 'https://www.amazon.ca/s?k=monitor' });
  expect(r.text.startsWith('BLOCKED: captcha on www.amazon.ca')).toBe(true);
});

test('wait is capped at 10 seconds', async () => {
  const { executor, calls } = setup();
  await executor.execute('wait', { seconds: 60 });
  expect(calls.slept).toContain(10000);
});

test('an approved extra domain can be opened afterwards', async () => {
  const { executor, calls } = setup();
  const r = await executor.execute('request_domain', { domain: 'https://www.memoryexpress.com/Products', reason: 'local shop' });
  expect(calls.approvals).toEqual([['memoryexpress.com', 'local shop']]);
  expect(r.text).toMatch(/approved/i);
  expect((await executor.execute('open_page', { url: 'https://www.memoryexpress.com/Products/1' })).text).not.toMatch(/^REFUSED/);
});

test('a declined extra domain stays closed', async () => {
  const { executor } = setup({ approve: async () => false });
  expect((await executor.execute('request_domain', { domain: 'shady.biz', reason: 'cheap' })).text.startsWith('REFUSED:')).toBe(true);
  expect((await executor.execute('open_page', { url: 'https://shady.biz/' })).text.startsWith('REFUSED:')).toBe(true);
});

test('a note linking a listing that was never opened is refused', async () => {
  const { executor, notes, ledger } = setup();
  ledger.add('https://www.facebook.com/marketplace/item/1740008600390049/');
  ledger.add('https://www.facebook.com/marketplace/edmonton/search?query=x3d');
  const made = await executor.execute('add_note', { note: { title: '7950X3D', link: 'https://www.facebook.com/marketplace/item/1740008600390051/' } });
  expect(made.text).toMatch(/^ERROR: .*never opened/); // not REFUSED: site agents stop at a REFUSED
  expect(made.text).toContain('search address');
  // Opened listings (any parameters), search pages and notes without a link are saved.
  await executor.execute('add_note', { note: { title: '9800X3D', link: 'https://www.facebook.com/marketplace/item/1740008600390049/?ref=search' } });
  await executor.execute('add_note', { note: { title: 'PCs in the results', url: 'https://www.facebook.com/marketplace/edmonton/search?query=x3d' } });
  await executor.execute('add_note', { note: { title: 'No link' } });
  expect(notes.map((n) => n.title)).toEqual(['9800X3D', 'PCs in the results', 'No link']);
});

test('skills, notes, preferences and screenshots', async () => {
  const { executor, notes, prefs } = setup();
  expect((await executor.execute('use_skill', { name: 'product-research' })).text).toBe('SKILL BODY\n\nFORMAT');
  expect(executor.loadedSkills.has('product-research')).toBe(true);
  expect((await executor.execute('use_skill', { name: 'nope' })).text.startsWith('ERROR:')).toBe(true);
  expect((await executor.execute('read_skill_file', { name: 'product-research', path: 'references/sites.md' })).text).toBe('FILE references/sites.md');
  await executor.execute('add_note', { note: { title: 'LG', price: 329.99 } });
  expect(notes).toEqual([{ title: 'LG', price: 329.99 }]);
  expect(JSON.parse((await executor.execute('get_notes', {})).text)).toEqual([{ title: 'LG', price: 329.99 }]);
  await executor.execute('save_preference', { skill: 'product-research', heading: 'Brands to avoid', line: 'Acer' });
  expect(prefs).toEqual([['product-research', 'Brands to avoid', 'Acer']]);
  await executor.execute('open_page', { url: 'https://www.kijiji.ca/a' });
  expect((await executor.execute('screenshot', {})).images).toEqual(['data:image/jpeg;base64,SHOT']);
});

test('unknown tools and bad arguments never throw', async () => {
  const { executor } = setup();
  expect((await executor.execute('rm_rf', {})).text.startsWith('ERROR:')).toBe(true);
  expect((await executor.execute('click', { __raw: '{"n": ' })).text.startsWith('ERROR:')).toBe(true);
  expect((await executor.execute('open_page', {})).text).toMatch(/^(ERROR|REFUSED):/);
});

test('every tool has a schema the model can call', () => {
  const { executor } = setup();
  const names = executor.schemas.map((s) => s.function.name).sort();
  expect(names).toEqual(['add_note', 'click', 'get_notes', 'go_back', 'open_page', 'press_enter', 'read_page', 'read_skill_file', 'request_domain', 'save_preference', 'screenshot', 'scroll', 'type', 'use_skill', 'wait']);
  for (const s of executor.schemas) expect(s.function.parameters.type).toBe('object');
});

test('a page that fills in late is read again until its content arrives', async () => {
  const full = 'Samsung 990 $129.99 ' + 'x'.repeat(3000);
  const { executor, calls } = setup({ pageTexts: ['Loading', 'Loading', full] });
  const r = await executor.execute('open_page', { url: 'https://www.bestbuy.ca/en-ca/search?search=ssd' });
  expect(r.text).toContain('Samsung 990 $129.99');
  expect(calls.slept.filter((ms) => ms === 1500).length).toBe(2);
});

test('a page that really is short is returned after a bounded wait', async () => {
  const { executor, calls } = setup({ pageTexts: ['Only one result $25'] });
  const r = await executor.execute('open_page', { url: 'https://www.kijiji.ca/b-saskatoon/ssd/k0l1700197' });
  expect(r.text).toContain('Only one result $25');
  expect(calls.slept.filter((ms) => ms === 1500).length).toBe(5);
});

// Lines long enough that a page isn't mistaken for one still loading (under 1,500 characters).
const line = (word) => `${word} ${'listing details '.repeat(100)}`;
const pageOf = (words, elements) => ({ text: words.map(line).join('\n'), elements });
const link = (n, label) => ({ n, label, kind: 'link' });

test('the executor reads pages with its page limits', async () => {
  const limits = { maxTokens: 2000, maxElements: 60, maxLabel: 60 };
  const { executor, calls } = setup({ pageLimits: limits });
  await executor.execute('open_page', { url: 'https://www.kijiji.ca/a' });
  expect(calls.extractArgs[0]).toEqual(limits);
});

test('scrolling the same page sends only new lines and elements', async () => {
  const { executor } = setup({ pageTexts: [pageOf(['ALPHA', 'BRAVO'], [link(1, 'First')]), pageOf(['ALPHA', 'BRAVO', 'CHARLIE'], [link(1, 'First'), link(2, 'Second')])] });
  await executor.execute('open_page', { url: 'https://www.kijiji.ca/a' });
  const r = await executor.execute('scroll', { direction: 'down' });
  expect(r.text.startsWith('New on this page (https://www.kijiji.ca/a; earlier content and element numbers still apply):')).toBe(true);
  expect(r.text).toContain('CHARLIE');
  expect(r.text).toContain('[2] link "Second"');
  expect(r.text).not.toContain('ALPHA');
  expect(r.text).not.toContain('[1]');
});

test('re-reading an unchanged page says nothing is new', async () => {
  const { executor } = setup({ pageTexts: [pageOf(['ALPHA', 'BRAVO'], [link(1, 'First')])] });
  await executor.execute('open_page', { url: 'https://www.kijiji.ca/a' });
  const r = await executor.execute('read_page', {});
  expect(r.text).toBe('Nothing new on this page (https://www.kijiji.ca/a) since the last read.');
});

test('a click that stays on the same address replies with what it revealed', async () => {
  const { executor } = setup({
    elements: { 1: el({ label: 'Show specs' }) },
    pageTexts: [pageOf(['ALPHA', 'BRAVO'], [link(1, 'Show specs')]), pageOf(['ALPHA', 'BRAVO', 'Specs: 75x75 VESA'], [link(1, 'Show specs')])],
  });
  await executor.execute('open_page', { url: 'https://www.kijiji.ca/v-monitor/55' });
  const r = await executor.execute('click', { n: 1 });
  expect(r.text.startsWith('New on this page (')).toBe(true);
  expect(r.text).toContain('Specs: 75x75 VESA');
  expect(r.text).not.toContain('ALPHA');
});

test('going back sends the whole page again', async () => {
  const results = 'https://www.kijiji.ca/b-monitor';
  const { executor } = setup({
    elements: { 1: el({ tag: 'a', label: 'Listing one' }) },
    clickGoesTo: 'https://www.kijiji.ca/v-monitor/55',
    backTo: results,
    pageTexts: [pageOf(['RESULTS ONE', 'RESULTS TWO'], [link(1, 'Listing one')]), pageOf(['LISTING PAGE'], [link(1, 'Back')]), pageOf(['RESULTS ONE', 'RESULTS TWO'], [link(1, 'Listing one')])],
  });
  await executor.execute('open_page', { url: results });
  await executor.execute('click', { n: 1 });
  const r = await executor.execute('go_back', {});
  expect(r.text.startsWith(`URL: ${results}`)).toBe(true);
  expect(r.text).toContain('RESULTS ONE');
  expect(r.text).toContain('RESULTS TWO');
});

test('a page that stops answering gives an error and a fresh window instead of hanging the agent', async () => {
  const { executor, calls, state } = setup({ hangReads: 1 });
  const r = await executor.execute('open_page', { url: 'https://www.bestbuy.ca/en-ca/search?search=x3d' });
  expect(r.text).toMatch(/^ERROR: the page stopped responding/);
  expect(state.windowOpen).toBe(false); // the hung window is closed
  const again = await executor.execute('open_page', { url: 'https://www.bestbuy.ca/en-ca/search?search=x3d' });
  expect(again.text).toContain('Monitor $180');
  expect(calls.created).toBe(2);
});
