import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { copySkills } from '../../scripts/copy-skills.mjs';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'lsc-skills-'));
  const src = join(root, 'src');
  const dest = join(root, 'dest');
  mkdirSync(join(src, 'product-research', 'references'), { recursive: true });
  writeFileSync(join(src, 'product-research', 'SKILL.md'), '---\nname: product-research\ndescription: Researches products\n---\n\n# Product research\n');
  writeFileSync(join(src, 'product-research', 'references', 'sites.md'), '# Sites\n');
  mkdirSync(join(src, 'not-a-skill'));
  writeFileSync(join(src, 'not-a-skill', 'notes.txt'), 'x');
  return { src, dest };
}

test('copies skills and writes an index', () => {
  const { src, dest } = fixture();
  copySkills(src, dest);
  const index = JSON.parse(readFileSync(join(dest, 'index.json'), 'utf8'));
  expect(index).toEqual([{ name: 'product-research', description: 'Researches products', files: ['SKILL.md', 'references/sites.md'] }]);
  expect(readFileSync(join(dest, 'product-research', 'references', 'sites.md'), 'utf8')).toBe('# Sites\n');
  expect(existsSync(join(dest, 'not-a-skill'))).toBe(false);
});

test('never touches the source files', () => {
  const { src, dest } = fixture();
  const file = join(src, 'product-research', 'SKILL.md');
  const before = statSync(file).mtimeMs;
  copySkills(src, dest);
  expect(statSync(file).mtimeMs).toBe(before);
});

test('a removed skill disappears from the copy on the next run', () => {
  const { src, dest } = fixture();
  mkdirSync(join(dest, 'old-skill'), { recursive: true });
  writeFileSync(join(dest, 'old-skill', 'SKILL.md'), 'stale');
  copySkills(src, dest);
  expect(existsSync(join(dest, 'old-skill'))).toBe(false);
});
