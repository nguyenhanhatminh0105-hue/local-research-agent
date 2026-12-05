// Counts typographic quotes (U+201C, U+201D, U+2019) in a run's prompt, thinking and answer,
// to tell "the model can't write them" apart from "the model chose not to".
//   node count-curly.mjs <run dir> [round]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, round = '1'] = process.argv.slice(2);
const reply = readFileSync(join(dir, `round-${round}.reply.md`), 'utf8');
const prompt = readFileSync(join(dir, `round-${round}.prompt.md`), 'utf8');
const count = (s) => ({ open: (s.match(/“/g) ?? []).length, close: (s.match(/”/g) ?? []).length, apostrophe: (s.match(/’/g) ?? []).length });
const at = reply.indexOf('# Answer');
console.log('prompt  ', count(prompt));
console.log('thinking', count(reply.slice(0, at)));
console.log('answer  ', count(reply.slice(at)));
const mentions = reply.slice(0, at).match(/[^\n]{0,100}(curly|typographic|restore|what.s due|straight quote)[^\n]{0,100}/gi) ?? [];
console.log(mentions.slice(0, 6).join('\n'));
