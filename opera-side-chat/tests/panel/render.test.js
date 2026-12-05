// @vitest-environment jsdom
import { renderMarkdown, formatMoney, renderReport, reportToMarkdown, renderToolEvent, renderWatchUpdate } from '../../extension/src/panel/render.js';
import { item, report } from '../report/fixtures.js';

test('formatMoney', () => {
  expect(formatMoney(1299.99)).toBe('$1,299.99');
  expect(formatMoney(180)).toBe('$180.00');
  expect(formatMoney(null)).toBe('unknown');
});

test('renderMarkdown renders formatting and strips scripts', () => {
  const html = renderMarkdown('<img src=x onerror=alert(1)>**hi** <script>alert(2)</script>');
  expect(html).toContain('<strong>hi</strong>');
  expect(html).not.toContain('onerror');
  expect(html).not.toContain('<script');
});

test('links in answers open in a new tab safely', () => {
  const html = renderMarkdown('[shop](https://www.bestbuy.ca/x)');
  expect(html).toContain('target="_blank"');
  expect(html).toContain('rel="noopener noreferrer"');
});

test('renderReport shows the verdict, items, totals, rejected reasons and places', () => {
  const html = renderReport(report(), []);
  expect(html).toContain('Good price today');
  expect(html).toContain('LG 27GR75Q');
  expect(html).toContain('$366.29');
  expect(html).toContain('$329.99 + 11% tax');
  expect(html).toContain('VA panel');
  expect(html).toContain('Best Buy');
  expect(html).toContain('href="https://www.bestbuy.ca/en-ca/product/123"');
  expect(html).not.toContain('Unverified');
});

test('unverified listings get their own section and are not ranked', () => {
  const html = renderReport(report({ items: [] }), [item({ name: 'Made up monitor' })]);
  expect(html).toContain('Unverified (not ranked)');
  expect(html).toContain('Made up monitor');
});

test('near-misses are marked', () => {
  const html = renderReport(report({ items: [item(), item({ name: 'Dell S2721DGF', url: 'https://www.amazon.ca/dp/1', nearMiss: 'over budget by $38' })] }), []);
  expect(html).toContain('Near-miss: over budget by $38');
});

test('an empty result says so', () => {
  const html = renderReport(report({ items: [], rejected: [], verdict: { decision: 'wait', item: null, reason: 'Nothing suitable found', until: null } }), []);
  expect(html).toContain('Nothing suitable found');
  expect(html).toContain('No listings made the list.');
});

test('text from the model cannot inject HTML into the report', () => {
  const html = renderReport(report({ items: [item({ name: '<img src=x onerror=alert(1)>', url: 'javascript:alert(1)' })] }), []);
  // the name is shown as plain text, never as an element
  expect(html).not.toContain('<img');
  expect(html).toContain('&lt;img');
  expect(html).not.toContain('javascript:');
});

test('reportToMarkdown produces a table that can be saved', () => {
  const md = reportToMarkdown(report(), []);
  expect(md).toContain('## Potential items');
  expect(md).toContain('| 1 | LG 27GR75Q');
  expect(md).toContain("## Didn't make the list");
  expect(md).toContain('VA panel');
});

test('renderToolEvent gives short progress lines', () => {
  expect(renderToolEvent({ name: 'open_page', args: { url: 'https://www.kijiji.ca/b-monitor' }, result: { text: 'URL: ...' } })).toBe('Opened www.kijiji.ca');
  expect(renderToolEvent({ name: 'click', args: { n: 3 }, result: { text: 'REFUSED: blocked purchase or contact button "Add to Cart". This assistant only researches.' } })).toBe('Refused: blocked purchase or contact button "Add to Cart"');
  expect(renderToolEvent({ name: 'open_page', args: { url: 'https://www.amazon.ca/s' }, result: { text: 'BLOCKED: captcha on www.amazon.ca. Stop using this site.' } })).toBe('Blocked by a CAPTCHA on www.amazon.ca');
  expect(renderToolEvent({ name: 'open_page', args: { url: 'https://www.facebook.com/marketplace' }, result: { text: 'BLOCKED: login on www.facebook.com. Stop.' } })).toBe('Blocked by a login page on www.facebook.com');
  expect(renderToolEvent({ name: 'type', args: { n: 2, text: 'monitor' }, result: { text: 'Typed' } })).toBe('Searching for "monitor"');
  expect(renderToolEvent({ name: 'use_skill', args: { name: 'product-research' }, result: { text: 'body' } })).toBe('Loaded the product-research skill');
  expect(renderToolEvent({ name: 'click', args: { n: 999 }, result: { text: 'ERROR: element 999 not found, call read_page again' } })).toBe('Problem: element 999 not found, call read_page again');
});

test('renderWatchUpdate lists new, changed and gone listings', () => {
  const md = renderWatchUpdate({
    newItems: [item({ name: 'ASUS VG27AQ', site: 'Kijiji', total: 180, url: 'https://www.kijiji.ca/v/9' })],
    priceChanges: [{ name: 'Dell S2721DGF', url: 'https://www.amazon.ca/dp/1', was: 349.99, now: 299.99 }],
    gone: [item({ name: 'LG 27GP850' })],
    any: true,
  });
  expect(md).toContain('**NEW** [ASUS VG27AQ](https://www.kijiji.ca/v/9)');
  expect(md).toContain('was $349.99, now $299.99');
  expect(md).toContain('**GONE** LG 27GP850');
});

test('places checked link to the search that was run', () => {
  const r = report({ places: [{ site: 'Best Buy', result: 'found', count: 2, note: '', url: 'https://www.bestbuy.ca/en-ca/search?search=1tb+nvme' }, { site: 'Temu', result: 'blocked', count: null, note: 'login', url: '' }] });
  const html = renderReport(r, []);
  expect(html).toContain('<a href="https://www.bestbuy.ca/en-ca/search?search=1tb+nvme"');
  expect(html).toContain('Temu');
  const md = reportToMarkdown(r, []);
  expect(md).toContain('- [Best Buy](https://www.bestbuy.ca/en-ca/search?search=1tb+nvme): found');
  expect(md).toContain('- Temu: blocked');
});

test('sites skipped for the same reason share one line', () => {
  const r = report({ places: [
    { site: 'Best Buy', result: 'skipped', count: null, note: 'the user said to skip it', url: '' },
    { site: 'Amazon', result: 'skipped', count: null, note: 'the user said to skip it', url: '' },
    { site: 'Reddit r/CanadianHardwareSwap (trades)', result: 'nothing_suitable', count: 0, note: 'only 120 mm', url: 'https://www.reddit.com/r/CanadianHardwareSwap/search/?q=lian+li+fan' },
    { site: 'Temu', result: 'skipped', count: null, note: 'new only', url: '' },
  ] });
  const md = reportToMarkdown(r, []);
  expect(md).toContain('- Skipped (the user said to skip it): Best Buy, Amazon');
  expect(md).toContain('- [Reddit r/CanadianHardwareSwap (trades)](https://www.reddit.com/r/CanadianHardwareSwap/search/?q=lian+li+fan): nothing suitable (only 120 mm)');
  expect(md).toContain('- Temu: skipped (new only)');
  expect(md).not.toContain('- Best Buy: skipped');
  const html = renderReport(r, []);
  expect(html).toContain('Skipped (the user said to skip it): Best Buy, Amazon');
  expect(html.match(/<li class="pl-skipped">/g).length).toBe(2);
});
