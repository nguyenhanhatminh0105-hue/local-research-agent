// Functions injected into web pages with chrome.scripting.executeScript({ func, args }).
// Each one must be self-contained: no imports and no outer variables, because only the
// function's own source is sent to the page.

export function extractPageInPage({ maxTokens = 4000, maxElements = 150, maxLabel = 80 } = {}) {
  const budget = maxTokens * 4;
  const MAX_BLOCK = 2000;
  const SKIP = new Set(['NAV', 'HEADER', 'FOOTER', 'ASIDE', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'TEMPLATE', 'IFRAME', 'SELECT', 'OPTION', 'DATALIST']);
  const BLOCK = new Set(['P', 'DIV', 'LI', 'TD', 'TH', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SECTION', 'ARTICLE', 'DT', 'DD', 'BLOCKQUOTE', 'PRE', 'FIGCAPTION', 'LABEL', 'SUMMARY', 'TR', 'UL', 'OL', 'TABLE', 'MAIN', 'BODY', 'FORM']);
  const root = document.querySelector('main, [role=main]') || document.body;
  let truncated = false;

  // 1. Text blocks: group text nodes by their nearest block-level ancestor, in document order.
  const blocks = [];
  const byElement = new Map();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === 1) return SKIP.has(node.tagName.toUpperCase()) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const MAX_NODES = 20000;
  let seen = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (++seen > MAX_NODES) {
      truncated = true;
      break;
    }
    const piece = node.nodeValue.replace(/\s+/g, ' ').trim();
    if (!piece) continue;
    let owner = node.parentElement;
    while (owner && owner !== root && !BLOCK.has(owner.tagName)) owner = owner.parentElement;
    owner ||= root;
    let block = byElement.get(owner);
    if (!block) {
      block = { text: '', heading: /^H[1-6]$/.test(owner.tagName), order: blocks.length };
      byElement.set(owner, block);
      blocks.push(block);
    }
    if (block.text.length < MAX_BLOCK) block.text += (block.text ? ' ' : '') + piece;
    else truncated = true;
  }

  // 2. Score blocks so prices, specs and reviews survive trimming; 3. keep the best, in page order.
  for (const b of blocks) {
    if (b.text.length > MAX_BLOCK) b.text = b.text.slice(0, MAX_BLOCK);
    b.score = (/\$\s?\d|CA\$|US\$/.test(b.text) ? 3 : 0)
      + (/price|total|shipping|rating|review|stars?|spec|warranty|condition|model|sold by|seller/i.test(b.text) ? 2 : 0)
      + (b.heading ? 1 : 0);
  }
  const ranked = [...blocks].sort((a, b) => b.score - a.score || a.order - b.order);
  const kept = [];
  let used = 0;
  for (const b of ranked) {
    if (used + b.text.length + 1 > budget) {
      truncated = true;
      continue;
    }
    kept.push(b);
    used += b.text.length + 1;
  }
  const text = kept.sort((a, b) => a.order - b.order).map((b) => b.text).join('\n');

  // Interactive elements, numbered so the model can say "click 14".
  // Numbers stay with their element for the life of the page, and new elements get the next
  // unused number, so a re-read can send only what's new and an old number never points at a
  // different element. The last number used is kept on <html> while numbered elements remain.
  const numbered = document.querySelectorAll('[data-lsc-n]');
  let next = numbered.length ? Number(document.documentElement.getAttribute('data-lsc-last')) || 0 : 0;
  for (const el of numbered) next = Math.max(next, Number(el.getAttribute('data-lsc-n')) || 0);
  const elements = [];
  const listed = new Set();
  const candidates = document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=link], [role=searchbox]');
  // Main-content elements (listings) come first; menus and footers only fill what room is left.
  const primary = [];
  const secondary = [];
  for (const el of candidates) {
    const isSearch = el.type === 'search' || el.getAttribute('role') === 'searchbox' || el.name === 'q';
    (isSearch || !el.closest('nav, header, footer, aside') ? primary : secondary).push(el);
  }
  for (const el of [...primary, ...secondary]) {
    if (elements.length >= maxElements) {
      truncated = true;
      break;
    }
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility()) continue;
    const label = (el.getAttribute('aria-label') || el.innerText || el.textContent || el.getAttribute('placeholder') || el.value || el.getAttribute('title') || '')
      .replace(/\s+/g, ' ').trim().slice(0, maxLabel);
    const tag = el.tagName.toLowerCase();
    if (!label && tag === 'a') continue;
    const role = el.getAttribute('role');
    const kind = tag === 'a' || role === 'link' ? 'link'
      : tag === 'select' ? 'select'
        : tag === 'input' && !['button', 'submit', 'image', 'reset'].includes(el.type) || tag === 'textarea' || role === 'searchbox' ? 'input'
          : 'button';
    // Repeats add nothing: on 2026-12-05 one "Add to My Favourites" per listing, and a second
    // link to each listing, took about half of a site agent's 60 elements. A link is a repeat
    // when its address was listed already ("#" links count by label), anything else by label.
    if (kind !== 'input') {
      const href = tag === 'a' ? el.getAttribute('href') || '' : '';
      const key = kind === 'link' && href && !/^(#|javascript:)/i.test(href) ? `link ${el.href}` : `${kind} ${label}`;
      if (listed.has(key)) continue;
      listed.add(key);
    }
    let n = Number(el.getAttribute('data-lsc-n'));
    if (!n) {
      n = ++next;
      el.setAttribute('data-lsc-n', String(n));
    }
    elements.push({ n, label, kind });
  }

  document.documentElement.setAttribute('data-lsc-last', String(next));
  elements.sort((a, b) => a.n - b.n);

  return { url: location.href, title: document.title, text, elements, truncated };
}

export function describeElementInPage(n) {
  const el = document.querySelector(`[data-lsc-n="${Number(n)}"]`);
  if (!el) return null;
  const form = el.closest('form');
  const formIsSearch = !!form && (
    form.getAttribute('role') === 'search'
    || !!form.querySelector('input[type=search], [role=searchbox]')
    || /search/i.test(`${form.getAttribute('action') || ''} ${form.id} ${form.getAttribute('name') || ''} ${form.className}`)
    || !!form.closest('[role=search]')
  );
  const tag = el.tagName.toLowerCase();
  return {
    tag,
    type: tag === 'button' ? (form ? el.type || 'submit' : el.getAttribute('type') || '') : (el.getAttribute('type') || (tag === 'input' ? 'text' : '')).toLowerCase(),
    role: el.getAttribute('role') || '',
    label: (el.getAttribute('aria-label') || el.innerText || el.textContent || el.value || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 120),
    name: el.getAttribute('name') || '',
    id: el.id || '',
    placeholder: el.getAttribute('placeholder') || '',
    autocomplete: el.getAttribute('autocomplete') || '',
    inForm: !!form,
    formIsSearch,
  };
}

export function actOnElementInPage(n, action, text) {
  const el = document.querySelector(`[data-lsc-n="${Number(n)}"]`);
  if (!el) return { ok: false, error: `element ${n} not found` };
  try {
    if (action === 'click') {
      el.scrollIntoView?.({ block: 'center' });
      // A new tab would escape the research window, so links open in place.
      (el.closest('a') || el).removeAttribute('target');
      el.click();
    } else if (action === 'type') {
      el.focus();
      // Use the native setter so frameworks that track input values notice the change.
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, text ?? '');
      else el.value = text ?? '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (action === 'enter') {
      el.focus();
      const init = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
      const proceed = el.dispatchEvent(new KeyboardEvent('keydown', init));
      el.dispatchEvent(new KeyboardEvent('keyup', init));
      if (proceed && el.form) {
        if (typeof el.form.requestSubmit === 'function') el.form.requestSubmit();
        else el.form.submit();
      }
    } else {
      return { ok: false, error: `unknown action ${action}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
}
