// The tools the model can call. Every browser action passes the guard rules first, and
// refusals and failures come back as text the model can read. The one exception is a fatal
// error (no private research window), which stops the turn.

import { isAllowedUrl, clickVerdict, typeVerdict, detectWall } from '../guard/rules.js';
import { extractPageInPage, describeElementInPage, actOnElementInPage } from '../browser/page-scripts.js';
import { isSearchPage } from '../report/schema.js';

const MAX_WAIT_SECONDS = 10;
const SETTLE_AFTER_ACTION_MS = 1500;
// Stores such as Best Buy fill in their results several seconds after the page loads.
const READY_MIN_CHARS = 1500;
const READY_RETRIES = 5;
const READY_WAIT_MS = 1500;

const fn = (name, description, properties = {}, required = Object.keys(properties)) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});
const str = (description) => ({ type: 'string', description });
const num = (description) => ({ type: 'number', description });

export const TOOL_SCHEMAS = [
  fn('use_skill', 'Load a skill\'s full instructions. Call this before following a skill.', { name: str('Skill name') }),
  fn('read_skill_file', 'Read a supporting file of a skill, such as references/sites.md or preferences.md.', { name: str('Skill name'), path: str('File path inside the skill') }),
  fn('open_page', 'Open an address in the research window and return the page text and its numbered elements. Only approved shopping, review and job-board sites work.', { url: str('Full https address') }),
  fn('read_page', 'Read the research window\'s current page again: its text and numbered elements.'),
  fn('click', 'Click a numbered element from the last page read. Buying, cart, bidding and messaging buttons are refused.', { n: num('Element number') }),
  fn('type', 'Type text into a numbered search box. Other fields are refused.', { n: num('Element number'), text: str('Text to type') }),
  fn('press_enter', 'Press Enter in a numbered search box to run the search.', { n: num('Element number') }),
  fn('scroll', 'Scroll the research page.', { direction: { type: 'string', enum: ['down', 'up'] } }),
  fn('go_back', 'Go back to the previous page in the research window.'),
  fn('screenshot', 'Take a picture of the research window, for when looks matter (product photos, judging a listing).'),
  fn('wait', 'Wait a few seconds for a page to finish loading.', { seconds: num('Seconds, at most 10') }),
  fn('request_domain', 'Ask the user to approve a site that is not on the approved list, such as a local shop.', { domain: str('Site domain, like example.ca'), reason: str('Why it is worth checking') }),
  fn('save_preference', 'Save a lasting preference the user stated, under a heading of the skill\'s preferences.', { skill: str('Skill name'), heading: str('Heading, like "Brands to avoid"'), line: str('The preference') }),
  fn('add_note', 'Save what you learned about one listing (title, model, price, link, condition, seller, location, mismatches). Notes survive when old pages are dropped from memory.', { note: { type: 'object', description: 'Fields about the listing' } }),
  fn('get_notes', 'Return every note saved so far in this search.'),
];

const hostOf = (url) => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

function formatPage(page) {
  const elements = page.elements.map((e) => `[${e.n}] ${e.kind} "${e.label}"`).join('\n');
  return `URL: ${page.url}\nTitle: ${page.title}\n\n${page.text}\n\nElements:\n${elements || '(none)'}${page.truncated ? '\n\n(Page shortened. Scroll and read_page for more.)' : ''}`;
}

// A re-read of the page read last sends only what changed: element numbers stay the same
// across reads of one page (see extractPageInPage), so the earlier copy still applies.
function formatChanges(url, lines, elements) {
  if (!lines.length && !elements.length) return `Nothing new on this page (${url}) since the last read.`;
  const listed = elements.map((e) => `[${e.n}] ${e.kind} "${e.label}"`).join('\n');
  return `New on this page (${url}; earlier content and element numbers still apply):\n${lines.join('\n')}${listed ? `\n\nNew elements:\n${listed}` : ''}`;
}

export function createToolExecutor({ chromeApi, researchWindow, pacer, ledger, skills, skillSuffix = () => '', extraDomains = () => [], approveDomain, notes = [], pageLimits = {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), scriptTimeoutMs = 20000 }) {
  const approvedNow = new Set();
  const loadedSkills = new Set();
  const allowed = (url) => isAllowedUrl(url, [...extraDomains(), ...approvedNow]);
  let lastRead = null; // { url, lines, ns } of the page read last, for change-only replies

  // A page whose renderer stops answering never settles executeScript. On 2026-11-29 a Best Buy
  // page held its site agent for 5 minutes, and the staged run waits for every agent, so the report
  // would never have come. Give up, close the hung window (the next tool opens a fresh one), go on.
  async function inTab(func, args = []) {
    const { tabId } = await researchWindow.ensure();
    const HUNG = Symbol('hung');
    let timer;
    const hung = new Promise((resolve) => { timer = setTimeout(() => resolve(HUNG), scriptTimeoutMs); });
    try {
      const outcome = await Promise.race([chromeApi.scripting.executeScript({ target: { tabId }, func, args }), hung]);
      if (outcome === HUNG) {
        await researchWindow.close();
        lastRead = null;
        throw new Error('the page stopped responding, so its window was closed. Open the search address again, or move on.');
      }
      return outcome?.[0]?.result;
    } finally {
      clearTimeout(timer);
    }
  }

  // Reads the current page, records the visit, and reports walls instead of page text.
  // A re-read of the same page (scroll, read_page, a click that stays put) sends only what
  // changed; open_page and go_back (full) always send the whole page.
  async function readCurrent({ full = false } = {}) {
    let page = await inTab(extractPageInPage, [pageLimits]);
    // A thin page is probably still loading: read again until it fills in or stops changing.
    const sizes = [page?.text.length];
    for (let i = 0; i < READY_RETRIES && page && page.text.length < READY_MIN_CHARS && !detectWall(page); i++) {
      const settled = sizes.length >= 3 && page.text.length >= 300 && sizes.slice(-3).every((n) => n === page.text.length);
      if (settled) break;
      await sleep(READY_WAIT_MS);
      page = (await inTab(extractPageInPage, [pageLimits])) || page;
      sizes.push(page.text.length);
    }
    if (!page) return 'ERROR: this page cannot be read';
    const wall = detectWall(page);
    if (wall) return `BLOCKED: ${wall} on ${hostOf(page.url)}. Stop using this site for this search, tell the user, and carry on with the others.`;
    ledger.add(page.url);
    const lines = page.text.split('\n');
    if (!full && lastRead?.url === page.url) {
      const newLines = lines.filter((l) => l.trim() && !lastRead.lines.has(l));
      const newElements = page.elements.filter((e) => !lastRead.ns.has(e.n));
      newLines.forEach((l) => lastRead.lines.add(l));
      newElements.forEach((e) => lastRead.ns.add(e.n));
      return formatChanges(page.url, newLines, newElements);
    }
    lastRead = { url: page.url, lines: new Set(lines), ns: new Set(page.elements.map((e) => e.n)) };
    return formatPage(page);
  }

  // After a click or search, make sure the tab is still on an approved site.
  async function afterAction({ full = false } = {}) {
    await sleep(SETTLE_AFTER_ACTION_MS);
    const url = await researchWindow.settle();
    if (url && url !== 'about:blank' && !allowed(url)) {
      const { tabId } = await researchWindow.ensure();
      await chromeApi.tabs.goBack(tabId).catch(() => researchWindow.navigate('about:blank'));
      return `REFUSED: that led to ${hostOf(url)}, which is not an approved site. Went back.`;
    }
    return readCurrent({ full });
  }

  async function describe(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error('n must be an element number from the last page read');
    const d = await inTab(describeElementInPage, [n]);
    if (!d) throw new Error(`element ${n} not found, call read_page again`);
    return d;
  }

  async function act(n, action, text) {
    // null, not undefined: the browser refuses to pass undefined into a page.
    const result = await inTab(actOnElementInPage, [n, action, text ?? null]);
    if (!result?.ok) throw new Error(result?.error ? `${result.error}, call read_page again` : 'the action did not work');
  }

  const tools = {
    async use_skill({ name }) {
      const skill = await skills.getSkill(name);
      loadedSkills.add(name);
      return skill.body + skillSuffix(name);
    },

    read_skill_file: ({ name, path }) => skills.readSkillFile(name, path),

    async open_page({ url }) {
      if (typeof url !== 'string' || !allowed(url)) return `REFUSED: ${hostOf(url) || 'that address'} is not an approved site. Use request_domain to ask the user first.`;
      await pacer.wait(hostOf(url));
      const finalUrl = await researchWindow.navigate(url);
      if (!allowed(finalUrl)) {
        await researchWindow.navigate('about:blank');
        return `REFUSED: that address redirected to ${hostOf(finalUrl)}, which is not an approved site.`;
      }
      const text = await readCurrent({ full: true });
      // The requested address counts as visited too: it is the one the model will cite.
      if (!text.startsWith('BLOCKED:') && !text.startsWith('ERROR:')) ledger.add(url);
      return text;
    },

    read_page: () => readCurrent(),

    async click({ n }) {
      const verdict = clickVerdict(await describe(n));
      if (!verdict.allowed) return `REFUSED: ${verdict.reason}. This assistant only researches; it never buys, bids or contacts sellers.`;
      await act(n, 'click');
      return afterAction();
    },

    async type({ n, text }) {
      const verdict = typeVerdict(await describe(n));
      if (!verdict.allowed) return `REFUSED: ${verdict.reason}.`;
      await act(n, 'type', String(text ?? ''));
      return `Typed into element ${n}. Use press_enter to search.`;
    },

    async press_enter({ n }) {
      const verdict = typeVerdict(await describe(n));
      if (!verdict.allowed) return `REFUSED: ${verdict.reason}.`;
      await act(n, 'enter');
      return afterAction();
    },

    async scroll({ direction }) {
      const down = direction !== 'up';
      await inTab((d) => window.scrollBy(0, (d ? 1 : -1) * Math.round(window.innerHeight * 0.8)), [down]);
      await sleep(500);
      return readCurrent();
    },

    async go_back() {
      const { tabId } = await researchWindow.ensure();
      await chromeApi.tabs.goBack(tabId);
      return afterAction({ full: true });
    },

    async screenshot() {
      const { windowId } = await researchWindow.ensure();
      try {
        const dataUrl = await chromeApi.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 80 });
        return { text: 'Screenshot of the research window attached.', images: [dataUrl] };
      } catch {
        return 'ERROR: screenshots are not allowed yet. The user can allow them in the panel settings. Carry on using read_page.';
      }
    },

    async wait({ seconds }) {
      const s = Math.max(0, Math.min(Number(seconds) || 0, MAX_WAIT_SECONDS));
      await sleep(s * 1000);
      return `Waited ${s} seconds.`;
    },

    async request_domain({ domain, reason }) {
      const host = (hostOf(/^https?:/i.test(domain) ? domain : `https://${domain}`) || '').replace(/^www\./, '').toLowerCase();
      if (!host) return 'ERROR: that is not a site domain';
      if (!(await approveDomain(host, String(reason ?? '')))) return `REFUSED: the user did not approve ${host}.`;
      approvedNow.add(host);
      return `The user approved ${host}. You can open its pages now.`;
    },

    async save_preference({ skill, heading, line }) {
      await skills.savePreference(skill, heading, line);
      return `Saved under "${heading}": ${line}`;
    },

    add_note({ note }) {
      // A note's link must be a page that was opened. On 2026-12-05 the Edmonton Marketplace agent
      // noted four listings at made-up addresses (item/1740008600390049 to ...052). ERROR, not
      // REFUSED: a site agent stops at a REFUSED, and this only needs the right link.
      const link = [note?.link, note?.url].find((v) => typeof v === 'string' && /^https?:/i.test(v));
      if (link && !isSearchPage(link) && !ledger.has(link)) {
        return `ERROR: ${link} was never opened, so this note wasn't saved. Open the listing and use the "URL:" line of its page, or, for a listing seen only in the results, use the search address as the link.`;
      }
      notes.push(note);
      return `Note saved (${notes.length} so far).`;
    },

    get_notes: () => JSON.stringify(notes),
  };

  async function execute(name, args) {
    try {
      if (!Object.hasOwn(tools, name)) return { text: `ERROR: there is no tool called ${name}` };
      if (args && Object.hasOwn(args, '__raw')) return { text: 'ERROR: the tool arguments were not valid JSON, try again' };
      const result = await tools[name](args ?? {});
      return typeof result === 'string' ? { text: result } : result;
    } catch (e) {
      if (e?.fatal) throw e; // such as no private window: the turn stops and the user sees why
      return { text: `ERROR: ${e?.message || e}` };
    }
  }

  return { schemas: TOOL_SCHEMAS, execute, loadedSkills };
}
