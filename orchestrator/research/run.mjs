// Runs the side chat's product research exactly as the Opera GX panel does (same agent loop, skill
// loading, guarded tools, report checks: the extension's own modules), with a Playwright-driven
// Chrome window standing in for the research window. Every step is logged, so the skill can be
// tracked and re-run after changes.
//
//   node research/run.mjs "<message, e.g. @product-research ...>" --name <run name> [--skills <dir>]
//
// The browser profile is separate from Opera GX (no logins): Amazon shows non-Prime prices and
// Facebook may show its login wall. Domains the model asks to add are refused and logged.
// Run it only while nothing else uses the model (one job at a time on the 32k context).

import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homedir } from 'node:os';

const EXT = fileURLToPath(new URL('../../opera-side-chat/extension/src', import.meta.url));
const load = (p) => import(pathToFileURL(join(EXT, p)).href);
const { runAgent } = await load('agent/loop.js');
const { buildSystemPrompt } = await load('agent/prompt.js');
const { createToolExecutor } = await load('agent/tools.js');
const { createResearchWindow } = await load('browser/research-window.js');
const { createSkillRegistry, parseFrontmatter } = await load('skills/registry.js');
const { Pacer } = await load('guard/pacer.js');
const { VisitLedger, REPORT_FORMAT_INSTRUCTION } = await load('report/schema.js');
const { toApiMessages, readReport } = await load('panel/turn-helpers.js');
const { streamChat } = await load('lm/client.js');

// Playwright comes from the global @playwright/cli install; PLAYWRIGHT_MODULES points elsewhere.
const require = createRequire(process.env.PLAYWRIGHT_MODULES ?? join(homedir(), 'AppData/Roaming/npm/node_modules/@playwright/cli/node_modules/'));
const { chromium } = require('playwright-core');

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : fallback;
};
const name = opt('--name', 'run');
const skillsRoot = opt('--skills', join(process.env.USERPROFILE, '.lmstudio', 'skills'));
const text = args[0];
if (!text) {
  console.error('usage: node research/run.mjs "<message>" --name <run name> [--skills <dir>]');
  process.exit(2);
}
const here = dirname(fileURLToPath(import.meta.url));
const runDir = join(here, 'runs', name, new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
mkdirSync(runDir, { recursive: true });

// ── Skills straight from a folder on disk, indexed the way scripts/copy-skills.mjs does ──
const listFiles = (dir, root = dir) =>
  readdirSync(dir).sort().flatMap((f) => (statSync(join(dir, f)).isDirectory() ? listFiles(join(dir, f), root) : [relative(root, join(dir, f)).split('\\').join('/')]));
const index = readdirSync(skillsRoot)
  .filter((d) => existsSync(join(skillsRoot, d, 'SKILL.md')))
  .map((d) => {
    const { meta } = parseFrontmatter(readFileSync(join(skillsRoot, d, 'SKILL.md'), 'utf8'));
    return { name: meta.name || d, description: meta.description || '', files: listFiles(join(skillsRoot, d)) };
  });
const kv = new Map();
const skills = createSkillRegistry({
  fetchText: async (path) => (path === 'skills/index.json' ? JSON.stringify(index) : readFileSync(join(skillsRoot, path.replace(/^skills\//, '')), 'utf8')),
  getKv: async (k, fallback) => (kv.has(k) ? kv.get(k) : fallback),
  setKv: async (k, v) => kv.set(k, v),
});

// ── A chrome.* stand-in backed by one Playwright page (the research window) ──
const context = await chromium.launchPersistentContext(join(here, '.profile'), {
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: false,
  viewport: { width: 1280, height: 900 },
  args: ['--window-size=1280,960'],
});
let page = null;
const chromeApi = {
  windows: {
    get: async () => { if (!page || page.isClosed()) throw new Error('closed'); return { id: 1 }; },
    create: async () => { page = await context.newPage(); return { id: 1, tabs: [{ id: 1 }] }; },
    remove: async () => { await page?.close(); page = null; },
  },
  tabs: {
    get: async () => { if (!page || page.isClosed()) throw new Error('closed'); return { id: 1, status: 'complete', url: page.url() }; },
    update: async (_id, { url }) => { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}); },
    goBack: async () => { await page.goBack({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}); },
    captureVisibleTab: async (_w, { quality = 80 } = {}) => `data:image/jpeg;base64,${(await page.screenshot({ type: 'jpeg', quality })).toString('base64')}`,
  },
  scripting: {
    // The extension's page scripts are self-contained functions, so they run as source.
    executeScript: async ({ func, args: fnArgs = [] }) => [{ result: await page.evaluate(`(${func.toString()})(...${JSON.stringify(fnArgs)})`) }],
  },
};

// ── One turn, built the same way panel/session.js runTurn builds it ──
const RESEARCH_SKILL = 'product-research';
const REPLACED_FILES = ['references/report-template.md'];
const skillSuffix = (n) => (n === RESEARCH_SKILL ? `\n\n${REPORT_FORMAT_INSTRUCTION}` : '');
const d = new Date();
const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const loadSkills = [...text.matchAll(/(?:^|\s)@([\w-]+)/g)].map((m) => m[1]).filter((n) => index.some((s) => s.name === n));
let system = buildSystemPrompt({ today, skills: index });
for (const n of loadSkills) {
  const skill = await skills.getSkill(n);
  system += `\n\n# Skill already loaded: ${n}\nFollow these instructions now. You do not need to call use_skill for it.\n\n${skill.body}${skillSuffix(n)}`;
  for (const file of index.find((s) => s.name === n).files.filter((f) => f !== 'SKILL.md' && !REPLACED_FILES.includes(f))) {
    system += `\n\n## File already read: ${file}\n\n${await skills.readSkillFile(n, file)}`;
  }
}

const ledger = new VisitLedger();
const notes = [];
const domainRequests = [];
const executor = createToolExecutor({
  chromeApi,
  researchWindow: createResearchWindow(chromeApi),
  pacer: new Pacer(),
  ledger,
  skills,
  skillSuffix,
  notes,
  extraDomains: () => [],
  approveDomain: async (domain, reason) => { domainRequests.push({ domain, reason }); return false; },
});

const messages = [{ role: 'system', content: system }, ...toApiMessages([{ role: 'user', content: text }])];
const transcript = [];
let reasoningChars = 0;
let step = 0;
const t0 = Date.now();
const save = (extra = {}) =>
  writeFileSync(join(runDir, 'transcript.json'), JSON.stringify({ text, today, skillsRoot, minutes: Math.round((Date.now() - t0) / 6000) / 10, steps: transcript, notes, domainRequests, visited: [...ledger.urls], ...extra }, null, 2));

console.log(`research run "${name}" → ${runDir}`);
const chat = (request) => streamChat({ baseUrl: 'http://127.0.0.1:1234', model: 'qwen/qwen3.5-27b', maxTokens: 8000, ...request });
let run;
let error = null;
try {
  run = await runAgent({
    chat,
    executor,
    messages,
    thinking: true,
    onEvent(ev) {
      if (ev.type === 'reasoning') reasoningChars += ev.text.length;
      if (ev.type === 'tool') {
        step++;
        const result = ev.result.text || '';
        transcript.push({ step, minute: Math.round((Date.now() - t0) / 6000) / 10, tool: ev.name, args: ev.args, thinkingChars: reasoningChars, result: result.slice(0, 1500), resultChars: result.length });
        console.log(`  ${String(step).padStart(3)} ${ev.name} ${JSON.stringify(ev.args).slice(0, 140)} → ${result.split('\n')[0].slice(0, 110)}`);
        reasoningChars = 0;
        save();
      }
    },
  });
} catch (e) {
  error = String(e?.message ?? e);
  console.log(`  ERROR ${error}`);
}

const final = run?.final ?? '';
const result = error ? { kind: 'error', error } : readReport(final, ledger);
writeFileSync(join(runDir, 'final.md'), final);
writeFileSync(join(runDir, 'messages.json'), JSON.stringify(messages.slice(1), null, 2));
save({ finishReason: run?.finishReason ?? null, result: { kind: result.kind, errors: result.errors, unverified: result.unverified } });
if (result.kind === 'report') writeFileSync(join(runDir, 'report.json'), JSON.stringify(result.report, null, 2));
console.log(`\ndone in ${Math.round((Date.now() - t0) / 60000)} min, ${step} tool calls, result: ${result.kind}${result.errors ? ` (${result.errors.slice(0, 4).join('; ')})` : ''}${result.unverified?.length ? `, ${result.unverified.length} unverified` : ''}`);
console.log(`domain requests refused: ${domainRequests.map((r) => r.domain).join(', ') || 'none'}`);
await context.close();
