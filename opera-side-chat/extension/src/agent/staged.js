// Staged product research: small, focused agents instead of one long conversation.
//
// One long conversation carries every page it has read. On 2026-11-22 it grew to the full 32k
// context in 40 steps, re-sending 20 to 26k tokens on every step, and cut off its own report.
// Here each step gets only what it needs:
//   1. plan    no tools: the request and the skill -> what to look for, search words, sites to skip
//   2. sites   one short agent per shopping site, each in its own research window: search, open
//              the promising listings, save notes, report one line for "places". A few run at once.
//   3. check   one short agent: price history and an independent review for the best candidates
//   4. report  no tools: the plan, the places and the notes (never the pages) -> the report JSON
// No step sees another step's pages, so prompts stay small and steps stay quick.

import { runAgent } from './loop.js';
import { extractJson, fixUnits } from '../report/schema.js';

const SITE_TOOLS = new Set(['open_page', 'read_page', 'click', 'scroll', 'go_back', 'wait', 'screenshot', 'add_note']);
const STEP_CONTEXT_TOKENS = 9000; // history each site agent keeps: its own few pages, not the whole search
// Smaller pages for site and check agents (the side chat keeps 4000 / 150 / 80): on 2026-11-27 an
// Amazon page filled the 16,000-character text limit plus 7,000+ characters of buttons and links.
export const SITE_PAGE_LIMITS = { maxTokens: 2000, maxElements: 60, maxLabel: 60 };
// Stores whose product pages carry full specs, for looking up vague listings in the check step.
const LOOKUP_SITES = /^(Amazon|Best Buy|Newegg)$/;
const NO_COMMENTARY = 'Call the next tool straight away, with nothing written before it. Notes hold only the listed fields, in short phrases.';
const REPORT_MAX_TOKENS = 12000;
const NO_TOOLS = { schemas: [], execute: async () => ({ text: 'There are no tools in this step.' }) };

// Listings a site agent read but never noted. On 2026-12-05 the MoE's Amazon agent opened the
// $48.55 TL Wireless 140, read it, went back without add_note and closed "nothing_suitable": the
// report is built from notes, so the fan was lost. A listing is a page on the site's own host that
// isn't one of its searches and has a digit in its path (an item number: /dp/B0..., /itm/123).
const pageUrl = (text) => (/^URL: (\S+)/.exec(String(text ?? '')) ?? [])[1];
const urlKey = (u) => {
  try {
    const x = new URL(u);
    return { host: x.hostname.replace(/^www\./, ''), path: x.pathname.replace(/\/+$/, '') };
  } catch {
    return null;
  }
};
function listingOf(u, searchUrl, searchPrefix) {
  const k = urlKey(u);
  const s = urlKey(searchUrl);
  if (!k || !s || k.host !== s.host || u.startsWith(searchPrefix) || k.path === s.path) return null;
  if (!/\d/.test(k.path) || /log-?in|sign-?in|captcha|account|cart/i.test(k.path)) return null;
  return k;
}
// A note matches when its link is the same page; one path may hold the other (Amazon's
// /Lian-Li-.../dp/B0D.../ref=sr_1_1 and /dp/B0D...), when the shorter is long enough to name an item.
const samePage = (a, b) => a.host === b.host && (a.path === b.path || (Math.min(a.path.length, b.path.length) >= 6 && (a.path.includes(b.path) || b.path.includes(a.path))));
function unnotedListings(opened, notes) {
  const links = notes.flatMap((n) => Object.values(n && typeof n === 'object' ? n : {})).filter((v) => typeof v === 'string' && /^https?:/.test(v)).map(urlKey).filter(Boolean);
  const missing = [];
  for (const page of opened) {
    if (links.some((l) => samePage(l, page.key))) continue;
    const i = missing.findIndex((m) => samePage(m.key, page.key));
    if (i >= 0) missing[i] = page; // the newest read of it
    else missing.push(page);
  }
  return missing;
}
const MAX_MISSING_NOTES = 6;
const MISSING_PAGE_CHARS = 2500;
// By then old pages are one line in the agent's history ("[earlier page: ...]"), so each page's
// text goes in again: a note comes from the page, never from memory.
const missingNotesAsk = (missing) => `You read ${missing.length === 1 ? 'this listing' : 'these listings'} without saving a note. ${missing.length === 1 ? 'Its page' : 'Their pages'} again:\n\n${missing.map((m) => `--- ${m.url}\n${String(m.text).split('\n\nElements:')[0].slice(0, MISSING_PAGE_CHARS)}`).join('\n\n')}\n\nCall add_note for each one now, from its page above, with its link. If one doesn't fit or is over budget, note it anyway in one line: its title, price and why. Then reply with only the JSON line for this site.`;

const baseName = (site) => site.replace(/\s*\(.*\)\s*$/, '').trim();
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);

function section(md, heading) {
  const m = new RegExp(`^## ${heading}[^\\n]*\\n[\\s\\S]*?(?=^## |(?![\\s\\S]))`, 'm').exec(md);
  return m ? m[0].trim() : '';
}

/**
 * The sites in the skill's sites.md: each row of its search-address table, with the site's own
 * paragraph of rules. kind is "store", "second-hand" (gets the scam checklist and short queries)
 * or "check" (price history and reviews, used after the shopping sites).
 */
export function parseSites(md) {
  const scam = section(md, 'Scam checklist');
  const names = (re) => (re.exec(md)?.[1] ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const scamNames = names(/^## Scam checklist \(([^)]*)\)/m);
  // "On second-hand sites (Kijiji, Marketplace, Poshmark) use only 2 or 3 words"
  const shortNames = names(/On second-hand sites \(([^)]*)\) use only/i);
  const secondHandPart = section(md, 'Second-hand');
  return [...md.matchAll(/^\|\s*([^|]+?)\s*\|\s*`([^`]+QUERY[^`]*)`\s*\|/gm)].map(([, site, template]) => {
    const base = baseName(site);
    const rules = new RegExp(`\\*\\*${escape(base)}[^\\n]*[\\s\\S]*?(?=\\n\\*\\*|\\n## |(?![\\s\\S]))`).exec(md)?.[0].trim() ?? '';
    const isCheck = /\(reviews\)/i.test(site) || /camelcamelcamel/i.test(template);
    const secondHand = !isCheck && (/\(trades\)/i.test(site) || scamNames.some((n) => base.toLowerCase().includes(n)) || (rules && secondHandPart.includes(rules)));
    const shortQuery = shortNames.some((n) => base.toLowerCase().includes(n));
    return { site, template, kind: isCheck ? 'check' : secondHand ? 'second-hand' : 'store', shortQuery, rules: secondHand && scam ? `${rules}\n\n${scam}` : rules };
  });
}

/** The search address with the words filled in: joined by "-" for Kijiji and AliExpress, "+" elsewhere. */
export function searchUrl(template, words) {
  const sep = /kijiji\.ca|wholesale-/.test(template) ? '-' : '+';
  return template.replace('QUERY', String(words).trim().split(/\s+/).map(encodeURIComponent).join(sep));
}

// Sites named in the request's "Skip ..." phrases, such as "Skip Poshmark, Temu and Costco".
const SKIP_ALIASES = { 'Facebook Marketplace': ['marketplace', 'facebook'], 'Reddit r/CanadianHardwareSwap': ['reddit', 'hardwareswap'] };
export function userSkips(request, sites) {
  const phrases = [...String(request).matchAll(/\bskip\s+([^.\n]+)/gi)].map((m) => m[1].toLowerCase());
  const bases = [...new Set(sites.map((s) => baseName(s.site)))];
  return bases
    .filter((base) => [base, ...(SKIP_ALIASES[base] ?? [])].some((name) => phrases.some((p) => new RegExp(`\\b${escape(name.toLowerCase())}\\b`).test(p))))
    .map((base) => ({ site: base, reason: 'the user said to skip it' }));
}

function wants(plan) {
  return [`- Item: ${plan.item}`, `- Must-haves: ${(plan.mustHaves ?? []).join('; ') || 'see the request'}`, `- Budget: ${plan.budget ?? 'none given'} (the total the user pays)`, `- Condition: ${plan.condition ?? 'either'}`].join('\n');
}

function planPrompt({ today, skillBody, preferences, siteNames }) {
  return `# Research step: plan
Today's date is ${today}.

You plan a product search; other steps do the browsing. Read the user's request, the skill and the user's preferences, then reply with only one JSON object:
{"mode": "buy" or "trade", "item": "...", "mustHaves": ["..."], "budget": "<the total the user will pay, or none given>", "condition": "new, used or either", "query": "<the search words the user gave, exactly; if none, 3 to 5 words>", "shortQuery": "<the user's second-hand search words, exactly; if none, 2 or 3 words>", "skip": [{"site": "<name from the list>", "reason": "<why>"}]}

- Copy every must-have from the request, each as its own item, with its numbers. Keep quantities and what the budget covers: for "I need 11 fans, $200 for all 11", one must-have is "11 fans in total (listings can be combined)" and the budget is "$200 for all 11".
- Keep model numbers the user lists, every one, in the must-have that names them (for example "TL Wireless 140: 14TL1W1B, 14TL1W1W, ..."): site agents match listings by them.
- Only what the user requires is a must-have. Something they say they don't need, or that is fine either way ("I don't need another controller, so single packs without one are fine"), is not a must-have: leave it out.
- If the user gives search words, use them exactly as given: don't add words such as the category, "gaming" or the socket. Extra words hide listings on second-hand sites, where titles are short.
- Only skip a site that obviously can't have the item (for example second-hand sites when the user wants new only).
- "trade" is for a user who wants to trade or sell something they own. Then the search is for people: "query" and "shortQuery" are the words their posts use, short and loose (for example "7900 xtx" or "wtb 7900 xtx"), never several models at once; and skip every site that can't have local trade or wanted posts (stores, overseas sites, national sites without local pickup).
- If something the skill says you must know is missing (the item, the must-haves or the budget), reply instead with {"ask": "<one short question>"}.

Sites: ${siteNames.join(', ')}

# The skill
${skillBody}

# The user's preferences
${preferences}`;
}

const BUY_STEPS = `1. Open the search address you are given. Scan the whole results page; if it says it was shortened, scroll once. If it finds nothing suitable, open the retry address if you were given one (it has the user's other search words), unless the site's rules say what to retry with; otherwise try once more with fewer or different words (change the address).
2. Open (click its title) each listing that could meet every must-have and the budget, at most 4. Read it, then call add_note with: title, exact model, price, currency, condition, seller, location, link (the "URL:" line of the listing's own page), and for each must-have a one-word status: met, missed or unknown (don't copy the must-have's text). Keep each note under about 60 words: on 2026-11-29 notes averaged 314 tokens and writing them was a quarter of the site agents' time. What a page doesn't state is "unknown": never fill it in from memory. If a listing could fit but its page doesn't confirm a must-have (no brand, model or specs), take a screenshot and look at the photos for a logo, model label or shape, then add "needs_lookup" to its note: the model, or what the photo suggests.
   Open each listing once: the "[earlier page: ...]" lines show what you already opened. If an opened listing doesn't fit, add_note its title and why, in one line.
   Listings in the results that are the right kind of product but plainly fail a must-have (the wrong size, the wired version): don't open them; save one add_note that lists their titles, prices and why, with the search address as the link.
3. Also note the cheapest listing that meets every must-have, even if it is over budget, and the price before tax, and any listing that fails only a site rule (such as online only), with that reason.`;

// For a user trading or selling what they own: the search is for people, not products.
const TRADE_STEPS = `This is a trade search: the user wants to trade or sell what they have, not buy. Look for people:
- posts from people who want what the user has ("wanted", "WTB", "looking for", "ISO"), and
- listings of what the user wants in return whose seller says they are open to trades ("trades welcome", "open to trades", "trade?").
1. Open the search address you are given and scan the results. Then try the other side once: change the address to search for what the user wants in return, one model at a time.
2. Open each likely post or listing (at most 6). Read it, then call add_note with: who (the seller or poster), what they offer or want, any cash either way, their asking price, condition, location, the date posted, the exact words that show they want or would trade, and the link (the "URL:" line of the post's own page).
3. A poster outside Saskatoon counts wherever the site's rules allow: the user asks them about delivery. A listing of the user's own item for sale is not a lead: skip it.`;

function sitePrompt({ site, plan, today }) {
  return `# Research step: one site
Site: ${site.site}
Today's date is ${today}.

You check ONE site for the user's search, in a research window that only opens approved shopping sites. Other steps check the other sites: don't open them.

What the user wants:
${wants(plan)}

How to work:
${plan.mode === 'trade' ? TRADE_STEPS : BUY_STEPS}
4. If a tool answers BLOCKED or REFUSED, or the same step fails twice, stop.
5. Keep your thinking to a sentence or two, then act. ${NO_COMMENTARY} Never pick the same element twice in a row: if a click didn't work, read the page again.
6. Never contact anyone, and never fill in a detail from memory.

The site's rules:
${site.rules || '(none)'}

When you're done, reply with only this JSON:
{"site": "${site.site}", "url": "<the search address you opened last>", "result": "found" (a noted listing meets every must-have and the site's rules, such as store pickup) | "nothing_suitable" | "blocked" | "skipped", "count": <listings that meet them>, "note": "<one short line>"}`;
}

function checkPrompt({ plan, today, checkSites, lookupSites = [] }) {
  return `# Research step: check
Today's date is ${today}.

The shopping sites have been searched; the notes are below.
First, vague listings: for each note with "needs_lookup" whose listing is within budget and misses no must-have (at most 3), search its model or clue on one of these stores or on RTINGS, open the matching product page, and save what it confirms with add_note (the needs_lookup value, the specs the page confirms, the link). If nothing matches, save a note saying so.
${lookupSites.map((s) => `- ${s.site}: ${s.template}`).join('\n')}
Then pick at most 3 listings that meet every must-have with the lowest totals. Look up only listings from the notes: if none meets every must-have and none needs a lookup, reply "done" straight away, without searching for other listings or market prices. For each, look up its exact model:
- its price history on CamelCamelCamel: the search page already shows each product's current Amazon price and its label (such as "Best Price" or "Good Deal"). Save model, price, label and link as soon as you see them; then, if steps allow, open the product page for the lowest and typical price and when the lows were, and
- one independent review (Reddit or RTINGS): what owners say about quality and common faults.
Save each finding with add_note (model, what you found, the link). A price or spec goes in a note only if a page you opened shows it. "needs_lookup" is only for vague listings: never put a status in it. Search addresses (replace QUERY with the model, words joined by +):
${checkSites.map((s) => `- ${s.site}: ${s.template}`).join('\n')}
If a tool answers BLOCKED or REFUSED, move on. Keep your thinking short. ${NO_COMMENTARY} Reply "done" only when each picked model has a price-history note, or you are out of steps.

What the user wants:
${wants(plan)}`;
}

function reportPrompt({ today, reportFormat }) {
  return `# Research step: report
Today's date is ${today}.

The browsing is done. Write the report from the plan, the places and the notes in the next message: they are everything that was found. Use only facts from the notes: a price, spec or link that no note gives doesn't go in, and what no note states is "unknown".
Money: "total" is what the user pays. New items from Canadian stores: price + 11% tax (5% GST + 6% PST) + delivery. Private sales: the price. Convert US-dollar prices and say how in totalBreakdown. The budget is a total: an item whose total is over it is a near-miss or goes under "rejected", never the recommendation.
A listing noted "needs_lookup" that no later note confirms goes under "rejected" with the reason "couldn't confirm specs: not a match".
Distance: a private-sale listing outside Saskatoon is never rejected for its distance: the user asks those sellers whether they deliver or meet partway. Give its place in "location". If the recommendation is one, the verdict's reason says to ask the seller about delivery first.
Every listing in the notes appears once, under "items" or "rejected". A reason comes from the notes or the request, never from a guess about what the user prefers.
If the plan's mode is "trade": each lead (a person who wants the user's item, or offers what the user wants and is open to trades) is one entry in "items": "name" says what they offer or want, "price" and "total" are the cash involved (0 for a straight swap), "totalBreakdown" says the deal in words, "reviews" quotes the words that show they'd trade. Listings that aren't leads go under "rejected". "verdict.decision" is "wait" and the reason names the best lead to reply to, if any.

${reportFormat}`;
}

// Two different searches per site: the planned one and one retry with other words, as the skill
// says. On 2026-11-29 agents on sites without the item tried 4 or 5 variations and ran to the step
// limit (Newegg 14 steps, Kijiji Alberta 15). Opening a search again to get back to its results is free.
const MAX_SEARCHES = 2;
// A trade search also looks up each thing the user wants in return, so it gets a few more.
// A second refusal ends the agent's browsing (usedUp): on 2026-12-04 the Edmonton Marketplace agent
// was refused 9 times in a row and kept making up new searches until its steps ran out.
function limitSearches(executor, site, max = MAX_SEARCHES) {
  const prefix = site.template.slice(0, Math.min(...['?', 'QUERY'].map((m) => site.template.indexOf(m)).filter((i) => i >= 0)));
  const searches = new Set();
  let refusals = 0;
  const execute = async (name, args) => {
    const url = typeof args?.url === 'string' ? args.url : '';
    if (name === 'open_page' && url.startsWith(prefix) && !searches.has(url)) {
      if (searches.size >= max) {
        refusals++;
        return { text: `REFUSED: ${max} different searches are the limit on ${site.site}${max === MAX_SEARCHES ? ' (the first and one retry)' : ''}. Open listings from the results you have, or reply with your JSON line.` };
      }
      searches.add(url);
    }
    return executor.execute(name, args);
  };
  return { execute, usedUp: () => refusals >= 2 };
}

// Once one item throws (a fatal error), the other lanes finish what they're on but start nothing new.
async function pool(items, limit, fn) {
  let next = 0;
  let failed = false;
  const lanes = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length && !failed) {
      try {
        await fn(items[next++]);
      } catch (e) {
        failed = true;
        throw e;
      }
    }
  });
  await Promise.all(lanes);
}

// Whether site agents think by default, by model. Replays of 40 site steps on 2026-12-05: with
// thinking off, qwen3.6-35b-a3b wrote 126 to 166 tokens a step instead of about 300 and took half
// the time, agreeing with the 27B's recorded steps as often (19 to 25 of 40, against 22 to 24 with
// thinking; runs vary by about 6). The 27B writes about 160 tokens a step either way, so it keeps it.
export const siteThinkingFor = (model) => !/a3b/i.test(String(model ?? ''));

/**
 * Runs the staged search. makeExecutor({ site, notes }) returns a tool executor with its own
 * research window and a close(); notes saved through it land in `notes`.
 * `siteThinking` is for the site agents' browsing steps (the plan and the check use `thinking`).
 * Returns { final, finishReason, plan, places, notes, asked }.
 */
export async function runStagedResearch({ request, today, skillBody, sitesMd, preferences = '', reportFormat, chat, makeExecutor, onEvent = () => {}, signal, concurrency = 2, stepLimit = 14, thinking = true, siteThinking = thinking }) {
  const sites = parseSites(sitesMd);
  const shopping = sites.filter((s) => s.kind !== 'check');
  const forward = (site) => (ev) => {
    if (ev.type === 'tool' || ev.type === 'reasoning') onEvent(site ? { ...ev, site } : ev);
  };

  // 1. Plan.
  const planRun = await runAgent({ chat, executor: NO_TOOLS, messages: [{ role: 'system', content: planPrompt({ today, skillBody, preferences, siteNames: shopping.map((s) => s.site) }) }, { role: 'user', content: request }], onEvent: forward(null), signal, maxSteps: 3, thinking });
  let plan;
  try {
    plan = extractJson(planRun.final);
  } catch {
    const words = request.replace(/@[\w-]+/g, '').split(/\s+/).filter(Boolean);
    plan = { item: words.join(' '), mustHaves: [words.join(' ')], budget: 'see the request', condition: 'either', query: words.slice(0, 5).join(' '), shortQuery: words.slice(0, 3).join(' '), skip: [] };
  }
  if (plan.ask) return { asked: true, final: String(plan.ask), finishReason: 'stop', plan, places: [], notes: [] };
  // Units as the request gives them: a "140 inch" must-have would reject every 140 mm fan.
  if (typeof plan.item === 'string') plan.item = fixUnits(plan.item, request);
  if (Array.isArray(plan.mustHaves)) plan.mustHaves = plan.mustHaves.map((m) => fixUnits(m, request));

  // 2. One short agent per shopping site. Sites the user said to skip are skipped even when the
  // plan leaves them out (on 2026-11-29 one plan copied "Skip Poshmark, Temu and Costco", the next
  // dropped a list of four and spent four site agents on them).
  const skips = [...(plan.skip ?? []).filter((s) => s?.site), ...userSkips(request, shopping)];
  const skipOf = (site) => skips.find((s) => baseName(site).toLowerCase().startsWith(baseName(String(s.site)).toLowerCase()) || baseName(String(s.site)).toLowerCase().startsWith(baseName(site).toLowerCase()));
  const places = new Map();
  const notes = [];
  for (const site of shopping) {
    const skip = skipOf(site.site);
    if (skip) places.set(site.site, { site: site.site, url: '', result: 'skipped', count: null, note: String(skip.reason ?? 'skipped by the plan') });
  }
  await pool(shopping.filter((s) => !places.has(s.site)), concurrency, async (site) => {
    const siteNotes = [];
    const executor = makeExecutor({ site: site.site, notes: siteNotes });
    const words = site.shortQuery ? plan.shortQuery || plan.query : plan.query || plan.item;
    const url = searchUrl(site.template, words);
    // The retry uses the user's other set of words. On 2026-12-04 retries made up their own
    // ("lian li uni fan wireless" on Marketplace, "lian li uni fan" on Reddit) instead of the
    // second-hand words the user gave ("lian li fan").
    const other = String((site.shortQuery ? plan.query : plan.shortQuery) ?? '').trim();
    const retryUrl = plan.mode !== 'trade' && other && other.toLowerCase() !== String(words ?? '').trim().toLowerCase() ? searchUrl(site.template, other) : '';
    const retryLine = retryUrl ? `If it finds nothing suitable, retry with the user's other search words: ${retryUrl}\n` : '';
    const searchPrefix = site.template.slice(0, site.template.indexOf('QUERY'));
    const opened = [];
    const show = forward(site.site);
    const track = (ev) => {
      if (ev.type === 'tool' && ev.name !== 'add_note') {
        const page = pageUrl(ev.result?.text);
        const key = page && listingOf(page, url, searchPrefix);
        if (key) opened.push({ url: page, key, text: ev.result.text });
      }
      show(ev);
    };
    try {
      const messages = [{ role: 'system', content: sitePrompt({ site, plan, today }) }, { role: 'user', content: `Search address: ${url}\n${retryLine}Start now.` }];
      const limiter = limitSearches(executor, site, plan.mode === 'trade' ? 4 : MAX_SEARCHES);
      let run = await runAgent({
        chat,
        executor: { ...executor, schemas: executor.schemas.filter((s) => SITE_TOOLS.has(s.function.name)), execute: limiter.execute },
        stopWhen: limiter.usedUp,
        messages,
        onEvent: track,
        signal,
        maxSteps: stepLimit,
        thinking: siteThinking,
        maxContextTokens: STEP_CONTEXT_TOKENS,
        latestPageOnly: true,
      });
      const lineOf = (final) => {
        try {
          return extractJson(final);
        } catch {
          return null;
        }
      };
      // The closing turns below copy what it already saw into notes and its line, so they run with
      // thinking off: on 2026-12-05 the MoE's thinking looped for two minutes in one of them.
      const closing = { onEvent: show, signal, maxSteps: 2, thinking: false, maxContextTokens: STEP_CONTEXT_TOKENS, latestPageOnly: true };
      // Listings it read without a note: named back to it, with only add_note, before it closes.
      const missing = unnotedListings(opened, siteNotes).slice(0, MAX_MISSING_NOTES);
      if (missing.length) {
        const before = run;
        messages.push({ role: 'user', content: missingNotesAsk(missing) });
        const notesOnly = { schemas: executor.schemas.filter((s) => s.function.name === 'add_note'), execute: (name, args) => (name === 'add_note' ? executor.execute(name, args) : { text: 'Only add_note is available now.' }) };
        run = await runAgent({ ...closing, chat, executor: notesOnly, messages, maxSteps: missing.length + 2 });
        if (!lineOf(run.final) && before.finishReason !== 'max_steps' && before.finishReason !== 'stopped') run = before; // keep the line it already gave
      }
      // Out of steps, or out of searches: what it saw still counts. One more turn, without tools, for its line.
      if (run.finishReason === 'max_steps' || run.finishReason === 'stopped') {
        messages.push({ role: 'user', content: `${run.finishReason === 'stopped' ? 'You have used the searches allowed on this site.' : 'You are out of steps.'} From what you have seen and noted so far, reply now with only the JSON line for this site.` });
        run = await runAgent({ ...closing, chat, executor: NO_TOOLS, messages });
      }
      let place = lineOf(run.final);
      // Closed with prose instead of its line: one more turn, without tools, for the line.
      if (!place && run.finishReason !== 'max_steps') {
        messages.push({ role: 'user', content: 'Reply now with only the JSON line for this site, from what you have seen and noted.' });
        run = await runAgent({ ...closing, chat, executor: NO_TOOLS, messages });
        place = lineOf(run.final);
      }
      // "Places checked" links to a search page, so the user sees the same results. Agents often
      // give the listing they opened last instead (2 of 3 sites on 2026-11-29): keep their address
      // only when it is a search on this site (it may hold their retried words).
      const ownSearch = typeof place?.url === 'string' && place.url.startsWith(searchPrefix);
      places.set(site.site, place && typeof place === 'object'
        ? { count: null, note: '', ...place, site: site.site, url: ownSearch ? place.url : url }
        : { site: site.site, url, result: 'skipped', count: null, note: `The check of this site did not finish: ${oneLine(run.final)}` });
    } catch (e) {
      if (e?.name === 'AbortError' || e?.fatal) throw e;
      places.set(site.site, { site: site.site, url, result: 'skipped', count: null, note: `The check of this site failed: ${oneLine(e?.message ?? e)}` });
    } finally {
      notes.push(...siteNotes.map((n) => ({ site: site.site, ...(n && typeof n === 'object' ? n : { note: String(n) }) })));
      await executor.close?.();
    }
  });

  // 3. Price history and reviews for the best candidates (not for a trade: its notes are people).
  // Never on a site the user said to skip: on 2026-12-04 "Skip Best Buy, Amazon, ... Newegg", and the
  // check step searched Best Buy, Amazon and Newegg anyway (its lookup stores). Only the user's own
  // skips count here: a plan that skips second-hand sites for a new item keeps Reddit's reviews.
  const userSkipped = new Set(userSkips(request, sites).map((s) => s.site));
  const allowed = (s) => !userSkipped.has(baseName(s.site));
  const checkSites = sites.filter((s) => s.kind === 'check' && allowed(s));
  if (notes.length && checkSites.length && plan.mode !== 'trade') {
    const checkNotes = [];
    const executor = makeExecutor({ site: 'Price history and reviews', notes: checkNotes });
    try {
      await runAgent({
        chat,
        executor: { ...executor, schemas: executor.schemas.filter((s) => SITE_TOOLS.has(s.function.name)) },
        messages: [{ role: 'system', content: checkPrompt({ plan, today, checkSites, lookupSites: sites.filter((s) => LOOKUP_SITES.test(s.site) && allowed(s)) }) }, { role: 'user', content: `Notes so far:\n${notes.map((n) => JSON.stringify(n)).join('\n')}` }],
        onEvent: forward('Price history and reviews'),
        signal,
        maxSteps: stepLimit,
        thinking,
        maxContextTokens: STEP_CONTEXT_TOKENS,
        latestPageOnly: true,
      });
    } catch (e) {
      if (e?.name === 'AbortError' || e?.fatal) throw e;
    } finally {
      notes.push(...checkNotes.map((n) => ({ site: 'Price history and reviews', ...(n && typeof n === 'object' ? n : { note: String(n) }) })));
      await executor.close?.();
    }
  }

  // 4. The report, from the plan, the places and the notes only.
  const placeList = sites.filter((s) => places.has(s.site)).map((s) => places.get(s.site));
  const report = await runAgent({
    chat,
    executor: NO_TOOLS,
    messages: [{ role: 'system', content: reportPrompt({ today, reportFormat }) }, { role: 'user', content: JSON.stringify({ request, plan, places: placeList, notes }, null, 1) }],
    onEvent: forward(null),
    signal,
    maxSteps: 3,
    // Thinking off: writing the report from notes needs no deliberation. On 2026-11-29 it thought
    // for 35,909 characters, used all 12,000 tokens and wrote 77 characters of JSON; the same
    // input with thinking off gave a valid report in 5,327 tokens with the right verdict.
    thinking: false,
    maxTokens: REPORT_MAX_TOKENS,
  });
  return { final: report.final, finishReason: report.finishReason, plan, places: placeList, notes, asked: false };
}
