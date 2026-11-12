// Copies skills from the LM Studio skills folder into the extension, and writes an index
// the extension can read. The source folder is only ever read.
//
//   node scripts/copy-skills.mjs [sourceDir] [destDir]
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter } from '../extension/src/skills/registry.js';

function listFiles(dir, root = dir) {
  return readdirSync(dir).sort().flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full, root) : [relative(root, full).split('\\').join('/')];
  });
}

export function copySkills(sourceDir, destDir) {
  rmSync(destDir, { recursive: true, force: true });
  mkdirSync(destDir, { recursive: true });
  const index = [];
  for (const name of readdirSync(sourceDir).sort()) {
    const skillDir = join(sourceDir, name);
    const skillFile = join(skillDir, 'SKILL.md');
    if (!statSync(skillDir).isDirectory() || !existsSync(skillFile)) continue;
    const { meta } = parseFrontmatter(readFileSync(skillFile, 'utf8'));
    cpSync(skillDir, join(destDir, name), { recursive: true });
    index.push({ name: meta.name || name, description: meta.description || '', files: listFiles(skillDir) });
  }
  writeFileSync(join(destDir, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  return index;
}

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const source = process.argv[2] || join(homedir(), '.lmstudio', 'skills');
  const dest = process.argv[3] || join(here, '..', 'extension', 'skills');
  const index = copySkills(source, dest);
  console.log(`Copied ${index.length} skill(s) to ${dest}: ${index.map((s) => s.name).join(', ') || 'none'}`);
}
