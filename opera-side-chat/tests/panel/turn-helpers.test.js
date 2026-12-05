import { toApiMessages, readReport, splitResearchRequests } from '../../extension/src/panel/turn-helpers.js';
import { VisitLedger } from '../../extension/src/report/schema.js';
import { item, report } from '../report/fixtures.js';

const img = (url) => ({ type: 'image_url', image_url: { url } });

test('plain messages pass straight through', () => {
  expect(toApiMessages([{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello', reasoning: 'hm' }])).toEqual([
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: 'hello' },
  ]);
});

test('images are attached as image parts', () => {
  const [m] = toApiMessages([{ role: 'user', content: 'what is this', attachments: [{ kind: 'image', dataUrl: 'data:a' }] }]);
  expect(m.content).toEqual([{ type: 'text', text: 'what is this' }, img('data:a')]);
});

test('video frames are sent in order with their times', () => {
  const [m] = toApiMessages([{ role: 'user', content: 'what happened', attachments: [{ kind: 'frames', name: 'tab recording', frames: [{ t: 0.5, dataUrl: 'data:f1' }, { t: 1.5, dataUrl: 'data:f2' }] }] }]);
  expect(m.content[0].text).toContain('2 frames from a tab recording');
  expect(m.content[0].text).toContain('0.5, 1.5');
  expect(m.content.slice(1)).toEqual([img('data:f1'), img('data:f2')]);
});

test('page text is added to the message', () => {
  const [m] = toApiMessages([{ role: 'user', content: 'summarise', attachments: [{ kind: 'page', title: 'News', url: 'https://example.com/a', text: 'Body text' }] }]);
  expect(m.content).toContain('summarise');
  expect(m.content).toContain('Title: News');
  expect(m.content).toContain('https://example.com/a');
  expect(m.content).toContain('Body text');
});

test('an image sent with no words still gets a text part', () => {
  const [m] = toApiMessages([{ role: 'user', content: '', attachments: [{ kind: 'image', dataUrl: 'data:a' }] }]);
  expect(m.content[0].text.length).toBeGreaterThan(0);
});

test('empty assistant messages and hidden messages are left out', () => {
  expect(toApiMessages([{ role: 'assistant', content: '' }, { role: 'user', content: 'x', meta: { hidden: true } }])).toEqual([]);
});

const ledgerWith = (...urls) => { const l = new VisitLedger(); urls.forEach((u) => l.add(u)); return l; };

test('an ordinary answer is text', () => {
  expect(readReport('What is your budget?', new VisitLedger())).toEqual({ kind: 'text' });
});

test('a valid report is grounded against visited pages', () => {
  const r = report({ items: [item(), item({ name: 'Invented', url: 'https://www.amazon.ca/dp/NOPE' })] });
  const got = readReport('```json\n' + JSON.stringify(r) + '\n```', ledgerWith(r.items[0].url, r.rejected[0].url));
  expect(got.kind).toBe('report');
  expect(got.report.items.map((i) => i.name)).toEqual(['LG 27GR75Q']);
  expect(got.unverified.map((i) => i.name)).toEqual(['Invented']);
});

test('optional sections may be left out by the model', () => {
  const r = report();
  delete r.notes;
  delete r.preferencesApplied;
  const got = readReport(JSON.stringify(r), ledgerWith(r.items[0].url));
  expect(got.kind).toBe('report');
  expect(got.report.notes).toEqual([]);
});

test('a malformed report is reported as broken with reasons, never thrown', () => {
  const bad = JSON.stringify({ verdict: { decision: 'buy' }, items: [{ name: 'x', total: 'cheap' }] });
  const got = readReport(bad, new VisitLedger());
  expect(got.kind).toBe('broken');
  expect(got.errors.join(' ')).toContain('items[0].total');
});

test('a report cut off mid-way is broken', () => {
  const cut = JSON.stringify(report()).slice(0, 200);
  expect(readReport(cut, new VisitLedger()).kind).toBe('broken');
});

test('a report cut off after some introductory prose is broken, not shown as an answer', () => {
  const cut = 'I have all the information I need. Let me provide the JSON report:\n\n' + JSON.stringify(report()).slice(0, 120);
  expect(cut).not.toContain('"items"');
  expect(readReport(cut, new VisitLedger()).kind).toBe('broken');
});

test('a complete report after introductory prose is still read', () => {
  const r = report();
  const got = readReport('Summary of findings: two good options.\n\n' + JSON.stringify(r), ledgerWith(r.items[0].url));
  expect(got.kind).toBe('report');
});

test('several research requests in one message become separate requests, in order', () => {
  const text = '@product-research A gaming CPU, budget $500.\n@product-research HAVN HS 420 VGPU case, budget $388.49.';
  expect(splitResearchRequests(text, 'product-research')).toEqual(['@product-research A gaming CPU, budget $500.', '@product-research HAVN HS 420 VGPU case, budget $388.49.']);
});

test('a message with one research request, or none, stays whole', () => {
  expect(splitResearchRequests('@product-research 27 inch monitor under $350', 'product-research')).toEqual(['@product-research 27 inch monitor under $350']);
  expect(splitResearchRequests('what does @product-research do?', 'product-research')).toEqual(['what does @product-research do?']);
  expect(splitResearchRequests('hello', 'product-research')).toEqual(['hello']);
});

test('a second mention inside a sentence still starts a new request; email-like text does not', () => {
  expect(splitResearchRequests('@product-research ssd 1tb then @product-research 27 monitor', 'product-research')).toEqual(['@product-research ssd 1tb then', '@product-research 27 monitor']);
  expect(splitResearchRequests('@product-research mail me@product-research.ca a list', 'product-research')).toEqual(['@product-research mail me@product-research.ca a list']);
});

test('a staged search shows its own record of places and fixes units the report changed', () => {
  // 2026-12-04: the model's places list gave skipped stores links and reasons of its own, and its
  // requirements said "140 inch" for a 140 mm fan.
  const r = report({ requirements: ['140 inch', '11 fans'], places: [{ site: 'Best Buy', result: 'skipped', note: 'user-specified skip', url: 'https://www.bestbuy.ca/en-ca/search?search=x' }] });
  const places = [{ site: 'Best Buy', url: '', result: 'skipped', count: null, note: 'the user said to skip it' }, { site: 'Reddit r/CanadianHardwareSwap (trades)', url: 'https://www.reddit.com/r/CanadianHardwareSwap/search/?q=lian+li+fan&restrict_sr=1&sort=new', result: 'nothing_suitable', count: 0, note: 'only 120 mm' }];
  const got = readReport(JSON.stringify(r), ledgerWith(r.items[0].url, places[1].url, 'https://www.bestbuy.ca/en-ca/search?search=x'), { places, request: 'Lian Li 140mm wireless fans' });
  expect(got.report.places).toEqual([{ site: 'Best Buy', url: '', result: 'skipped', count: null, note: 'the user said to skip it' }, places[1]]);
  expect(got.report.requirements).toEqual(['140mm', '11 fans']);
});
