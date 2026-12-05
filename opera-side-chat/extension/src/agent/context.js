// Keeps a long research run inside the model's working memory (32k tokens).

const IMAGE_TOKENS = 1000;
const KEEP_RECENT = 6;
const REMOVED_PAGE = '[old page content removed; see notes]';
const REMOVED_IMAGE = { type: 'text', text: '[older image removed]' };

// Rough size of a message's content. LM Studio's own counts on 2026-11-27 put research pages at
// 2.8 to 3.2 characters per token (2.8 on French Amazon pages); an older 3.5 under-counted by up
// to 25%, so a "9k" history was really about 11k tokens.
const CHARS_PER_TOKEN = 2.8;
export function estimateTokens(content) {
  if (typeof content === 'string') return Math.ceil(content.length / CHARS_PER_TOKEN);
  if (!Array.isArray(content)) return 0;
  return content.reduce((sum, part) => sum + (part.type === 'image_url' ? IMAGE_TOKENS : Math.ceil((part.text || '').length / CHARS_PER_TOKEN)), 0);
}

const hasImage = (m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url');

// Site agents keep only their newest page whole: every full page before it (a tool reply that
// starts "URL: "), and the change replies that followed those pages, become one line. A shrunk
// line never changes again, so the start of the prompt stays the same from step to step and
// LM Studio can reuse it instead of reading everything again. Other replies are left alone.
const FULL_PAGE = /^URL: /;
const CHANGE_REPLY = /^(?:New on this page|Nothing new on this page) \(([^;)]+)/;
export function shrinkOldPages(messages) {
  const isText = (m) => m.role === 'tool' && typeof m.content === 'string';
  const lastPage = messages.findLastIndex((m) => isText(m) && FULL_PAGE.test(m.content));
  return messages.map((m, i) => {
    if (i >= lastPage || !isText(m)) return m;
    if (FULL_PAGE.test(m.content)) {
      const url = /^URL: (.*)$/m.exec(m.content)[1].trim();
      const title = /^Title: (.*)$/m.exec(m.content)?.[1].trim() ?? '';
      return { ...m, content: `[earlier page: ${url} | ${title}]` };
    }
    const change = CHANGE_REPLY.exec(m.content);
    return change ? { ...m, content: `[earlier update to ${change[1]}]` } : m;
  });
}

// Returns a trimmed copy. The system message, the first user message and the most recent
// messages are always kept whole; tool-call pairs stay in place so the history remains valid.
export function compactMessages(messages, { maxTokens = 18000 } = {}) {
  let size = messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);
  if (size <= maxTokens) return messages;

  const out = [...messages];
  const replace = (i, content) => {
    size += estimateTokens(content) - estimateTokens(out[i].content);
    out[i] = { ...out[i], content };
  };

  const lastWithImage = out.findLastIndex(hasImage);
  for (let i = 0; i < out.length; i++) {
    if (i !== lastWithImage && hasImage(out[i])) replace(i, out[i].content.map((p) => (p.type === 'image_url' ? REMOVED_IMAGE : p)));
  }

  const protectedFrom = out.length - KEEP_RECENT;
  for (let i = 0; i < protectedFrom && size > maxTokens; i++) {
    if (out[i].role === 'tool' && out[i].content !== REMOVED_PAGE) replace(i, REMOVED_PAGE);
  }
  return out;
}
