// One short plain-text progress line per tool call. Kept apart from render.js (which loads the
// HTML sanitizer) so the background service worker can use it too.

const hostOf = (url) => {
  try {
    return new URL(url).hostname;
  } catch {
    return 'a page';
  }
};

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
