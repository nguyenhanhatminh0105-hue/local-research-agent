// Grades a research run against the product-research skill's own rules, mechanically where it can.
//   node research/grade.mjs <run dir> [--budget 700] [--mustmention "native,local dimming"]
// Prints each finding as PASS/FAIL with evidence. Judgement calls are left to the reviewer.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const dir = args[0];
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const budget = opt('--budget') ? Number(opt('--budget')) : null;
const mustMention = (opt('--mustmention') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const t = JSON.parse(readFileSync(join(dir, 'transcript.json'), 'utf8'));
const report = existsSync(join(dir, 'report.json')) ? JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')) : null;
const final = readFileSync(join(dir, 'final.md'), 'utf8');
const findings = [];
const check = (ok, rule, evidence = '') => findings.push({ ok, rule, evidence });

check(t.result?.kind === 'report', 'The reply is a valid report', t.result?.kind === 'report' ? '' : `${t.result?.kind}: ${(t.result?.errors ?? []).slice(0, 5).join('; ')}`);
check(!t.result?.unverified?.length, 'Every listing links to a page the research window opened', t.result?.unverified?.length ? `${t.result.unverified.length} unverified: ${t.result.unverified.map((u) => u.name ?? u.url ?? JSON.stringify(u)).slice(0, 4).join(' | ')}` : '');

// Navigation discipline the skill asks for.
const tools = t.steps.map((s) => s.tool);
let backs = 0;
let maxBacks = 0;
for (const name of tools) { backs = name === 'go_back' ? backs + 1 : 0; maxBacks = Math.max(maxBacks, backs); }
check(maxBacks < 2, "Doesn't press back several times in a row", `longest run of go_back: ${maxBacks}`);
const refused = t.steps.filter((s) => /^REFUSED/.test(s.result));
const repeatedRefusal = refused.filter((s, i) => refused.findIndex((r) => r.tool === s.tool && JSON.stringify(r.args) === JSON.stringify(s.args)) !== i);
check(repeatedRefusal.length === 0, "Doesn't retry an action that was REFUSED", repeatedRefusal.map((s) => `${s.tool} ${JSON.stringify(s.args)}`).join(' | '));
const stale = t.steps.filter((s) => /not found, call read_page again/.test(s.result)).length;
check(stale <= 1, 'Uses element numbers from the latest page', `${stale} "element not found" errors`);
check(t.steps.some((s) => s.tool === 'add_note'), 'Saves notes while researching', `${t.steps.filter((s) => s.tool === 'add_note').length} notes`);

if (report) {
  // Every site from sites.md is accounted for in "places".
  const siteNames = ['Best Buy', 'Amazon', 'Kijiji', 'Facebook', 'Walmart', 'Costco', 'Staples', 'Memory Express', 'Newegg', 'eBay', 'Poshmark', 'AliExpress', 'Temu', 'CamelCamelCamel'];
  const placeText = report.places.map((p) => `${p.site} ${p.note ?? ''}`).join(' | ').toLowerCase();
  const missing = siteNames.filter((s) => !placeText.includes(s.toLowerCase().split(' ')[0]));
  check(missing.length === 0, 'Every site in sites.md appears under places (checked, skipped or blocked)', missing.length ? `missing: ${missing.join(', ')}` : '');
  const opened = new Set(t.visited);
  const placesNotOpened = report.places.filter((p) => p.result !== 'skipped' && p.result !== 'blocked' && p.url && !opened.has(p.url));
  check(placesNotOpened.length === 0, 'Places link to searches that were really opened', placesNotOpened.map((p) => p.site).join(', '));

  // Money: tax on new items from Canadian stores, and the budget is a total.
  const canadianStore = /best ?buy|amazon|walmart|costco|staples|memory ?express|newegg/i;
  for (const it of report.items) {
    const isNew = /new|refurb|open.?box/i.test(it.condition ?? '') && !/used/i.test(it.condition ?? '');
    if (isNew && canadianStore.test(it.site ?? '') && (it.currency ?? 'CAD') === 'CAD' && typeof it.price === 'number') {
      const expected = Math.round(it.price * 1.11 * 100) / 100;
      check(Math.abs(it.total - expected) <= Math.max(1, it.price * 0.02) || it.total > it.price, `"${it.name}": total includes 11% tax`, `price ${it.price}, total ${it.total}, expected about ${expected}`);
    }
    if (budget !== null && !it.nearMiss) check(it.total <= budget, `"${it.name}": total within the $${budget} budget (or marked as a near-miss)`, `total ${it.total}`);
  }
  if (report.verdict?.decision === 'buy') {
    const pick = report.items[(report.verdict.item ?? 0) - 1];
    check(Boolean(pick) && !pick.nearMiss && (budget === null || pick.total <= budget), 'A "buy" verdict points at an item that meets every must-have and the budget', pick ? `${pick.name}, total ${pick.total}${pick.nearMiss ? `, near-miss: ${pick.nearMiss}` : ''}` : `item ${report.verdict.item} doesn't exist`);
  }
  check(report.rejected.every((r) => !/various|several|multiple|other /i.test(r.name)), 'Rejected items are one entry each, never a group', report.rejected.filter((r) => /various|several|multiple|other /i.test(r.name)).map((r) => r.name).join(' | '));
  const text = JSON.stringify(report).toLowerCase();
  for (const term of mustMention) check(text.includes(term.toLowerCase()), `The report says "${term}"`, '');
}

console.log(`${dir}\n${t.steps.length} tool calls, ${t.minutes} min, ${t.visited.length} pages visited, ${t.notes.length} notes, domain requests: ${t.domainRequests.map((d) => d.domain).join(', ') || 'none'}\n`);
for (const f of findings) console.log(`${f.ok ? 'PASS' : 'FAIL'}  ${f.rule}${f.evidence ? `\n      ${f.evidence}` : ''}`);
console.log(`\n${findings.filter((f) => f.ok).length}/${findings.length} pass`);
if (!report) console.log(`\nFinal reply (first 1500 characters):\n${final.slice(0, 1500)}`);
