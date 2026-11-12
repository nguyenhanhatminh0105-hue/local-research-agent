// Safety rules for the research browser. Pure functions: the tool executor asks
// these before every browser action, so they hold even if the model ignores its instructions.

export const ALLOW_RULES = [
  { domain: 'bestbuy.ca' },
  { domain: 'amazon.ca' },
  { domain: 'facebook.com', pathPrefix: '/marketplace' },
  { domain: 'kijiji.ca' },
  { domain: 'poshmark.ca' },
  { domain: 'aliexpress.com' },
  { domain: 'temu.com' },
  { domain: 'ebay.ca' },
  { domain: 'ebay.com', pathPrefix: '/itm/' },
  { domain: 'walmart.ca' },
  { domain: 'costco.ca' },
  { domain: 'staples.ca' },
  { domain: 'ca.camelcamelcamel.com' },
  { domain: 'reddit.com' },
  { domain: 'rtings.com' },
  { domain: 'youtube.com' },
  { domain: 'memoryexpress.com' },
  { domain: 'newegg.ca' },
];

const hostMatches = (host, domain) => host === domain || host.endsWith('.' + domain);

export function isAllowedUrl(url, extraDomains = []) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  for (const rule of ALLOW_RULES) {
    if (!hostMatches(host, rule.domain)) continue;
    if (!rule.pathPrefix || u.pathname.startsWith(rule.pathPrefix)) return true;
  }
  return extraDomains.some((d) => hostMatches(host, String(d).toLowerCase()));
}

const BLOCKED_CLICK = /\b(buy( it)? now|place (your )?order|(proceed to )?check ?out|add to (cart|bag|basket)|(place )?bid|make (an )?offer|message( seller)?|send|contact seller|chat( with)?)\b/i;

export function clickVerdict(d) {
  const label = d.label || '';
  const m = label.match(BLOCKED_CLICK);
  if (m) return { allowed: false, reason: `blocked purchase or contact button "${label.slice(0, 60)}"` };
  const isSubmit = d.type === 'submit' || d.type === 'image';
  if (isSubmit && d.inForm && !d.formIsSearch) return { allowed: false, reason: 'submitting a form that is not a search form' };
  return { allowed: true };
}

const SEARCH_SIGNAL = /search|query|keyword|^q$/i;
const SENSITIVE_NAME = /address|postal|zip|phone|card|cvv|message/i;
const SENSITIVE_TYPES = new Set(['password', 'email', 'tel', 'number']);

export function typeVerdict(d) {
  if (d.tag === 'textarea') return { allowed: false, reason: 'typing into message boxes is not allowed' };
  if (SENSITIVE_TYPES.has(d.type)) return { allowed: false, reason: `typing into ${d.type} fields is not allowed` };
  const ac = (d.autocomplete || '').toLowerCase();
  if (ac.startsWith('cc-') || /address|postal|tel/.test(ac)) return { allowed: false, reason: 'typing into payment or address fields is not allowed' };
  if (SENSITIVE_NAME.test(d.name || '') || SENSITIVE_NAME.test(d.id || '')) return { allowed: false, reason: 'typing into personal-detail fields is not allowed' };
  const isSearch = d.type === 'search' || d.role === 'searchbox' || d.formIsSearch
    || [d.name, d.id, d.placeholder, d.label].some((s) => SEARCH_SIGNAL.test(s || ''));
  if (!isSearch) return { allowed: false, reason: 'typing is only allowed into search boxes' };
  return { allowed: true };
}

const CAPTCHA_URL = /captcha|challenge/i;
const CAPTCHA_TEXT = /captcha|verify (that )?you('| a)re (a )?human|are you a robot|unusual traffic|blocked by network security|press (&|and) hold/i;
const LOGIN_URL = /\/ap\/signin|\/login|\/signin/i;
const LOGIN_TEXT = /log ?in to continue|sign ?in to continue/i;

export function detectWall({ url = '', title = '', text = '' }) {
  const head = `${title}\n${text.slice(0, 3000)}`;
  if (CAPTCHA_URL.test(url) || CAPTCHA_TEXT.test(head)) return 'captcha';
  if (LOGIN_URL.test(url) || LOGIN_TEXT.test(head)) return 'login';
  return null;
}
