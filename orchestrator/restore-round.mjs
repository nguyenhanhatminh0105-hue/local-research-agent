// Writes the files from one logged round back into the repo: node restore-round.mjs <task> <round>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [task, round] = process.argv.slice(2);
const t = JSON.parse(readFileSync(`tasks/${task}.json`, 'utf8'));
const src = readFileSync('orchestrate.mjs', 'utf8');
const fn = src.slice(src.indexOf('export function parseFiles'), src.indexOf('function runChecks'));
const { parseFiles } = await import('data:text/javascript,' + encodeURIComponent(fn));
const reply = readFileSync(`tasks/runs/${task}/round-${round}.reply.md`, 'utf8').split('\n# Answer\n')[1];
for (const f of parseFiles(reply)) {
  if (!t.writable.includes(f.path)) continue;
  writeFileSync(join(t.repo, f.path), f.body);
  console.log('restored', f.path);
}
