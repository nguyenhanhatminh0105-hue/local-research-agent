// Pure helpers for a model turn: saved chat messages -> model input, and model reply -> report.

import { extractJson, validateReport, groundReport } from '../report/schema.js';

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

// Reads a research result out of the model's final reply, if that is what it is.
export function readReport(final, ledger) {
  // Either both key sections appear, or the reply opens as JSON with one of them (a cut-off report).
  const looksLikeReport = (/"items"\s*:/.test(final) && /"verdict"\s*:/.test(final))
    || (/^\s*(```(?:json)?\s*)?\{/.test(final) && /"(verdict|items)"\s*:/.test(final));
  if (!looksLikeReport) return { kind: 'text' };
  let parsed;
  try {
    parsed = extractJson(final);
  } catch {
    return { kind: 'broken', errors: ['the result was cut off or not valid JSON'] };
  }
  const check = validateReport(parsed);
  if (!check.ok) return { kind: 'broken', errors: check.errors };
  const normalized = { preferencesApplied: [], notes: [], places: [], ...parsed };
  const { report, unverified } = groundReport(normalized, ledger);
  return { kind: 'report', report, unverified };
}
