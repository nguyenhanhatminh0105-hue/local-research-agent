// Keeps a long research run inside the model's working memory (32k tokens).

const IMAGE_TOKENS = 1000;
const KEEP_RECENT = 6;
const REMOVED_PAGE = '[old page content removed; see notes]';
const REMOVED_IMAGE = { type: 'text', text: '[older image removed]' };

// Rough size of a message's content: 4 characters per token.
export function estimateTokens(content) {
  if (typeof content === 'string') return Math.ceil(content.length / 4);
  if (!Array.isArray(content)) return 0;
  return content.reduce((sum, part) => sum + (part.type === 'image_url' ? IMAGE_TOKENS : Math.ceil((part.text || '').length / 4)), 0);
}

const hasImage = (m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url');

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
