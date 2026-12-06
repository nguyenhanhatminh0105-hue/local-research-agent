import { runStagedResearch, parseSites, searchUrl, userSkips, siteThinkingFor } from '../../extension/src/agent/staged.js';

const SITES_MD = `# Sites to check

On second-hand sites (Kijiji, Marketplace, Poshmark) use only 2 or 3 words.

| Site | Search address |
|---|---|
| Best Buy | \`https://www.bestbuy.ca/en-ca/search?search=QUERY\` |
| Kijiji (Saskatoon) | \`https://www.kijiji.ca/b-saskatoon/QUERY/k0l1700197\` |
| Newegg | \`https://www.newegg.ca/p/pl?d=QUERY\` |
| CamelCamelCamel | \`https://ca.camelcamelcamel.com/search?sq=QUERY\` |
| Reddit (reviews) | \`https://www.reddit.com/search/?q=QUERY+review\` |

## Saskatoon stores (new items)

**Best Buy (bestbuy.ca)**
- Saskatoon **store pickup only**.

**Newegg (newegg.ca)**: computer parts, shipped.

## Second-hand (Saskatoon area)

**Kijiji (kijiji.ca)**: Saskatoon area only.

## Scam checklist (Marketplace, Kijiji, Poshmark, eBay)

Flag a listing as **failed** if two or more apply.
`;

const done = (finishReason = 'stop') => ({ type: 'done', finishReason, usage: null });
const say = (text) => [{ type: 'content', text }, done()];
const call = (id, name, args) => [{ type: 'tool_calls', calls: [{ id, name, args }] }, done('tool_calls')];
const PLAN = { item: '4K mini-LED monitor', mustHaves: ['3840x2160', 'mini-LED'], budget: '$700 total', condition: 'new or used', query: '4k mini led monitor', shortQuery: 'mini led monitor', skip: [] };

// A fake model that answers by step: the plan, one agent per site, the check, the report.
function fakeModel({ plan = PLAN, site = defaultSite, report = () => say('{"verdict":{"decision":"wait"}}') } = {}) {
  const calls = [];
  let active = 0;
  let maxSitesAtOnce = 0;
  const chat = async function* (request) {
    const system = request.messages[0].content;
    const step = system.includes('# Research step: plan') ? 'plan' : system.includes('# Research step: report') ? 'report' : system.includes('# Research step: check') ? 'check' : 'site';
    const name = step === 'site' ? /Site: (.+)/.exec(system)[1].trim() : step;
    calls.push({ step, name, request: structuredClone(request) });
    if (step === 'site') maxSitesAtOnce = Math.max(maxSitesAtOnce, ++active);
    try {
      await new Promise((r) => setTimeout(r, 5));
      const events = step === 'plan' ? say(JSON.stringify(plan)) : step === 'report' ? report(request) : step === 'check' ? say('checked') : site(name, request);
      for (const ev of events) yield ev;
    } finally {
      if (step === 'site') active--;
    }
  };
  return { chat, calls, maxSitesAtOnce: () => maxSitesAtOnce };
}

// Each site agent: open the search, save a note, then report its one line.
function defaultSite(name, request) {
  const toolResults = request.messages.filter((m) => m.role === 'tool').length;
  if (toolResults === 0) return call('c1', 'open_page', { url: request.messages[1].content.match(/https:\S+/)[0] });
  if (toolResults === 1) return call('c2', 'add_note', { note: { title: `${name} monitor`, price: 500, link: `https://example/${name}` } });
  return say(JSON.stringify({ site: name, url: 'https://search', result: 'found', count: 1, note: 'one fits' }));
}

function fakeExecutors() {
  const made = [];
  const makeExecutor = ({ site, notes }) => {
    const ex = {
      site,
      closed: false,
      schemas: ['open_page', 'add_note'].map((name) => ({ type: 'function', function: { name, parameters: { type: 'object' } } })),
      execute: async (name, args) => {
        if (name === 'add_note') notes.push(args.note);
        return { text: name === 'open_page' ? `URL: ${args.url}\nPAGE TEXT FOR ${site}` : 'ok' };
      },
      close: async () => { ex.closed = true; },
    };
    made.push(ex);
    return ex;
  };
  return { made, makeExecutor };
}

const run = (model, executors, extra = {}) =>
  runStagedResearch({ request: '@product-research 4K mini-LED monitor', today: '2026-11-22', skillBody: 'SKILL', sitesMd: SITES_MD, preferences: '- Saskatoon', reportFormat: 'REPORT FORMAT', chat: model.chat, makeExecutor: executors.makeExecutor, ...extra });

test('reads the shopping sites and the check sites from sites.md', () => {
  const sites = parseSites(SITES_MD);
  expect(sites.map((s) => [s.site, s.kind])).toEqual([['Best Buy', 'store'], ['Kijiji (Saskatoon)', 'second-hand'], ['Newegg', 'store'], ['CamelCamelCamel', 'check'], ['Reddit (reviews)', 'check']]);
  expect(sites[0].rules).toMatch(/store pickup only/);
  expect(sites[1].rules).toMatch(/Saskatoon area only/);
  expect(sites[1].rules).toMatch(/Scam checklist/);
  expect(sites.map((s) => s.shortQuery)).toEqual([false, true, false, false, false]);
});

test('builds search addresses the way sites.md says (Kijiji joins words with -)', () => {
  expect(searchUrl('https://www.newegg.ca/p/pl?d=QUERY', '4k mini led')).toBe('https://www.newegg.ca/p/pl?d=4k+mini+led');
  expect(searchUrl('https://www.kijiji.ca/b-saskatoon/QUERY/k0l1700197', 'mini led monitor')).toBe('https://www.kijiji.ca/b-saskatoon/mini-led-monitor/k0l1700197');
});

test('plans, runs one short agent per shopping site, and writes the report from the notes alone', async () => {
  const model = fakeModel();
  const executors = fakeExecutors();
  const out = await run(model, executors);

  expect(out.final).toBe('{"verdict":{"decision":"wait"}}');
  expect(out.places.map((p) => p.site).sort()).toEqual(['Best Buy', 'Kijiji (Saskatoon)', 'Newegg']);
  expect(out.places.every((p) => p.result === 'found')).toBe(true);
  expect(out.notes.map((n) => n.site).sort()).toEqual(['Best Buy', 'Kijiji (Saskatoon)', 'Newegg']);

  // Each site agent starts fresh: its own site, the must-haves, and no other site's pages.
  for (const c of model.calls.filter((x) => x.step === 'site')) {
    const all = JSON.stringify(c.request.messages);
    expect(all).toContain('3840x2160');
    for (const other of ['Best Buy', 'Kijiji (Saskatoon)', 'Newegg'].filter((s) => s !== c.name)) expect(all).not.toContain(`PAGE TEXT FOR ${other}`);
  }
  // Kijiji gets the short query, joined with dashes.
  expect(JSON.stringify(model.calls.find((c) => c.name === 'Kijiji (Saskatoon)').request.messages[1])).toContain('b-saskatoon/mini-led-monitor/');
  // The report sees the plan, the places and the notes, but no page text.
  const report = JSON.stringify(model.calls.find((c) => c.step === 'report').request.messages);
  expect(report).toContain('REPORT FORMAT');
  expect(report).toContain('Newegg monitor');
  expect(report).not.toContain('PAGE TEXT FOR');
  // Every research window is closed.
  expect(executors.made.every((e) => e.closed)).toBe(true);
});

test('runs at most `concurrency` site agents at a time', async () => {
  const model = fakeModel();
  await run(model, fakeExecutors(), { concurrency: 2 });
  expect(model.maxSitesAtOnce()).toBe(2);
  const one = fakeModel();
  await run(one, fakeExecutors(), { concurrency: 1 });
  expect(one.maxSitesAtOnce()).toBe(1);
});

test('a site agent that fails or never reports is a place with a reason, and the rest carry on', async () => {
  const model = fakeModel({
    site: (name, request) => {
      if (name === 'Best Buy') throw new Error('LM Studio returned HTTP 500');
      if (name === 'Newegg') return say('I looked around but forgot the JSON');
      return defaultSite(name, request);
    },
  });
  const out = await run(model, fakeExecutors());
  const by = Object.fromEntries(out.places.map((p) => [p.site, p]));
  expect(by['Best Buy']).toMatchObject({ result: 'skipped', note: expect.stringMatching(/HTTP 500/) });
  expect(by.Newegg).toMatchObject({ result: 'skipped', note: expect.stringMatching(/did not finish/i) });
  expect(by['Kijiji (Saskatoon)'].result).toBe('found');
  expect(out.final).toContain('verdict');
});

test('a fatal error (no private window) stops the whole search: no more sites, no report', async () => {
  const model = fakeModel();
  const executors = fakeExecutors();
  const makeExecutor = (opts) => {
    const ex = executors.makeExecutor(opts);
    if (opts.site !== 'Best Buy') return ex;
    return { ...ex, execute: async () => { throw Object.assign(new Error('Allow in private mode'), { name: 'PrivateWindowError', fatal: true }); } };
  };
  const err = await run(model, { makeExecutor }, { concurrency: 2 }).catch((e) => e);
  expect(err?.name).toBe('PrivateWindowError');

  // Kijiji was already running beside Best Buy; once it finishes, nothing new starts.
  await new Promise((r) => setTimeout(r, 60));
  const started = model.calls.filter((c) => c.step === 'site').map((c) => c.name);
  expect(started).not.toContain('Newegg');
  expect(model.calls.some((c) => c.step === 'check' || c.step === 'report')).toBe(false);
});

test('a site agent that runs out of steps is asked once, without tools, for its line from what it saw', async () => {
  // 2026-11-22: Facebook Marketplace and eBay stopped at the step limit and reported nothing.
  const model = fakeModel({
    site: (name, request) => {
      const last = request.messages.at(-1);
      if (name === 'Newegg' && request.tools?.length) return call(`c${request.messages.length}`, 'scroll', { direction: 'down' });
      if (name === 'Newegg') return say(JSON.stringify({ site: 'Newegg', url: 'https://www.newegg.ca/p/pl?d=x', result: 'nothing_suitable', count: 0, note: `wrapped up: ${/out of steps/i.test(last.content)}` }));
      return defaultSite(name, request);
    },
  });
  const out = await run(model, fakeExecutors(), { stepLimit: 3 });
  expect(out.places.find((p) => p.site === 'Newegg')).toMatchObject({ result: 'nothing_suitable', note: 'wrapped up: true' });
});

test('a trade search uses the trade instructions and the plan’s trade words', async () => {
  const model = fakeModel({ plan: { ...PLAN, mode: 'trade', item: 'trade my RX 7900 XTX', query: 'wtb 7900 xtx', shortQuery: '7900 xtx' } });
  await run(model, fakeExecutors());
  const kijiji = model.calls.find((c) => c.name === 'Kijiji (Saskatoon)');
  expect(kijiji.request.messages[0].content).toMatch(/trade search/i);
  expect(kijiji.request.messages[1].content).toContain('b-saskatoon/7900-xtx/');
  // No price-history check for a trade: the notes are about people, not products to buy.
  expect(model.calls.some((c) => c.step === 'check')).toBe(false);
});

test('sites the plan skips are listed with the reason and get no agent', async () => {
  const model = fakeModel({ plan: { ...PLAN, skip: [{ site: 'Kijiji (Saskatoon)', reason: 'new only' }] } });
  const out = await run(model, fakeExecutors());
  expect(out.places.find((p) => p.site === 'Kijiji (Saskatoon)')).toMatchObject({ result: 'skipped', note: 'new only' });
  expect(model.calls.some((c) => c.name === 'Kijiji (Saskatoon)')).toBe(false);
});

test('when the plan needs to ask the user something, no research runs', async () => {
  const model = fakeModel({ plan: { ask: 'What is your budget?' } });
  const out = await run(model, fakeExecutors());
  expect(out.asked).toBe(true);
  expect(out.final).toBe('What is your budget?');
  expect(model.calls.map((c) => c.step)).toEqual(['plan']);
});

test('the price-history and review check runs on the notes, then the report', async () => {
  const model = fakeModel();
  await run(model, fakeExecutors());
  const steps = model.calls.map((c) => c.step);
  expect(steps.indexOf('check')).toBeGreaterThan(steps.lastIndexOf('site'));
  expect(steps.at(-1)).toBe('report');
  const check = JSON.stringify(model.calls.find((c) => c.step === 'check').request.messages);
  expect(check).toContain('camelcamelcamel');
  expect(check).toContain('Best Buy monitor');
});

test('site and check agents keep only their newest page', async () => {
  const model = fakeModel({
    site: (name, request) => {
      const results = request.messages.filter((m) => m.role === 'tool').length;
      if (results === 0) return call('c1', 'open_page', { url: `https://first/${name}` });
      if (results === 1) return call('c2', 'open_page', { url: `https://second/${name}` });
      return say(JSON.stringify({ site: name, url: 'https://search', result: 'nothing_suitable', count: 0, note: 'none' }));
    },
  });
  await run(model, fakeExecutors());
  const third = model.calls.find((c) => c.step === 'site' && c.request.messages.filter((m) => m.role === 'tool').length === 2);
  const pages = third.request.messages.filter((m) => m.role === 'tool').map((m) => m.content);
  expect(pages[0].startsWith('[earlier page: https://first/')).toBe(true);
  expect(pages[1].startsWith('URL: https://second/')).toBe(true);
});

test('the check step gets the store search addresses for looking up vague listings', async () => {
  const model = fakeModel();
  await run(model, fakeExecutors());
  const check = model.calls.find((c) => c.step === 'check').request.messages[0].content;
  expect(check).toContain('https://www.bestbuy.ca/en-ca/search?search=QUERY');
  expect(check).toContain('https://www.newegg.ca/p/pl?d=QUERY');
  expect(check).toContain('needs_lookup');
});

test('a place links to a search page on its site, never to a listing the agent opened last', async () => {
  const lines = {
    'Best Buy': 'https://www.bestbuy.ca/en-ca/product/amd-ryzen-7-9800x3d/18658263', // a listing: replaced
    'Kijiji (Saskatoon)': 'https://www.kijiji.ca/b-saskatoon/amd-ryzen/k0l1700197', // its own retried search: kept
    Newegg: '', // none given: the planned search address
  };
  const site = (name, request) => {
    if (!request.messages.some((m) => m.role === 'tool')) return call('c1', 'open_page', { url: request.messages[1].content.match(/https:\S+/)[0] });
    return say(JSON.stringify({ site: name, url: lines[name], result: 'nothing_suitable', count: 0, note: 'none' }));
  };
  const out = await run(fakeModel({ site }), fakeExecutors());
  const url = (name) => out.places.find((p) => p.site === name).url;
  expect(url('Best Buy')).toBe('https://www.bestbuy.ca/en-ca/search?search=4k+mini+led+monitor');
  expect(url('Kijiji (Saskatoon)')).toBe('https://www.kijiji.ca/b-saskatoon/amd-ryzen/k0l1700197');
  expect(url('Newegg')).toBe('https://www.newegg.ca/p/pl?d=4k+mini+led+monitor');
});

test('a site agent that closes with prose instead of its line is asked once, without tools, for the line', async () => {
  // 2026-11-29: Marketplace (Saskatoon) searched properly, then closed with "Based on my thorough
  // search..." and was listed as a site that never finished.
  const model = fakeModel({
    site: (name, request) => {
      if (name !== 'Newegg') return defaultSite(name, request);
      const tools = request.messages.filter((m) => m.role === 'tool').length;
      if (request.tools?.length && tools === 0) return call('c1', 'open_page', { url: 'https://www.newegg.ca/p/pl?d=x' });
      if (request.tools?.length) return say('Based on my thorough search, no standalone CPUs are for sale.');
      return say(JSON.stringify({ site: 'Newegg', url: 'https://www.newegg.ca/p/pl?d=x', result: 'nothing_suitable', count: 0, note: `asked: ${/only the JSON line/i.test(request.messages.at(-1).content)}` }));
    },
  });
  const out = await run(model, fakeExecutors());
  expect(out.places.find((p) => p.site === 'Newegg')).toMatchObject({ result: 'nothing_suitable', note: 'asked: true' });
});

test('the report step writes with thinking off and is told the distance rule; site agents keep thinking', async () => {
  const model = fakeModel();
  await run(model, fakeExecutors());
  const report = model.calls.find((c) => c.step === 'report');
  expect(report.request.thinking).toBe(false);
  // The user asks far-away sellers about delivery (2026-12-05), so distance rejects nothing.
  expect(report.request.messages[0].content).toMatch(/never rejected for its distance/);
  expect(report.request.messages[0].content).toMatch(/ask the seller about delivery/);
  for (const c of model.calls) expect(c.request.messages[0].content, c.step).not.toMatch(/too far|unless the post offers shipping/);
  expect(report.request.messages[0].content).toMatch(/Every listing in the notes appears once/);
  expect(model.calls.filter((c) => c.step === 'site').every((c) => c.request.thinking === true)).toBe(true);
});

test('sites the user says to skip are skipped even when the plan leaves them out', async () => {
  const model = fakeModel({ plan: { ...PLAN, skip: [] } });
  const executors = fakeExecutors();
  const out = await run(model, executors, { request: '@product-research HAVN HS 420 VGPU case. Skip Newegg and Kijiji. No rush.' });
  expect(out.places.filter((p) => p.result === 'skipped').map((p) => [p.site, p.note])).toEqual([['Kijiji (Saskatoon)', 'the user said to skip it'], ['Newegg', 'the user said to skip it']]);
  expect(executors.made.map((e) => e.site).filter((s) => s !== 'Price history and reviews')).toEqual(['Best Buy']);
});

test('only site names inside a "skip" phrase count', () => {
  const sites = parseSites(SITES_MD).filter((s) => s.kind !== 'check');
  expect(userSkips('Skip Newegg. Best Buy pickup is fine; Kijiji too.', sites).map((s) => s.site)).toEqual(['Newegg']);
  expect(userSkips('monitor under $350 from Newegg or Best Buy', sites)).toEqual([]);
});

test('a site agent gets two different searches; re-opening one to get back to the results is free', async () => {
  // 2026-11-29: on sites without the HAVN case, agents tried 4 or 5 search variations and ran to
  // the step limit; the skill says to try once more with other words, then stop.
  const replies = {};
  const site = (name, request) => {
    if (name !== 'Newegg') return defaultSite(name, request);
    const n = request.messages.filter((m) => m.role === 'tool').length;
    const urls = ['https://www.newegg.ca/p/pl?d=havn+hs+420', 'https://www.newegg.ca/p/pl?d=havn', 'https://www.newegg.ca/p/pl?d=havn+hs+420', 'https://www.newegg.ca/p/pl?d=pc+case'];
    if (n > 0) replies[n] = request.messages.at(-1).content;
    if (n < urls.length) return call(`c${n}`, 'open_page', { url: urls[n] });
    return say(JSON.stringify({ site: 'Newegg', url: urls[0], result: 'nothing_suitable', count: 0, note: 'none' }));
  };
  await run(fakeModel({ site }), fakeExecutors());
  expect(replies[1]).toMatch(/^URL: .*d=havn\+hs\+420/); // first search
  expect(replies[2]).toMatch(/^URL: .*d=havn$/m); // the one retry
  expect(replies[3]).toMatch(/^URL: .*d=havn\+hs\+420/); // back to the first results: allowed
  expect(replies[4]).toMatch(/^REFUSED: 2 different searches are the limit/); // a third different search
});

test('a site agent refused twice for new searches is stopped and asked for its line', async () => {
  // 2026-12-04: the Edmonton Marketplace agent was refused 9 times in a row and kept inventing searches.
  let lastPrompt = null;
  const site = (name, request) => {
    if (name !== 'Newegg') return defaultSite(name, request);
    if (!request.tools?.length) {
      lastPrompt = request.messages.at(-1).content;
      return say(JSON.stringify({ site: 'Newegg', url: 'https://www.newegg.ca/p/pl?d=a', result: 'nothing_suitable', count: 0, note: 'stopped' }));
    }
    const n = request.messages.filter((m) => m.role === 'tool').length;
    return call(`c${n}`, 'open_page', { url: `https://www.newegg.ca/p/pl?d=try${n}` }); // a new search every step
  };
  const model = fakeModel({ site });
  const out = await run(model, fakeExecutors());
  const neweggSteps = model.calls.filter((c) => c.name === 'Newegg');
  expect(neweggSteps.length).toBe(5); // 2 searches, 2 refusals, then one closing turn without tools
  expect(lastPrompt).toMatch(/used the searches allowed on this site/);
  expect(out.places.find((p) => p.site === 'Newegg')).toMatchObject({ result: 'nothing_suitable', note: 'stopped' });
});

test('the planner is told to keep quantities and what the budget covers', async () => {
  const model = fakeModel();
  await run(model, fakeExecutors());
  expect(model.calls.find((c) => c.step === 'plan').request.messages[0].content).toMatch(/11 fans in total \(listings can be combined\)/);
});

// 2026-12-05 (MoE plan): the ten model codes became family names, and "I don't need another
// controller" became the must-have "No controller needed".
test('the planner keeps listed model numbers and leaves out what the user says they don\'t need', async () => {
  const model = fakeModel();
  await run(model, fakeExecutors());
  const prompt = model.calls.find((c) => c.step === 'plan').request.messages[0].content;
  expect(prompt).toMatch(/Keep model numbers the user lists, every one/);
  expect(prompt).toMatch(/Something they say they don't need, or that is fine either way .* is not a must-have/);
});

test('"Skip Temu, reddit AliExpress and Poshmark" skips r/CanadianHardwareSwap too', () => {
  // The exact words of the 2026-12-04 request: the missing comma must not hide Reddit.
  const sites = [{ site: 'Temu' }, { site: 'Reddit r/CanadianHardwareSwap (trades)' }, { site: 'AliExpress' }, { site: 'Poshmark' }, { site: 'Newegg' }];
  expect(userSkips('lian li fans. Skip Temu, reddit AliExpress and Poshmark.', sites).map((s) => s.site).sort()).toEqual(['AliExpress', 'Poshmark', 'Reddit r/CanadianHardwareSwap', 'Temu']);
});

test('a site agent is given the user’s other search words as its one retry', async () => {
  // 2026-12-04: retries made up their own words ("lian li uni fan wireless" on Marketplace, "lian li
  // uni fan" on Reddit) although the user had given a second set ("lian li fan").
  const model = fakeModel();
  await run(model, fakeExecutors());
  const start = (name) => model.calls.find((c) => c.name === name).request.messages[1].content;
  expect(start('Best Buy')).toMatch(/^Search address: https:\/\/www\.bestbuy\.ca\/en-ca\/search\?search=4k\+mini\+led\+monitor$/m);
  expect(start('Best Buy')).toMatch(/retry.*https:\/\/www\.bestbuy\.ca\/en-ca\/search\?search=mini\+led\+monitor/);
  expect(start('Kijiji (Saskatoon)')).toMatch(/^Search address: https:\/\/www\.kijiji\.ca\/b-saskatoon\/mini-led-monitor\//m);
  expect(start('Kijiji (Saskatoon)')).toMatch(/retry.*https:\/\/www\.kijiji\.ca\/b-saskatoon\/4k-mini-led-monitor\//);
  expect(model.calls.find((c) => c.name === 'Best Buy').request.messages[0].content).toMatch(/retry address/);
});

test('with one set of search words there is no retry address', async () => {
  const model = fakeModel({ plan: { ...PLAN, shortQuery: '4k mini led monitor' } });
  await run(model, fakeExecutors());
  expect(model.calls.find((c) => c.name === 'Best Buy').request.messages[1].content).not.toMatch(/retry/);
});

test('r/CanadianHardwareSwap in the second-hand word list gets the short words', () => {
  const md = SITES_MD.replace('(Kijiji, Marketplace, Poshmark)', '(Kijiji, Marketplace, Poshmark, r/CanadianHardwareSwap)')
    .replace('| Reddit (reviews) |', '| Reddit r/CanadianHardwareSwap (trades) | `https://www.reddit.com/r/CanadianHardwareSwap/search/?q=QUERY&restrict_sr=1&sort=new` |\n| Reddit (reviews) |');
  const bySite = Object.fromEntries(parseSites(md).map((s) => [s.site, s]));
  expect(bySite['Reddit r/CanadianHardwareSwap (trades)']).toMatchObject({ kind: 'second-hand', shortQuery: true });
  expect(bySite['Reddit (reviews)']).toMatchObject({ kind: 'check', shortQuery: false });
});

test('the check step never looks up a site the user skipped, and only checks listings from the notes', async () => {
  // 2026-12-04: "Skip Best Buy, Amazon, ... Newegg": the check step searched Best Buy, Amazon and
  // Newegg anyway (its lookup stores) and the report quoted their prices.
  const model = fakeModel();
  await run(model, fakeExecutors(), { request: '@product-research 4k mini led monitor. Skip Best Buy and Newegg.' });
  const check = model.calls.find((c) => c.step === 'check').request.messages[0].content;
  expect(check).not.toContain('bestbuy.ca');
  expect(check).not.toContain('newegg.ca');
  expect(check).toContain('camelcamelcamel');
  expect(check).toMatch(/only listings from the notes/i);
});

test('a plan that turns "140mm" into "140 inch" is corrected before the site agents see it', async () => {
  const model = fakeModel({ plan: { ...PLAN, item: 'Lian Li 140 inch wireless fans', mustHaves: ['140 inch', 'wireless'] } });
  const out = await run(model, fakeExecutors(), { request: '@product-research Lian Li 140mm wireless fans, 11 of them, $200 total.' });
  expect(out.plan.mustHaves).toEqual(['140mm', 'wireless']);
  const site = model.calls.find((c) => c.step === 'site').request.messages[0].content;
  expect(site).toContain('Lian Li 140mm wireless fans');
  expect(site).not.toMatch(/140 inch/);
});

test('site agents note near-family listings from the results in one line, without opening them', async () => {
  const model = fakeModel();
  await run(model, fakeExecutors());
  expect(model.calls.find((c) => c.name === 'Best Buy').request.messages[0].content).toMatch(/plainly fail a must-have.*don't open them; save one add_note/);
});

// 2026-12-05 (MoE): Amazon's agent opened the $48.55 TL Wireless 140, read it, went back and never
// called add_note; it closed "nothing_suitable" and the report, built from notes, lost the fan.
test('listings a site agent read without a note are named back to it before it closes', async () => {
  const listing = 'https://www.newegg.ca/p/N82E16835';
  const site = (name, request) => {
    const msgs = request.messages;
    const toolResults = msgs.filter((m) => m.role === 'tool').length;
    const last = msgs.at(-1);
    if (name !== 'Newegg') return defaultSite(name, request);
    if (last.role === 'user' && /without saving a note/.test(last.content)) return call('n1', 'add_note', { note: { title: 'TL Wireless 140', price: 48.55, link: listing } });
    if (toolResults === 0) return call('c1', 'open_page', { url: msgs[1].content.match(/https:\S+/)[0] });
    if (toolResults === 1) return call('c2', 'open_page', { url: listing });
    if (toolResults === 2) return call('c3', 'open_page', { url: msgs[1].content.match(/https:\S+/)[0] }); // back to the search
    return say(JSON.stringify({ site: name, result: 'nothing_suitable', count: 0, note: 'over budget for 11' }));
  };
  const model = fakeModel({ site });
  const out = await run(model, fakeExecutors());
  const ask = model.calls.find((c) => c.name === 'Newegg' && /without saving a note/.test(c.request.messages.at(-1).content));
  expect(ask.request.messages.at(-1).content).toContain(listing);
  expect(ask.request.messages.at(-1).content).toContain('PAGE TEXT FOR Newegg'); // its page again: old pages are one line by now
  expect(ask.request.messages.at(-1).content).not.toContain('pl?d='); // the search page isn't a listing
  expect(ask.request.tools.map((t) => t.function.name)).toEqual(['add_note']);
  expect(ask.request.thinking).toBe(false); // copying from the page: thinking off, like the other closing turns
  expect(model.calls.find((c) => c.name === 'Newegg').request.thinking).toBe(true); // browsing keeps it
  expect(out.notes.filter((n) => n.site === 'Newegg').map((n) => n.link)).toEqual([listing]);
  expect(out.places.find((p) => p.site === 'Newegg')).toMatchObject({ result: 'nothing_suitable' });
});

test('no extra turn when every listing read has a note', async () => {
  const model = fakeModel();
  await run(model, fakeExecutors());
  expect(model.calls.some((c) => /without saving a note/.test(String(c.request.messages.at(-1).content)))).toBe(false);
});

// Replays on 2026-12-05 (40 site steps each): thinking off halved the MoE's site time at the same
// agreement; the 27B writes about 160 tokens a step either way, so it keeps its thinking.
test('site agents can run with thinking off while the plan keeps it', async () => {
  const model = fakeModel();
  await run(model, fakeExecutors(), { thinking: true, siteThinking: false });
  expect(model.calls.find((c) => c.step === 'plan').request.thinking).toBe(true);
  expect(model.calls.filter((c) => c.step === 'site').every((c) => c.request.thinking === false)).toBe(true);
});

test('thinking for site agents is off by default only for the MoE', () => {
  expect(siteThinkingFor('qwen/qwen3.5-27b')).toBe(true);
  expect(siteThinkingFor('qwen/qwen3.6-35b-a3b')).toBe(false);
});
