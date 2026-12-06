import { extractJson, validateReport, normalizeReport, normalizeUrl, isSearchPage, VisitLedger, groundReport, REPORT_FORMAT_INSTRUCTION, fixUnits } from '../../extension/src/report/schema.js';
import { item, report } from './fixtures.js';

describe('extractJson', () => {
  test('bare JSON', () => expect(extractJson('{"a":1}')).toEqual({ a: 1 }));
  test('fenced JSON', () => expect(extractJson('```json\n{"a":{"b":"}"}}\n```')).toEqual({ a: { b: '}' } }));
  test('JSON with prose around it', () => expect(extractJson('Here is the report:\n{"a":[1,2]}\nHope that helps!')).toEqual({ a: [1, 2] }));
  test('no JSON at all', () => expect(() => extractJson("sorry, I couldn't")).toThrow('No report JSON found'));
  test('cut-off JSON', () => expect(() => extractJson('{"a": {"b": 1')).toThrow('No report JSON found'));
});

describe('validateReport', () => {
  test('a full report passes', () => expect(validateReport(report())).toEqual({ ok: true, errors: [] }));
  test('a wrong type names the field', () => {
    const r = validateReport(report({ items: [item({ total: '366.29' })] }));
    expect(r.ok).toBe(false);
    expect(r.errors.join(' ')).toContain('items[0].total');
  });
  test('a foreign-currency item must explain its total', () => {
    const r = validateReport(report({ items: [item({ currency: 'USD', totalBreakdown: '' })] }));
    expect(r.ok).toBe(false);
    expect(r.errors.join(' ')).toContain('items[0].totalBreakdown');
  });
  test('missing sections are reported, not thrown', () => {
    const r = validateReport({ verdict: { decision: 'maybe' } });
    expect(r.ok).toBe(false);
    expect(r.errors.join(' ')).toContain('verdict.decision');
    expect(r.errors.join(' ')).toContain('items');
  });
  test('not an object', () => expect(validateReport(null).ok).toBe(false));
  test('an empty item list is valid (nothing found)', () => expect(validateReport(report({ items: [], verdict: { decision: 'wait', item: null, reason: 'Nothing suitable', until: null } })).ok).toBe(true));
});

test('normalizeUrl strips tracking, hash and trailing slash', () => {
  expect(normalizeUrl('https://WWW.Amazon.ca/dp/B0X/?tag=abc&utm_source=x#reviews')).toBe('https://www.amazon.ca/dp/B0X');
  expect(normalizeUrl('https://www.kijiji.ca/')).toBe('https://www.kijiji.ca/');
  expect(normalizeUrl('https://www.ebay.ca/itm/1?hash=item1&_trkparms=zz')).toBe('https://www.ebay.ca/itm/1?hash=item1');
  expect(normalizeUrl('nonsense')).toBe('');
});

test('groundReport keeps visited items and sets aside the rest', () => {
  const ledger = new VisitLedger();
  ledger.add('https://www.bestbuy.ca/en-ca/product/123?utm_campaign=x');
  const b = item({ name: 'Made up', url: 'https://www.amazon.ca/dp/NEVERVISITED' });
  const input = report({ items: [item(), b], rejected: [{ name: 'No link', site: 'Temu', url: '', total: null, reason: 'x' }] });
  const { report: grounded, unverified } = groundReport(input, ledger);
  expect(grounded.items.map((i) => i.name)).toEqual(['LG 27GR75Q']);
  expect(grounded.rejected).toEqual([]);
  expect(unverified.map((u) => u.name)).toEqual(['Made up', 'No link']);
  expect(input.items.length).toBe(2);
});

test('a verdict pointing at an unverified item is cleared, and says why', () => {
  const ledger = new VisitLedger();
  const { report: grounded } = groundReport(report(), ledger);
  expect(grounded.items).toEqual([]);
  expect(grounded.verdict.item).toBe(null);
  // "Buy now" with the reason for a listing that isn't shown any more would mislead.
  expect(grounded.verdict.decision).toBe('wait');
  expect(grounded.verdict.reason).toMatch(/^The pick, LG 27GR75Q, .*never opened/);
});

test('the verdict follows its item when an earlier one is set aside', () => {
  const ledger = new VisitLedger();
  ledger.add('https://www.bestbuy.ca/en-ca/product/123');
  const r = report({ items: [item({ name: 'Made up', url: 'https://www.amazon.ca/dp/NOPE' }), item()], verdict: { decision: 'buy', item: 2, reason: 'Good price', until: null } });
  expect(groundReport(r, ledger).report.verdict).toEqual({ decision: 'buy', item: 1, reason: 'Good price', until: null });
});

test('the format instruction replaces step 6 and shows the shape', () => {
  expect(REPORT_FORMAT_INSTRUCTION).toContain("Instead of step 6's Markdown file");
  const example = extractJson(REPORT_FORMAT_INSTRUCTION);
  expect(validateReport(example)).toEqual({ ok: true, errors: [] });
});

describe('normalizeReport forgives small slips but not missing facts', () => {
  test('unknown place results are mapped to the nearest allowed word', () => {
    const r = normalizeReport(report({ places: [
      { site: 'Temu', result: 'blocked_login', count: null, note: '' },
      { site: 'Reddit', result: 'CAPTCHA', count: null, note: '' },
      { site: 'Poshmark', result: 'no results', count: 0, note: '' },
      { site: 'Costco', result: 'not checked', count: null, note: '' },
      { site: 'Amazon', result: 'Found', count: 3, note: '' },
    ] }));
    expect(r.places.map((p) => p.result)).toEqual(['blocked', 'blocked', 'nothing_suitable', 'skipped', 'found']);
    expect(validateReport(r).ok).toBe(true);
  });
  test('prices written as text become numbers', () => {
    const r = normalizeReport(report({ items: [item({ price: '$1,299.99', total: 'CA$1,442.99' })], rejected: [{ name: 'x', site: 'eBay', url: 'https://www.ebay.ca/itm/1', total: '$200', reason: 'r' }] }));
    expect(r.items[0].price).toBe(1299.99);
    expect(r.items[0].total).toBe(1442.99);
    expect(r.rejected[0].total).toBe(200);
  });
  test('missing optional parts get safe defaults', () => {
    const raw = report({ items: [item({ priceCheck: undefined, scamCheck: { status: 'N/A' }, nearMiss: undefined, location: undefined })] });
    delete raw.notes; delete raw.preferencesApplied; delete raw.places;
    const r = normalizeReport(raw);
    expect(r.items[0].priceCheck).toEqual({ rating: 'unknown', note: '' });
    expect(r.items[0].scamCheck.status).toBe('n/a');
    expect(r.items[0].nearMiss).toBe(null);
    expect(validateReport(r).ok).toBe(true);
  });
  test('a price that is not a number at all still fails validation', () => {
    const r = normalizeReport(report({ items: [item({ total: 'cheap' })] }));
    expect(validateReport(r).ok).toBe(false);
  });
  test('the input is not modified, and junk does not throw', () => {
    const raw = report({ places: [{ site: 'A', result: 'weird' }] });
    normalizeReport(raw);
    expect(raw.places[0].result).toBe('weird');
    expect(normalizeReport(null)).toBe(null);
  });
});

describe('matching a cited link to a visited page', () => {
  const visited = (...urls) => { const l = new VisitLedger(); urls.forEach((u) => l.add(u)); return l; };
  test('a listing page matches even when the visit had extra parameters', () => {
    const l = visited('https://www.aliexpress.com/item/1005009553120779.html?aem_p4p_detail=2026&algo_pvid=9438&pdp_npi=6%40dis');
    expect(l.has('https://www.aliexpress.com/item/1005009553120779.html')).toBe(true);
    expect(visited('https://www.facebook.com/marketplace/item/3214571902064454?referral_code=null').has('https://www.facebook.com/marketplace/item/3214571902064454/')).toBe(true);
  });
  test('a different listing on the same site does not match', () => {
    expect(visited('https://www.aliexpress.com/item/111.html?x=1').has('https://www.aliexpress.com/item/222.html')).toBe(false);
  });
  test('search pages only match with the same search words', () => {
    const l = visited('https://www.amazon.ca/s?k=1tb+nvme');
    expect(l.has('https://www.amazon.ca/s?k=1tb+nvme')).toBe(true);
    expect(l.has('https://www.amazon.ca/s?k=rtx+5090')).toBe(false);
  });
  test('isSearchPage tells search pages from listing pages', () => {
    for (const u of ['https://www.amazon.ca/s?k=ssd', 'https://www.bestbuy.ca/en-ca/search?search=ssd', 'https://www.ebay.ca/sch/i.html?_nkw=ssd', 'https://www.newegg.ca/p/pl?d=ssd', 'https://www.kijiji.ca/b-saskatoon/ssd/k0l1700197', 'https://www.facebook.com/marketplace/saskatoon/search?query=ssd', 'https://www.aliexpress.com/w/wholesale-ssd.html', 'https://www.memoryexpress.com/Search/Products?Search=ssd', 'https://www.walmart.ca/'])
      expect(isSearchPage(u), u).toBe(true);
    for (const u of ['https://www.amazon.ca/dp/B0CHGT1KFJ', 'https://www.bestbuy.ca/en-ca/product/samsung-990/17232101', 'https://www.ebay.ca/itm/123456789', 'https://www.newegg.ca/p/N82E16820147860', 'https://www.kijiji.ca/v-system-components/saskatoon/ssd/1701234567', 'https://www.facebook.com/marketplace/item/3214571902064454', 'https://www.aliexpress.com/item/1005009553120779.html', 'https://www.memoryexpress.com/Products/MX00123456'])
      expect(isSearchPage(u), u).toBe(false);
  });
  test('an item that links a search page instead of its own page is unverified', () => {
    const search = 'https://www.facebook.com/marketplace/saskatoon/search?query=1tb+nvme+ssd';
    const { report: grounded, unverified } = groundReport(report({ items: [item({ name: 'Lexar', url: search })], rejected: [] }), visited(search));
    expect(grounded.items).toEqual([]);
    expect(unverified.map((u) => u.name)).toEqual(['Lexar']);
  });
  test('a rejected entry may point at the search page where it was seen', () => {
    const search = 'https://www.newegg.ca/p/pl?d=1tb+nvme';
    const { report: grounded } = groundReport(report({ items: [], rejected: [{ name: 'Team NV5000', site: 'Newegg', url: search, total: 199.99, reason: 'over budget' }] }), visited(search));
    expect(grounded.rejected.length).toBe(1);
  });
});

describe('search links for places checked', () => {
  const ledgerOf = (...urls) => { const l = new VisitLedger(); urls.forEach((u) => l.add(u)); return l; };
  const places = (list) => report({ items: [], rejected: [], places: list.map((p) => ({ result: 'nothing_suitable', count: null, note: '', ...p })) });

  test('a missing search link is filled in from the search page that was opened', () => {
    const l = ledgerOf('https://www.bestbuy.ca/en-ca/search?search=1tb+nvme', 'https://www.facebook.com/marketplace/saskatoon/search?query=1tb+nvme', 'https://www.memoryexpress.com/Search/Products?Search=1tb+nvme', 'https://ca.camelcamelcamel.com/search?sq=1tb+nvme');
    const { report: r } = groundReport(places([{ site: 'Best Buy' }, { site: 'Facebook Marketplace' }, { site: 'Memory Express' }, { site: 'CamelCamelCamel' }]), l);
    expect(r.places.map((p) => p.url)).toEqual([
      'https://www.bestbuy.ca/en-ca/search?search=1tb+nvme',
      'https://www.facebook.com/marketplace/saskatoon/search?query=1tb+nvme',
      'https://www.memoryexpress.com/Search/Products?Search=1tb+nvme',
      'https://ca.camelcamelcamel.com/search?sq=1tb+nvme',
    ]);
  });
  test('the last search on a site wins, and listing pages are not used as the search link', () => {
    const l = ledgerOf('https://www.kijiji.ca/b-saskatoon/1tb-nvme/k0l1700197', 'https://www.kijiji.ca/v-parts/saskatoon/ssd/170999', 'https://www.kijiji.ca/b-saskatoon/nvme-ssd/k0l1700197');
    const { report: r } = groundReport(places([{ site: 'Kijiji' }]), l);
    expect(r.places[0].url).toBe('https://www.kijiji.ca/b-saskatoon/nvme-ssd/k0l1700197');
  });
  test('a link the model gave is kept only if that page was opened', () => {
    const l = ledgerOf('https://www.amazon.ca/s?k=1tb+nvme');
    const { report: r } = groundReport(places([{ site: 'Amazon', url: 'https://www.amazon.ca/s?k=1tb+nvme' }, { site: 'eBay', url: 'https://www.ebay.ca/sch/i.html?_nkw=made+up' }]), l);
    expect(r.places[0].url).toBe('https://www.amazon.ca/s?k=1tb+nvme');
    expect(r.places[1].url).toBe('');
  });
  test('a site that was never opened gets no link', () => {
    const { report: r } = groundReport(places([{ site: 'Temu' }]), ledgerOf('https://www.amazon.ca/s?k=x'));
    expect(r.places[0].url).toBe('');
  });
  test('the format example shows a search link for each place', () => {
    expect(extractJson(REPORT_FORMAT_INSTRUCTION).places[0].url).toMatch(/^https:/);
  });
});

test('fixUnits puts back the unit the request used for a number', () => {
  const request = 'Lian Li 140mm wireless fans for a 27 inch case window';
  expect(fixUnits('140 inch', request)).toBe('140mm');
  expect(fixUnits('140-inch fans, 140 in. wide, 140" fans', request)).toBe('140mm fans, 140mm wide, 140mm fans');
  expect(fixUnits('27mm window', request)).toBe('27 inch window');
  expect(fixUnits('140 in total', request)).toBe('140 in total'); // "in" alone is a word, not a unit
  expect(fixUnits('120 inch', request)).toBe('120 inch'); // a number the request doesn't give is left alone
  expect(fixUnits('140 inch', 'a 140 inch screen and 140mm fans')).toBe('140 inch'); // both units in the request: ambiguous
});

test('a skipped place gets no search link, even if another step opened that site', () => {
  // 2026-12-04: Best Buy was skipped, but the check step had opened a Best Buy search, so the
  // fallback linked "Best Buy: skipped" to it.
  const ledger = new VisitLedger();
  ledger.add('https://www.bestbuy.ca/en-ca/search?search=lian+li+140');
  ledger.add('https://www.newegg.ca/p/pl?d=lian+li+140');
  const { report: grounded } = groundReport(report({ places: [{ site: 'Best Buy', result: 'skipped', count: null, note: 'the user said to skip it', url: '' }, { site: 'Newegg', result: 'nothing_suitable', count: 0, note: '', url: '' }] }), ledger);
  expect(grounded.places.map((p) => [p.site, p.url])).toEqual([['Best Buy', ''], ['Newegg', 'https://www.newegg.ca/p/pl?d=lian+li+140']]);
});
