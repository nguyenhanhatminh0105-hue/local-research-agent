// The typography guard puts back curly quotes the model flattened, and touches nothing else.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { keepTypography } from './lib.mjs';

// The UStudy UI repo these replies were written for (set USTUDY_UI if it lives elsewhere).
const repo = process.env.USTUDY_UI ?? join(homedir(), 'Projects/ustudy-ui');
const original = execFileSync('git', ['-C', repo, 'show', 'HEAD:web/src/pages/assignments.js'], { encoding: 'utf8' });
const damaged = readFileSync('fixtures/assignments-flattened.js', 'utf8'); // the model's first rewrite, quotes flattened

const { body, restored } = keepTypography(damaged, original);
assert.equal(restored, 5, `restored ${restored} lines`); // 3 aria-label lines + 2 celebrateReward lines
assert.ok(body.includes('`Reopen “${a.title}”`') && body.includes('`Edit “${a.title}”`'));
// The real change survives: the tag line is the model's, not the original.
assert.ok(body.includes("h(`span.tag.tag-${done ? 'done' : a.priority}`"));
// A reworded line is not "restored": that needs a review note, not a guard.
assert.ok(body.includes('Add what is due'));
// Lines without typographic quotes are never touched, so fixing a broken ASCII string stays fixed.
assert.equal(keepTypography('const a = "x";\n', 'const a = \'x\';\n').body, 'const a = "x";\n');
assert.equal(keepTypography('t("Couldn\'t copy")\n', "t('Couldn't copy')\n").body, 't("Couldn\'t copy")\n');
// Re-quoted to dodge the curly apostrophe (the model's round-3 answer): the original comes back.
const requoted = `        h('p', q ? "Try a different word, or clear the search." : "Add what's due and your companion will cheer you through it."),`;
const origLine = `        h('p', q ? 'Try a different word, or clear the search.' : 'Add what’s due and your companion will cheer you through it.'),`;
assert.equal(keepTypography(requoted, origLine).body, origLine);
// One curly apostrophe lost altogether, the other flattened (2026-11-20 focus.js round 2): broken JS unless restored.
const lost = `      if (result.capped) text.append(h('br'), 'Youve reached today's focus growth limit; coins still count.');`;
const lostOrig = `      if (result.capped) text.append(h('br'), 'You’ve reached today’s focus growth limit; coins still count.');`;
assert.equal(keepTypography(lost, lostOrig).body, lostOrig);
// A box-drawing divider came back shorter (2026-11-20 rooms.js).
const divider = '// ── Inside a room ─'.padEnd(66, '─');
assert.equal(keepTypography('// ── Inside a room ────────', divider).body, divider);
// A real edit to a line with non-ASCII characters is kept.
assert.equal(keepTypography('// ── Inside a study room ──', divider).body, '// ── Inside a study room ──');
assert.deepEqual(keepTypography('a\n', null), { body: 'a\n', restored: 0 });
console.log(`typography guard OK: restored ${restored} flattened lines, kept the real change and left reworded text for review`);
