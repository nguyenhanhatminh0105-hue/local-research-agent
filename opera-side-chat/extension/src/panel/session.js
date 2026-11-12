// Runs one model turn for a conversation: builds the prompt from saved history, wires up
// the guarded tools, and turns the reply into a research report when there is one.
// No page elements in here, so both the chat and watch mode use it.

import * as db from '../store/db.js';
import { streamChat } from '../lm/client.js';
import { runAgent } from '../agent/loop.js';
import { buildSystemPrompt } from '../agent/prompt.js';
import { createToolExecutor } from '../agent/tools.js';
import { createResearchWindow } from '../browser/research-window.js';
import { createSkillRegistry } from '../skills/registry.js';
import { Pacer } from '../guard/pacer.js';
import { VisitLedger, REPORT_FORMAT_INSTRUCTION } from '../report/schema.js';
import { toApiMessages, readReport } from './turn-helpers.js';

export const RESEARCH_SKILL = 'product-research';

export const skills = createSkillRegistry({
  fetchText: async (path) => {
    const res = await fetch(chrome.runtime.getURL(path));
    if (!res.ok) throw new Error(`Could not read ${path}`);
    return res.text();
  },
  getKv: db.getKv,
  setKv: db.setKv,
});

// One research window and one pacer for the whole panel: a single research tab at a time.
const researchWindow = createResearchWindow(chrome);
const pacer = new Pacer();

// The Markdown report layout is replaced by the JSON format instruction, so it is not sent.
const REPLACED_FILES = ['references/report-template.md'];
const skillSuffix =(name) => (name === RESEARCH_SKILL ? `\n\n${REPORT_FORMAT_INSTRUCTION}` : '');
const convKey = (id) => `conv:${id}`;
export const getConvData = async (id) => ({ skills: [], visited: [], notes: [], ...(await db.getKv(convKey(id), {})) });
export const saveConvData = (id, data) => db.setKv(convKey(id), data);

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Runs one turn. `extraUserText` adds an instruction that is not saved as a chat message
 * (watch mode uses it). Returns { final, reasoning, steps, result, error }.
 */
export async function runTurn({ conversationId, signal, thinking = true, onEvent = () => {}, approveDomain = async () => false, loadSkills = [], extraUserText = '' }) {
  const [settings, index, stored, conv, approved] = await Promise.all([
    db.getSettings(),
    skills.loadSkillIndex().catch(() => []),
    db.getMessages(conversationId),
    getConvData(conversationId),
    db.getKv('approvedDomains', []),
  ]);

  const loaded = new Set([...conv.skills, ...loadSkills].filter((name) => index.some((s) => s.name === name)));
  let system = buildSystemPrompt({ today: today(), skills: index });
  for (const name of loaded) {
    const skill = await skills.getSkill(name);
    system += `\n\n# Skill already loaded: ${name}\nFollow these instructions now. You do not need to call use_skill for it.\n\n${skill.body}${skillSuffix(name)}`;
    // Hand over the skill's supporting files too, so no steps are spent fetching them.
    const files = index.find((s) => s.name === name).files.filter((f) => f !== 'SKILL.md' && !REPLACED_FILES.includes(f));
    for (const file of files) {
      system += `\n\n## File already read: ${file}\n\n${await skills.readSkillFile(name, file)}`;
    }
  }

  const ledger = new VisitLedger();
  conv.visited.forEach((url) => ledger.add(url));
  const approvedDomains = [...approved];
  const executor = createToolExecutor({
    chromeApi: chrome,
    researchWindow,
    pacer,
    ledger,
    skills,
    skillSuffix,
    notes: conv.notes,
    extraDomains: () => approvedDomains,
    approveDomain: async (domain, reason) => {
      if (!(await approveDomain(domain, reason))) return false;
      approvedDomains.push(domain);
      await db.setKv('approvedDomains', [...new Set([...(await db.getKv('approvedDomains', [])), domain])]);
      return true;
    },
  });

  const messages = [{ role: 'system', content: system }, ...toApiMessages(stored)];
  if (extraUserText) messages.push({ role: 'user', content: extraUserText });

  const chat = (request) => streamChat({ baseUrl: settings.baseUrl, model: settings.model, maxTokens: 8000, ...request });
  const out = { final: '', reasoning: '', steps: [], result: { kind: 'text' }, error: null, finishReason: null };
  const collect = (ev) => {
    if (ev.type === 'content') out.final += ev.text;
    else if (ev.type === 'reasoning') out.reasoning += ev.text;
    else if (ev.type === 'tool') {
      out.steps.push({ name: ev.name, args: ev.args, text: (ev.result.text || '').slice(0, 300) });
      out.final = ''; // text before a tool call was a step, not the answer
    }
    onEvent(ev);
  };

  try {
    const run = await runAgent({ chat, executor, messages, onEvent: collect, signal, thinking });
    out.final = run.final;
    out.finishReason = run.finishReason;
  } catch (e) {
    out.error = e;
  }

  const researching = loaded.has(RESEARCH_SKILL) || executor.loadedSkills.has(RESEARCH_SKILL);
  if (!out.error && researching) out.result = readReport(out.final, ledger);
  await saveConvData(conversationId, { skills: [...new Set([...loaded, ...executor.loadedSkills])], visited: [...ledger.urls], notes: conv.notes });
  return out;
}

export const closeResearchWindow = () => researchWindow.close();
