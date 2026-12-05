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
  // Canadian computer stores, added 2026-12-04 at the user's request ("don't spare any website if it works").
  { domain: 'canadacomputers.com' },
  { domain: 'vuugo.com' },
  { domain: 'pc-canada.com' },
  { domain: 'mikescomputershop.com' },
  // Job boards, for the job-hunt skill: reading postings only. Applying is blocked below, and
  // the apply hosts (smartapply.indeed.com, company career sites) are not on this list.
  { domain: 'ca.indeed.com' },
  { domain: 'linkedin.com', pathPrefix: '/jobs' },
  { domain: 'jobbank.gc.ca' },
  { domain: 'interninsider.me', pathPrefix: '/internships' },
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

// Research runs in private windows, signed out, so stores can't tie searches to the user.
// These sites don't work signed out, so they open in a normal window with the user's sign-in.
// Reddit shows a "verify you're human" check in private windows (2026-11-29); added 2026-12-04 at the
// user's request ("I do have a reddit account"). Account actions are blocked by ACCOUNT_CLICK below.
export const SIGN_IN_DOMAINS = ['facebook.com', 'reddit.com'];

export function needsSignIn(url) {
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return SIGN_IN_DOMAINS.some((d) => hostMatches(host, d));
}

const BLOCKED_CLICK = /\b(buy( it)? now|place (your )?order|(proceed to )?check ?out|add to (cart|bag|basket)|(place )?bid|make (an )?offer|message( seller)?|send|contact seller|chat( with)?|apply(?! filters?\b)|submit( your)? application)\b/i;

// Account actions on signed-in sites (Facebook, Reddit): research reads, it never acts as the user.
// "comments" links stay allowed (that's how a Reddit post opens); "add a comment" and "reply" don't.
const ACCOUNT_CLICK = /\b(up ?vote|down ?vote|join|leave|follow|unfollow|subscribe|reply|add a comment|award|give award|report|block user|share)\b/i;

export function clickVerdict(d) {
  const label = d.label || '';
  const m = label.match(BLOCKED_CLICK);
  if (m) return { allowed: false, reason: `blocked purchase, contact or apply button "${label.slice(0, 60)}"` };
  if (ACCOUNT_CLICK.test(label)) return { allowed: false, reason: `blocked account action "${label.slice(0, 60)}"` };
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
// Bot protection (Akamai "Access Denied", Cloudflare "Just a moment..."): judged by the page
// title, or by wording no product page uses, so ordinary pages aren't caught.
const DENIED_TITLE = /^\s*(access denied|just a moment\.{0,3}|attention required!?)\s*(\||$)/i;
const DENIED_TEXT = /you don'?t have permission to access .* on this server|performing security verification|uses a security service to protect against malicious bots|checking if the site connection is secure/i;

export function detectWall({ url = '', title = '', text = '' }) {
  const head = `${title}\n${text.slice(0, 3000)}`;
  if (CAPTCHA_URL.test(url) || CAPTCHA_TEXT.test(head)) return 'captcha';
  if (LOGIN_URL.test(url) || LOGIN_TEXT.test(head)) return 'login';
  if (DENIED_TITLE.test(title) || DENIED_TEXT.test(head)) return 'access denied';
  return null;
}
