// Pure helpers for a model turn: saved chat messages -> model input, and model reply -> report.

import { extractJson, validateReport, normalizeReport, groundReport, fixUnits } from '../report/schema.js';

// Saved chat messages -> what the model is sent. Tool steps of earlier turns are not replayed.
export function toApiMessages(stored) {
  const out = [];
  for (const m of stored) {
    if (m.meta?.hidden) continue;
    if (m.role === 'assistant') {
      if (m.content) out.push({ role: 'assistant', content: m.content });
      continue;
    }
    let text = m.content || '';
    const images = [];
    for (const a of m.attachments || []) {
      if (a.kind === 'image') {
        images.push(a.dataUrl);
      } else if (a.kind === 'frames') {
        text += `\n\n[Attached: ${a.frames.length} frames from a ${a.name || 'video'}, in order, taken at these seconds: ${a.frames.map((f) => f.t).join(', ')}]`;
        images.push(...a.frames.map((f) => f.dataUrl));
      } else if (a.kind === 'page') {
        text += `\n\n[Attached: text of the page the user is looking at]\nTitle: ${a.title}\nURL: ${a.url}\n\n${a.text}`;
      }
    }
    out.push({ role: 'user', content: images.length ? [{ type: 'text', text: text || 'See the attached image.' }, ...images.map((url) => ({ type: 'image_url', image_url: { url } }))] : text });
  }
  return out;
}

// "@product-research A ... @product-research B ..." -> one request per mention, so each product gets
// its own staged search and report, one after the other (the planner handles one item at a time).
// A mention only counts at the start or after whitespace; text before the first mention is dropped.
export function splitResearchRequests(text, skill) {
  const mention = new RegExp(`(?:^|\\s)@${skill.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}(?![\\w-])`, 'g');
  const starts = [...text.matchAll(mention)].map((m) => m.index + m[0].length - skill.length - 1);
  if (starts.length < 2) return [text];
  return starts.map((start, i) => text.slice(start, starts[i + 1]).trim());
}

// Reads a research result out of the model's final reply, if that is what it is.
// A staged search passes its own record of the places (the model's copy only added mistakes on
// 2026-12-04: links and reasons for skipped sites) and the request, whose units are put back.
export function readReport(final, ledger, { places, request } = {}) {
  // A report's opening section is enough: a reply that starts one but gets cut off must be
  // flagged, not shown as if it were an ordinary answer.
  const looksLikeReport = /\{\s*"(verdict|items)"\s*:/.test(final);
  if (!looksLikeReport) return { kind: 'text' };
  let parsed;
  try {
    parsed = extractJson(final);
  } catch {
    return { kind: 'broken', errors: ['the result was cut off or not valid JSON'] };
  }
  const normalized = normalizeReport(Array.isArray(places) && parsed && typeof parsed === 'object' ? { ...parsed, places } : parsed);
  const check = validateReport(normalized);
  if (!check.ok) return { kind: 'broken', errors: check.errors };
  if (request) {
    normalized.requirements = normalized.requirements.map((r) => fixUnits(r, request));
    normalized.notes = normalized.notes.map((n) => fixUnits(n, request));
    normalized.verdict = { ...normalized.verdict, reason: fixUnits(normalized.verdict.reason, request) };
  }
  const { report, unverified } = groundReport(normalized, ledger);
  return { kind: 'report', report, unverified };
}
