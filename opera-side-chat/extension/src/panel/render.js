// Turns model output into safe HTML for the panel. Everything the model wrote is treated
// as untrusted: it is escaped or sanitized before it reaches the page.

import { marked } from '../../vendor/marked.esm.js';
import DOMPurify from '../../vendor/purify.es.mjs';

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.hasAttribute('href')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

const sanitize = (html) => DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });

export function renderMarkdown(text) {
  return sanitize(marked.parse(String(text ?? ''), { breaks: true, gfm: true }));
}

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (url) => (/^https?:\/\//i.test(String(url ?? '')) ? String(url) : '');

const money = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' });
export function formatMoney(n) {
  return typeof n === 'number' && Number.isFinite(n) ? money.format(n).replace(/^CA/, '') : 'unknown';
}

const PRICE_LABEL = { good: 'Good price', usual: 'Usual price', high: 'High price', unknown: 'Price history unknown' };
const SCAM_LABEL = { passed: 'Scam check passed', caution: 'Scam check: caution', failed: 'Scam check failed', 'n/a': '' };
const PLACE_LABEL = { found: 'found', nothing_suitable: 'nothing suitable', skipped: 'skipped', blocked: 'blocked' };

// Sites skipped for the same reason, with no search to link, share one line: on 2026-12-04 a
// Reddit-only search listed 23 skipped sites, one per line, around the one place it searched.
function groupPlaces(places = []) {
  const groups = new Map();
  const out = [];
  for (const p of places) {
    if (p.result !== 'skipped' || safeUrl(p.url)) {
      out.push({ place: p });
      continue;
    }
    const note = p.note || '';
    if (!groups.has(note)) {
      groups.set(note, { note, sites: [] });
      out.push(groups.get(note));
    }
    groups.get(note).sites.push(p);
  }
  return out.map((e) => (e.sites?.length === 1 ? { place: e.sites[0] } : e));
}
const skippedLine = (g) => `Skipped${g.note ? ` (${g.note})` : ''}: ${g.sites.map((p) => p.site).join(', ')}`;

function link(url, label) {
  const href = safeUrl(url);
  return href ? `<a href="${esc(href)}">${esc(label)}</a>` : esc(label);
}

function itemCard(it, rank) {
  const scam = SCAM_LABEL[it.scamCheck?.status] ?? '';
  const row = (label, value, cls = '') => (value ? `<div class="r-row ${cls}"><span class="r-key">${label}</span><span>${value}</span></div>` : '');
  return `<div class="r-card${it.nearMiss ? ' r-near' : ''}">
    <div class="r-head"><span class="r-rank">${rank}</span><span class="r-name">${link(it.url, it.name)}</span><span class="r-total">${formatMoney(it.total)}</span></div>
    ${it.nearMiss ? `<div class="r-miss">Near-miss: ${esc(it.nearMiss)}</div>` : ''}
    <div class="r-sub">${esc(it.condition)} · ${esc(it.site)}${it.location ? ` · ${esc(it.location)}` : ''}</div>
    ${row('Total', esc(it.totalBreakdown))}
    ${row('Price', `<b class="p-${esc(it.priceCheck?.rating)}">${esc(PRICE_LABEL[it.priceCheck?.rating] ?? '')}</b>${it.priceCheck?.note ? ` · ${esc(it.priceCheck.note)}` : ''}`)}
    ${row('If it breaks', esc(it.ifItBreaks))}
    ${row('Seller', scam ? `<b class="s-${esc(String(it.scamCheck.status).replace('/', ''))}">${esc(scam)}</b>${it.scamCheck.note ? ` · ${esc(it.scamCheck.note)}` : ''}` : '')}
    ${row('Reviews', esc(it.reviews))}
  </div>`;
}

export function renderReport(report, unverified = []) {
  const v = report.verdict || {};
  const picked = report.items[(v.item ?? 0) - 1];
  const headline = v.decision === 'buy' ? `Buy now${picked ? `: ${esc(picked.name)}` : ''}` : `Wait${v.until ? ` until ${esc(v.until)}` : ''}`;
  const items = report.items.length
    ? report.items.map((it, i) => itemCard(it, i + 1)).join('')
    : '<p class="r-empty">No listings made the list.</p>';
  const rejected = report.rejected.length
    ? `<h4>Didn't make the list</h4><ul class="r-list">${report.rejected.map((r) => `<li>${link(r.url, r.name)} <span class="r-dim">${esc(r.site)}${r.total != null ? ` · ${formatMoney(r.total)}` : ''}</span><br><span class="r-why">${esc(r.reason)}</span></li>`).join('')}</ul>`
    : '';
  const unverifiedHtml = unverified.length
    ? `<h4>Unverified (not ranked)</h4><p class="r-dim">These had no link to a page that was actually opened, so they may be wrong.</p><ul class="r-list">${unverified.map((u) => `<li>${esc(u.name)} <span class="r-dim">${esc(u.site)}</span></li>`).join('')}</ul>`
    : '';
  const places = (report.places || []).length
    ? `<h4>Places checked</h4><ul class="r-list r-places">${groupPlaces(report.places).map(({ place: p, ...g }) => (p
      ? `<li class="pl-${esc(p.result)}">${link(p.url, p.site)}: ${esc(PLACE_LABEL[p.result] ?? p.result)}${p.count != null ? ` (${esc(p.count)})` : ''}${p.note ? ` · ${esc(p.note)}` : ''}</li>`
      : `<li class="pl-skipped">${esc(skippedLine(g))}</li>`)).join('')}</ul>`
    : '';
  const notes = (report.notes || []).length ? `<h4>Notes</h4><ul class="r-list">${report.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '';
  return sanitize(`<div class="report">
    <div class="r-verdict v-${esc(v.decision)}"><div class="r-headline">${headline}</div><div>${esc(v.reason)}</div></div>
    <h4>Potential items</h4>${items}${rejected}${unverifiedHtml}${places}${notes}
  </div>`);
}

const cell = (value) => String(value ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();

export function reportToMarkdown(report, unverified = []) {
  const v = report.verdict || {};
  const picked = report.items[(v.item ?? 0) - 1];
  const lines = [
    `## Verdict: ${v.decision === 'buy' ? `Buy now${picked ? `: ${picked.name}` : ''}` : `Wait${v.until ? ` until ${v.until}` : ''}`}`,
    v.reason || '',
    '',
    '## What you\'re looking for',
    ...(report.requirements || []).map((r) => `- ${r}`),
    '',
    '## Potential items',
    '| # | Item | Where | Total to you | Good price? | If it breaks | Scam check | Quality and reviews |',
    '|---|---|---|---|---|---|---|---|',
    ...report.items.map((it, i) => `| ${i + 1} | ${cell(`${it.nearMiss ? `Near-miss: misses ${it.nearMiss}. ` : ''}${it.name}, ${it.condition}`)} | [${cell(`${it.site}, ${it.location}`)}](${safeUrl(it.url)}) | ${formatMoney(it.total)} (${cell(it.totalBreakdown)}) | ${cell(`${it.priceCheck?.rating}: ${it.priceCheck?.note}`)} | ${cell(it.ifItBreaks)} | ${cell(`${it.scamCheck?.status}${it.scamCheck?.note ? `: ${it.scamCheck.note}` : ''}`)} | ${cell(it.reviews)} |`),
    '',
    "## Didn't make the list",
    '| Item | Where | Total | Why it\'s out |',
    '|---|---|---|---|',
    ...report.rejected.map((r) => `| ${cell(r.name)} | [${cell(r.site)}](${safeUrl(r.url)}) | ${formatMoney(r.total)} | ${cell(r.reason)} |`),
  ];
  if (unverified.length) lines.push('', '## Unverified (not ranked)', ...unverified.map((u) => `- ${u.name} (${u.site})`));
  if (report.places?.length) lines.push('', '## Places checked', ...groupPlaces(report.places).map(({ place: p, ...g }) => (p
    ? `- ${safeUrl(p.url) ? `[${p.site}](${safeUrl(p.url)})` : p.site}: ${PLACE_LABEL[p.result] ?? p.result}${p.note ? ` (${p.note})` : ''}`
    : `- ${skippedLine(g)}`)));
  if (report.notes?.length) lines.push('', '## Notes', ...report.notes.map((n) => `- ${n}`));
  return lines.join('\n') + '\n';
}

const hostOf = (url) => {
  try {
    return new URL(url).hostname;
  } catch {
    return 'a page';
  }
};

// One short plain-text progress line per tool call.
export function renderToolEvent({ name, args = {}, result = { text: '' } }) {
  const text = result.text || '';
  if (text.startsWith('REFUSED:')) return `Refused: ${text.slice(8).trim().split('. ')[0].replace(/\.$/, '')}`;
  const blocked = text.match(/^BLOCKED: (\w+) on ([^\s.]+(?:\.[^\s.]+)*)/);
  if (blocked) return `Blocked by a ${blocked[1] === 'captcha' ? 'CAPTCHA' : 'login page'} on ${blocked[2]}`;
  if (text.startsWith('ERROR:')) return `Problem: ${text.slice(6).trim()}`;
  switch (name) {
    case 'open_page': return `Opened ${hostOf(args.url)}`;
    case 'read_page': return 'Read the page';
    case 'click': return `Clicked element ${args.n}`;
    case 'type': return `Searching for "${args.text}"`;
    case 'press_enter': return 'Ran the search';
    case 'scroll': return `Scrolled ${args.direction === 'up' ? 'up' : 'down'}`;
    case 'go_back': return 'Went back';
    case 'screenshot': return 'Took a screenshot';
    case 'wait': return 'Waited for the page';
    case 'use_skill': return `Loaded the ${args.name} skill`;
    case 'read_skill_file': return `Read ${args.path}`;
    case 'request_domain': return `Approved ${args.domain}`;
    case 'save_preference': return `Saved a preference: ${args.line}`;
    case 'add_note': return `Noted: ${args.note?.title || args.note?.name || args.note?.model || 'a listing'}`;
    case 'get_notes': return 'Reviewed the notes';
    default: return name;
  }
}

// The message watch mode posts when something changed (Markdown).
export function renderWatchUpdate(diff) {
  const lines = ['**Watch update**', ''];
  for (const it of diff.newItems) lines.push(`- **NEW** [${it.name}](${safeUrl(it.url)}) at ${it.site}: ${formatMoney(it.total)}`);
  for (const c of diff.priceChanges) lines.push(`- [${c.name}](${safeUrl(c.url)}): was ${formatMoney(c.was)}, now ${formatMoney(c.now)}`);
  for (const it of diff.gone) lines.push(`- **GONE** ${it.name} (${it.site})`);
  return lines.join('\n');
}
