import { extractJson, validateReport, normalizeUrl, VisitLedger, groundReport, REPORT_FORMAT_INSTRUCTION } from '../../extension/src/report/schema.js';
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

test('a verdict pointing at an unverified item is cleared', () => {
  const ledger = new VisitLedger();
  const { report: grounded } = groundReport(report(), ledger);
  expect(grounded.items).toEqual([]);
  expect(grounded.verdict.item).toBe(null);
});

test('the format instruction replaces step 6 and shows the shape', () => {
  expect(REPORT_FORMAT_INSTRUCTION).toContain("Instead of step 6's Markdown file");
  const example = extractJson(REPORT_FORMAT_INSTRUCTION);
  expect(validateReport(example)).toEqual({ ok: true, errors: [] });
});
