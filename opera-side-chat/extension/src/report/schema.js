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

const TRACKING = /^(utm_.*|ref|ref_|fbclid|tag|_trkparms)$/i;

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

// Every page the research window loaded during one search.
export class VisitLedger {
  constructor() {
    this.urls = new Set();
  }

  add(url) {
    const n = normalizeUrl(url);
    if (n) this.urls.add(n);
  }

  has(url) {
    const n = normalizeUrl(url);
    return n !== '' && this.urls.has(n);
  }
}

// Listings whose link was never opened are set aside as unverified instead of shown as findings.
export function groundReport(report, ledger) {
  const visited = (entry) => !!entry?.url && ledger.has(entry.url);
  const items = report.items.filter(visited);
  const rejected = report.rejected.filter(visited);
  const unverified = [...report.items, ...report.rejected].filter((e) => !visited(e));
  const picked = report.items[(report.verdict?.item ?? 0) - 1];
  const at = picked ? items.indexOf(picked) : -1;
  return {
    report: { ...report, items, rejected, verdict: { ...report.verdict, item: at >= 0 ? at + 1 : null } },
    unverified,
  };
}

const EXAMPLE = {
  verdict: { decision: 'buy', item: 1, reason: 'Why, using the price history.', until: null },
  requirements: ['27 inch', '1440p', 'Budget: $350 total'],
  preferencesApplied: ['Best Buy: store pickup only'],
  places: [{ site: 'Best Buy', result: 'found', count: 2, note: '' }, { site: 'Temu', result: 'blocked', count: null, note: 'CAPTCHA' }],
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
- "url" is the exact address of the listing page you opened with open_page. Listings without one are thrown away.
- "price" and "total" are numbers in Canadian dollars after conversion. "total" is what the user pays in the end.
- "verdict.decision" is "buy" or "wait". "verdict.item" is the position in "items" (1 for the first), or null.
- "priceCheck.rating" is "good", "usual", "high" or "unknown". "scamCheck.status" is "passed", "caution", "failed" or "n/a".
- "places[].result" is "found", "nothing_suitable", "skipped" or "blocked".
- Put near-misses last in "items", with "nearMiss" saying what they miss. Otherwise "nearMiss" is null.
- If you found nothing, return empty "items" with "decision": "wait" and say why in "reason".`;
