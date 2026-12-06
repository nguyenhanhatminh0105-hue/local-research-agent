// The product research result: its shape, how to pull it out of a model reply, and the
// check that every listing links to a page the research window actually opened.

// Finds the first balanced {...} that parses as JSON, ignoring code fences and prose around it.
export function extractJson(text) {
  const s = String(text ?? '');
  for (let start = s.indexOf('{'); start >= 0; start = s.indexOf('{', start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < s.length; i++) {
      const ch = s[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) {
        try {
          return JSON.parse(s.slice(start, i + 1));
        } catch {
          break;
        }
      }
    }
  }
  throw new Error('No report JSON found');
}

const isStr = (v) => typeof v === 'string';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const oneOf = (...allowed) => (v) => allowed.includes(v);
const strArray = (v) => Array.isArray(v) && v.every(isStr);
const nullOr = (check) => (v) => v === null || v === undefined || check(v);

export function validateReport(obj) {
  const errors = [];
  if (!isObj(obj)) return { ok: false, errors: ['report is not an object'] };
  const need = (path, value, check, what) => {
    if (!check(value)) errors.push(`${path} should be ${what}`);
  };

  const v = isObj(obj.verdict) ? obj.verdict : {};
  need('verdict.decision', v.decision, oneOf('buy', 'wait'), '"buy" or "wait"');
  need('verdict.reason', v.reason, isStr, 'text');
  need('verdict.item', v.item, nullOr(isNum), 'a number or null');
  need('verdict.until', v.until, nullOr(isStr), 'text or null');
  need('requirements', obj.requirements, strArray, 'a list of text');
  need('preferencesApplied', obj.preferencesApplied ?? [], strArray, 'a list of text');
  need('notes', obj.notes ?? [], strArray, 'a list of text');

  need('places', obj.places, Array.isArray, 'a list');
  (Array.isArray(obj.places) ? obj.places : []).forEach((p, i) => {
    need(`places[${i}].site`, p?.site, isStr, 'text');
    need(`places[${i}].result`, p?.result, oneOf('found', 'nothing_suitable', 'skipped', 'blocked'), 'found, nothing_suitable, skipped or blocked');
  });

  need('items', obj.items, Array.isArray, 'a list');
  (Array.isArray(obj.items) ? obj.items : []).forEach((it, i) => {
    const p = `items[${i}]`;
    for (const k of ['name', 'condition', 'site', 'location', 'url', 'currency', 'totalBreakdown', 'ifItBreaks', 'reviews']) need(`${p}.${k}`, it?.[k], isStr, 'text');
    need(`${p}.price`, it?.price, isNum, 'a number');
    need(`${p}.total`, it?.total, isNum, 'a number');
    need(`${p}.priceCheck.rating`, it?.priceCheck?.rating, oneOf('good', 'usual', 'high', 'unknown'), 'good, usual, high or unknown');
    need(`${p}.scamCheck.status`, it?.scamCheck?.status, oneOf('passed', 'caution', 'failed', 'n/a'), 'passed, caution, failed or n/a');
    need(`${p}.nearMiss`, it?.nearMiss, nullOr(isStr), 'text or null');
    if (isStr(it?.currency) && it.currency !== 'CAD' && !String(it?.totalBreakdown ?? '').trim()) {
      errors.push(`${p}.totalBreakdown should explain the conversion and fees for a ${it.currency} price`);
    }
  });

  need('rejected', obj.rejected, Array.isArray, 'a list');
  (Array.isArray(obj.rejected) ? obj.rejected : []).forEach((r, i) => {
    need(`rejected[${i}].name`, r?.name, isStr, 'text');
    need(`rejected[${i}].reason`, r?.reason, isStr, 'text');
    need(`rejected[${i}].total`, r?.total, nullOr(isNum), 'a number or null');
  });

  return { ok: errors.length === 0, errors };
}

const toNumber = (v) => {
  if (typeof v !== 'string') return v;
  const n = Number(v.replace(/[^0-9.]/g, ''));
  return /\d/.test(v) && Number.isFinite(n) ? n : v;
};
const pick = (value, allowed, fallback) => {
  const v = String(value ?? '').toLowerCase().trim();
  return allowed.includes(v) ? v : fallback(v);
};
const placeResult = (v) => (/block|captcha|login|denied/.test(v) ? 'blocked' : /skip|not checked|n\/a/.test(v) ? 'skipped' : /^found|^yes/.test(v) ? 'found' : 'nothing_suitable');

// Tidies small slips a local model makes (a label outside the allowed words, "$199.99" as
// text, a missing optional part) so they don't sink a whole report. Facts are not invented:
// a missing price or link still fails validation or grounding afterwards.
export function normalizeReport(raw) {
  if (!isObj(raw)) return raw;
  const list = (v) => (Array.isArray(v) ? v : []);
  return {
    ...raw,
    verdict: isObj(raw.verdict) ? { item: null, until: null, ...raw.verdict, decision: pick(raw.verdict.decision, ['buy', 'wait'], (v) => (/buy/.test(v) ? 'buy' : 'wait')) } : raw.verdict,
    requirements: list(raw.requirements).map(String),
    preferencesApplied: list(raw.preferencesApplied).map(String),
    notes: list(raw.notes).map(String),
    places: list(raw.places).filter(isObj).map((p) => ({ count: null, note: '', ...p, url: typeof p.url === 'string' ? p.url : '', result: pick(p.result, ['found', 'nothing_suitable', 'skipped', 'blocked'], placeResult) })),
    items: Array.isArray(raw.items) ? raw.items.filter(isObj).map((it) => ({
      ...it,
      condition: it.condition ?? '',
      location: it.location ?? '',
      totalBreakdown: it.totalBreakdown ?? '',
      ifItBreaks: it.ifItBreaks ?? '',
      reviews: it.reviews ?? '',
      currency: it.currency ?? 'CAD',
      price: toNumber(it.price),
      total: toNumber(it.total),
      nearMiss: it.nearMiss ? String(it.nearMiss) : null,
      priceCheck: { note: '', ...(isObj(it.priceCheck) ? it.priceCheck : {}), rating: pick(it.priceCheck?.rating, ['good', 'usual', 'high', 'unknown'], () => 'unknown') },
      scamCheck: { note: '', ...(isObj(it.scamCheck) ? it.scamCheck : {}), status: pick(it.scamCheck?.status, ['passed', 'caution', 'failed', 'n/a'], (v) => (/pass/.test(v) ? 'passed' : /fail/.test(v) ? 'failed' : /caution|warn/.test(v) ? 'caution' : 'n/a')) },
    })) : raw.items,
    rejected: Array.isArray(raw.rejected) ? raw.rejected.filter(isObj).map((r) => ({ site: '', url: '', ...r, total: r.total == null ? null : toNumber(r.total) })) : raw.rejected,
  };
}

// Puts back the unit the request used for a number: on 2026-12-04 a request for 140mm fans came
// back as "140 inch". Only numbers the request gives in one unit (and not the other) are changed,
// and "in" alone is a word, not a unit.
const UNITS = [
  { pattern: '\\s?-?\\s?(?:mm|millimet(?:er|re)s?)\\b', write: (n) => `${n}mm` },
  { pattern: '\\s?-?\\s?(?:inch(?:es)?\\b|in\\.|″|")', write: (n) => `${n} inch` },
];
const numbersWith = (text, unit) => new Set([...String(text ?? '').matchAll(new RegExp(`(?<![\\d.])(\\d+(?:\\.\\d+)?)${unit.pattern}`, 'gi'))].map((m) => m[1]));

export function fixUnits(text, request) {
  let out = String(text ?? '');
  for (const right of UNITS) {
    for (const wrong of UNITS.filter((u) => u !== right)) {
      const given = numbersWith(request, wrong);
      for (const n of numbersWith(request, right)) {
        if (!given.has(n)) out = out.replace(new RegExp(`(?<![\\d.])${n.replace('.', '\\.')}${wrong.pattern}`, 'gi'), right.write(n));
      }
    }
  }
  return out;
}

const TRACKING =/^(utm_.*|ref|ref_|fbclid|tag|_trkparms)$/i;

export function normalizeUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return '';
  }
  u.hash = '';
  for (const key of [...u.searchParams.keys()]) if (TRACKING.test(key)) u.searchParams.delete(key);
  if (u.pathname.length > 1 && u.pathname.endsWith('/')) u.pathname = u.pathname.slice(0, -1);
  return u.href;
}

const SEARCH_PATH = /^\/$|\/search(\/|$)|(^|\/)s$|\/sch\/|\/p\/pl$|\/b-|\/w\/wholesale|\/results/i;

// A search or home page, as opposed to one listing's own page.
export function isSearchPage(url) {
  try {
    return SEARCH_PATH.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

const pathKey = (url) => {
  const u = new URL(url);
  return u.origin + u.pathname.replace(/\/$/, '');
};

// Every page the research window loaded during one search.
export class VisitLedger {
  constructor() {
    this.urls = new Set();
    this.listingPaths = new Set();
  }

  add(url) {
    const n = normalizeUrl(url);
    if (!n) return;
    this.urls.add(n);
    if (!isSearchPage(n)) this.listingPaths.add(pathKey(n));
  }

  // A listing page is identified by its path, so extra parameters on the visit don't matter.
  // A search page only counts with the same search words.
  has(url) {
    const n = normalizeUrl(url);
    if (n === '') return false;
    return this.urls.has(n) || (!isSearchPage(n) && this.listingPaths.has(pathKey(n)));
  }
}

// The most recent search page opened on the site with this name ('' if none).
function searchLinkFor(site, ledger) {
  const squash = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const keys = [squash(site), squash(String(site ?? '').split(' ')[0])].filter((k) => k.length >= 4);
  const match = [...ledger.urls].reverse().find((url) => isSearchPage(url) && keys.some((k) => squash(new URL(url).hostname).includes(k)));
  return match || '';
}

// Listings whose link was never opened are set aside as unverified instead of shown as findings.
// A potential item must link its own listing page; a rejected entry may link the search page it was seen on.
export function groundReport(report, ledger) {
  const visited = (entry) => !!entry?.url && ledger.has(entry.url);
  const ownPage = (entry) => visited(entry) && !isSearchPage(entry.url);
  const items = report.items.filter(ownPage);
  const rejected = report.rejected.filter(visited);
  const unverified = [...report.items.filter((e) => !ownPage(e)), ...report.rejected.filter((e) => !visited(e))];
  // Each place checked links to the search that was really run there.
  // A skipped place gets no fallback link: on 2026-12-04 Best Buy was skipped, but the check step
  // had opened a Best Buy search, so "Best Buy: skipped" linked to it.
  const places = (report.places || []).map((p) => ({ ...p, url: p.url && ledger.has(p.url) ? p.url : p.result === 'skipped' ? '' : searchLinkFor(p.site, ledger) }));
  return {
    report: { ...report, places, items, rejected, verdict: verdictAfter(report, items, (it) => `The pick, ${it.name}, links a page that was never opened, so it's listed under "Unverified".`) },
    unverified,
  };
}

// The verdict once some items were taken out: it follows its item to its new position, and if its
// item is gone it becomes "wait" and says why, instead of "Buy now" over a listing that isn't shown.
function verdictAfter(report, items, whyGone) {
  const v = report.verdict;
  const picked = report.items[(v?.item ?? 0) - 1];
  if (!picked) return { ...v, item: null };
  const at = items.indexOf(picked);
  if (at >= 0) return { ...v, item: at + 1 };
  return { ...v, decision: 'wait', item: null, reason: `${whyGone(picked)} ${items.length ? 'Compare the potential items below.' : 'Nothing else made the list.'}` };
}

const EXAMPLE = {
  verdict: { decision: 'buy', item: 1, reason: 'Why, using the price history.', until: null },
  requirements: ['27 inch', '1440p', 'Budget: $350 total'],
  preferencesApplied: ['Best Buy: store pickup only'],
  places: [{ site: 'Best Buy', result: 'found', count: 2, note: '', url: 'https://www.bestbuy.ca/en-ca/search?search=the+words+you+searched' }, { site: 'Temu', result: 'blocked', count: null, note: 'CAPTCHA', url: '' }],
  items: [{
    name: 'Exact model name', condition: 'New', site: 'Best Buy', location: 'Saskatoon pickup',
    url: 'https://www.bestbuy.ca/the-exact-page-you-opened', price: 329.99, currency: 'CAD', total: 366.29,
    totalBreakdown: '$329.99 + 11% tax, no delivery',
    priceCheck: { rating: 'usual', note: 'CamelCamelCamel: lowest $279 (Nov 2025), typical $330' },
    ifItBreaks: '1-year manufacturer warranty, 30-day return',
    scamCheck: { status: 'n/a', note: '' },
    reviews: '4.6 stars (2,100). Solid stand; some IPS glow.',
    nearMiss: null,
  }],
  rejected: [{ name: 'Exact model name', site: 'Kijiji', url: 'https://www.kijiji.ca/the-exact-page-you-opened', total: 200, reason: 'VA panel, you want IPS' }],
  notes: ['Price match, cashback seen on a page, resale value.'],
};

export const REPORT_FORMAT_INSTRUCTION = `Instead of step 6's Markdown file, reply with only one JSON object in this shape, and nothing else:

${JSON.stringify(EXAMPLE)}

Rules for the JSON:
- Start your reply with the opening { of the JSON. No introduction and no summary before it.
- In "items", "url" is the listing's own page: the address on the "URL:" line after you opened it. An item whose link is a search page, or a page you never opened, is thrown away.
- In "rejected", "url" may be the search page where you saw the item. One entry per item, with its exact name and price.
- "price" and "total" are numbers in Canadian dollars after conversion. "total" is what the user pays in the end.
- "verdict.decision" is "buy" or "wait". "verdict.item" is the position in "items" (1 for the first), or null.
- "priceCheck.rating" is "good", "usual", "high" or "unknown". "scamCheck.status" is "passed", "caution", "failed" or "n/a".
- "places[].result" is "found", "nothing_suitable", "skipped" or "blocked". "places[].url" is the search address you opened on that site, so the user can see the same results. List every site you opened.
- Put near-misses last in "items", with "nearMiss" saying what they miss. Otherwise "nearMiss" is null.
- If you found nothing, return empty "items" with "decision": "wait" and say why in "reason".`;
