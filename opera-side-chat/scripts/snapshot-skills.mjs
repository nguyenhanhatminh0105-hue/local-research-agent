// Copies the public skills from the LM Studio skills folder into the repo's skills/ folder, so a
// fresh clone has them. Personal files stay out: preferences.md (location, accounts) is replaced
// by preferences.example.md, and skills not listed in PUBLIC (job applications) are never copied.
//
//   node scripts/snapshot-skills.mjs [sourceDir] [destDir]
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PUBLIC = ['product-research', 'coding', 'design'];
const PRIVATE_FILES = ['preferences.md'];

export const PREFERENCES_EXAMPLE = `# Your shopping preferences

The product-research skill reads this before every search and adds to it when you tell it something lasting. Copy this file to \`preferences.md\` (next to SKILL.md) and fill it in.

## Location
- City, province (tax rates)
- Max pickup distance: not set yet

## Accounts
- Amazon.ca: Prime member or not
- Facebook Marketplace: logged in or not

## Brands to avoid

## Sellers to avoid

## Other preferences
- Best Buy: store pickup only (no delivery charges)
`;

export function snapshotSkills(sourceDir, destDir) {
  mkdirSync(destDir, { recursive: true });
  const copied = [];
  for (const name of PUBLIC) {
    const from = join(sourceDir, name);
    if (!existsSync(join(from, 'SKILL.md'))) continue;
    const to = join(destDir, name);
    rmSync(to, { recursive: true, force: true });
    cpSync(from, to, { recursive: true, filter: (src) => !PRIVATE_FILES.includes(basename(src)) });
    if (name === 'product-research') writeFileSync(join(to, 'preferences.example.md'), PREFERENCES_EXAMPLE);
    copied.push(name);
  }
  return copied;
}

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const source = process.argv[2] || join(homedir(), '.lmstudio', 'skills');
  const dest = process.argv[3] || join(here, '..', '..', 'skills');
  console.log(`Copied ${snapshotSkills(source, dest).join(', ') || 'nothing'} to ${dest}`);
}
