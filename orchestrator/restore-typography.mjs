// Applies the typography guard to files already in a working tree, against their committed
// version: puts back curly quotes, dashes and box-drawing runs the model flattened or shortened.
//   node restore-typography.mjs <repo> <file> [file...]
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { keepTypography } from './lib.mjs';

const [repo, ...files] = process.argv.slice(2);
for (const file of files) {
  const committed = execFileSync('git', ['-C', repo, 'show', `HEAD:${file}`], { encoding: 'utf8' });
  const path = join(repo, file);
  const { body, restored } = keepTypography(readFileSync(path, 'utf8'), committed);
  if (restored) writeFileSync(path, body);
  console.log(`${file}: restored ${restored} line(s)`);
}
