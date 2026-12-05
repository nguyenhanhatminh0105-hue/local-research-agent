// Checks the parser on the shapes the model actually produces.
import assert from 'node:assert/strict';
import { parseFiles } from './lib.mjs';
assert.deepEqual(parseFiles('=== FILE: a.js ===\nx\n=== END FILE ==='), [{ path: 'a.js', body: 'x\n' }]);
assert.deepEqual(parseFiles('intro\n=== FILE: a.js ===\nline1\nline2\n\n'), [{ path: 'a.js', body: 'line1\nline2\n' }], 'no closing line');
assert.deepEqual(parseFiles('=== FILE: a.js ===\na\n=== FILE: b.css ===\nb\n=== END FILE ==='), [{ path: 'a.js', body: 'a\n' }, { path: 'b.css', body: 'b\n' }], 'two files, first unclosed');
assert.deepEqual(parseFiles('=== FILE: ./x\\y.js ===\n```js\nconst a = 1;\n```\n=== END FILE ==='), [{ path: 'x/y.js', body: 'const a = 1;\n' }], 'fence and backslashes');
assert.equal(parseFiles('=== FILE: a.js ===\nconst s = "=== not a header";\n=== END FILE ===')[0].body, 'const s = "=== not a header";\n');
assert.equal(parseFiles('=== FILE: a.css ===\n.a {\n  b: c;\n}')[0].body, '.a {\n  b: c;\n}\n', 'reply stops right after the last brace: the file still ends with a newline');
assert.equal(parseFiles('=== FILE: a.js ===\nconst a = 1;\n--- END FILE ---\n')[0].body, 'const a = 1;\n', 'closed with the context fence by mistake (2026-11-20 focus.js round 5)');
assert.equal(parseFiles('=== FILE: a.js ===\nconst a = 1;\n--- end of a.js ---')[0].body, 'const a = 1;\n', 'closed with the "end of path" fence');
assert.equal(parseFiles('=== FILE: a.js ===\nconst s = "--- END FILE ---";\n=== END FILE ===')[0].body, 'const s = "--- END FILE ---";\n', 'the marker inside a string is code');
const real = (await import('node:fs')).readFileSync('tasks/runs/ustudy-1-browsers/round-5.reply.md', 'utf8').split('# Answer')[1];
const got = parseFiles(real);
assert.equal(got.length, 1);
assert.equal(got[0].path, 'web/src/lib/extension-browsers.js');
console.log('parser OK; real answer is', got[0].body.split('\n').length, 'lines');
