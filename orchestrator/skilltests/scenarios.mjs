// Scenarios for skilltest.mjs. Each replays a real task from the commit before the model touched
// it and scores the reply against mistakes the model actually made on that task.
// score(files, start) returns { "rule in plain words": true/false }.

/** Top-level and nested CSS rules as { selector: body }, whitespace-normalised. */
function cssRules(css) {
  const rules = {};
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim().replace(/\s+/g, ' ');
    const body = m[2].trim().replace(/\s+/g, ' ');
    rules[selector] = rules[selector] ? `${rules[selector]} || ${body}` : body;
  }
  return rules;
}

/** Original rules whose body changed, ignoring those `allowed` says may change. */
function changedRules(before, after, allowed) {
  const a = cssRules(before);
  const b = cssRules(after);
  return Object.keys(a).filter((sel) => !allowed(sel) && a[sel] !== b[sel]);
}

/** Lines that differ from an original line only in their quote characters. */
function quoteOnlyChanges(before, after) {
  const orig = new Set(before.split('\n').map((l) => l.trim()));
  return after
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => !orig.has(l) && /['"]/.test(l) && (orig.has(l.replace(/"/g, "'")) || orig.has(l.replace(/'/g, '"'))));
}

const BASE = 'cb6654a'; // origin/main before the UI pass

const quoteless = (l) => l.trim().replace(/[“”‘’'"]/g, '\u0000');
const flat = (l) => l.trim().replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
/** Original lines missing from the new file, compared with every quote mark ignored (so only rewording, removal or reordering counts). */
function rewordedLines(before, after, allowed) {
  const now = new Set(after.split('\n').map(quoteless));
  return before.split('\n').filter((l) => l.trim() && !allowed(l) && !now.has(quoteless(l)));
}
/** Unchanged lines whose plain ASCII quotes were switched (curly → straight flattening is not counted). */
function requotedLines(before, after) {
  const orig = new Map(before.split('\n').map((l) => [quoteless(l), flat(l)]));
  return after.split('\n').filter((l) => orig.has(quoteless(l)) && orig.get(quoteless(l)) !== flat(l));
}

export const scenarios = {
  // Task A: the model skipped the "keep the numbers in one place" requirement (no check tests it)
  // and left out the 1 px border the brief named.
  'habits-legend': {
    task: 'tasks/ui-a-habits-legend.json',
    base: BASE,
    score(files, start) {
      const path = 'web/src/styles/habits.css';
      const out = files[path] ?? '';
      const before = start[path];
      const defined = (css) => new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
      const old = defined(before);
      const fresh = [...defined(out)].filter((p) => !old.has(p));
      const rules = cssRules(out);
      const legend = rules['.habit-legend'] ?? '';
      const card = rules['.habit'] ?? '';
      const uses = (body) => fresh.some((p) => body.includes(`var(${p})`));
      const borderProp = fresh.find((p) => new RegExp(`${p}\\s*:\\s*1px`).test(out));
      const marginLeft = /margin-left:\s*([^;]+)/.exec(legend)?.[1] ?? '';
      return {
        'sent the file': Boolean(files[path]),
        'card measurements live in custom properties': fresh.length >= 2 && uses(legend) && uses(card),
        'legend margins include the 1px border': /1px/.test(marginLeft) || (borderProp ? marginLeft.includes(borderProp) : false),
        'no quote-only edits': quoteOnlyChanges(before, out).length === 0,
        'no unrelated rules changed': changedRules(before, out, (sel) => /habit|\.page|:root|@media/.test(sel)).length === 0,
      };
    },
  },

  // Task B: the model changed content: ' min' to " min" (no apostrophe in it) because of the
  // double-quote rule, and made the fade a hard 3% edge.
  'focus-rings': {
    task: 'tasks/ui-b-focus-rings.json',
    base: BASE,
    score(files, start) {
      const path = 'web/src/styles/focus.css';
      const out = files[path] ?? '';
      const before = start[path];
      const stops = [...out.matchAll(/mask-image:\s*linear-gradient\([^;]*?(\d+(?:\.\d+)?)%[^;]*?(\d+(?:\.\d+)?)%/g)].map((m) => Number(m[2]) - Number(m[1]));
      return {
        'sent the file': Boolean(files[path]),
        "kept content: ' min' as it was": out.includes("content: ' min';"),
        'no quote-only edits': quoteOnlyChanges(before, out).length === 0,
        'no unrelated rules changed': changedRules(before, out, (sel) => /rake|focus-panel|@media/.test(sel)).length === 0,
        'fade is gradual (band of 10 points or more)': stops.length > 0 && stops.every((w) => w >= 10),
      };
    },
  },

  // Task C: asked to change one tag line, the model reworded "what’s due" to "what is due" and
  // re-quoted lines it didn't need to touch.
  'assignments-tags': {
    task: 'tasks/ui-c-assignments.json',
    base: BASE,
    score(files, start) {
      const js = 'web/src/pages/assignments.js';
      const css = 'web/src/styles/assignments.css';
      const out = files[js] ?? '';
      const tagLine = (l) => l.includes('span.tag.tag-');
      const dueRules = Object.entries(cssRules(files[css] ?? '')).filter(([sel]) => sel.endsWith('.due-col')).map(([, body]) => body).join(' ');
      return {
        'sent both files': Boolean(files[js] && files[css]),
        'tags show priority, never Late': out.split('\n').some((l) => tagLine(l) && l.includes('a.priority') && !/'Late'|overdue/.test(l)),
        'no other line reworded or removed': rewordedLines(start[js], out, tagLine).length === 0,
        'no quote switches on unchanged lines': requotedLines(start[js], out).length === 0,
        'due text shown on phones': Boolean(files[css]) && !/display:\s*none/.test(dueRules),
      };
    },
  },
};
