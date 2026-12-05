import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { snapshotSkills } from '../../scripts/snapshot-skills.mjs';

function skill(root, name, files) {
  mkdirSync(join(root, name, 'references'), { recursive: true });
  writeFileSync(join(root, name, 'SKILL.md'), `---\nname: ${name}\n---\nbody`);
  for (const [path, text] of Object.entries(files)) writeFileSync(join(root, name, path), text);
}

test('copies only the public skills and leaves personal preferences out', () => {
  const src = mkdtempSync(join(tmpdir(), 'lsc-snap-src-'));
  const dest = mkdtempSync(join(tmpdir(), 'lsc-snap-dest-'));
  skill(src, 'product-research', { 'preferences.md': 'Saskatoon, Prime member', 'references/sites.md': 'sites' });
  skill(src, 'job-hunt', { 'references/facts.md': 'my resume facts' });
  skill(src, 'coding', {});

  expect(snapshotSkills(src, dest)).toEqual(['product-research', 'coding']);
  expect(existsSync(join(dest, 'job-hunt'))).toBe(false);
  expect(existsSync(join(dest, 'product-research', 'preferences.md'))).toBe(false);
  expect(readFileSync(join(dest, 'product-research', 'references', 'sites.md'), 'utf8')).toBe('sites');
  expect(readFileSync(join(dest, 'product-research', 'preferences.example.md'), 'utf8')).toMatch(/Copy this file to `preferences.md`/);
});
