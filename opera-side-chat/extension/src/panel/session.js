// Runs one model turn for a conversation: builds the prompt from saved history, wires up
// the guarded tools, and turns the reply into a research report when there is one.
// No page elements in here, so both the chat and watch mode use it.

import * as db from '../store/db.js';
import { streamChat } from '../lm/client.js';
import { runAgent } from '../agent/loop.js';
import { runStagedResearch, SITE_PAGE_LIMITS, siteThinkingFor } from '../agent/staged.js';
import { buildSystemPrompt } from '../agent/prompt.js';
import { createToolExecutor } from '../agent/tools.js';
import { createResearchWindow, assertPrivateAllowed } from '../browser/research-window.js';
import { needsSignIn } from '../guard/rules.js';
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
// Research is private (signed out) except on sites that need the user's sign-in.
const researchWindow = createResearchWindow(chrome, { needsSignIn });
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
  const executorFor = ({ window, notes, pageLimits }) =>
    createToolExecutor({
      chromeApi: chrome,
      researchWindow: window,
      pacer,
      ledger,
      skills,
      skillSuffix,
      notes,
      pageLimits,
      extraDomains: () => approvedDomains,
      approveDomain: async (domain, reason) => {
        if (!(await approveDomain(domain, reason))) return false;
        approvedDomains.push(domain);
        await db.setKv('approvedDomains', [...new Set([...(await db.getKv('approvedDomains', [])), domain])]);
        return true;
      },
    });
  const executor = executorFor({ window: researchWindow, notes: conv.notes });

  const messages = [{ role: 'system', content: system }, ...toApiMessages(stored)];
  if (extraUserText) messages.push({ role: 'user', content: extraUserText });

  const chat = (request) => streamChat({ baseUrl: settings.baseUrl, model: settings.model, maxTokens: 8000, ...request });

  // A new research request runs in small steps (see agent/staged.js): a plan, one short agent per
  // site (a few at a time, each in its own research window), a price check, then the report.
  // Follow-ups and watch re-checks keep the single conversation.
  const staged = settings.stagedResearch !== false && loadSkills.includes(RESEARCH_SKILL) && !extraUserText;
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

  let stagedReport = {}; // a staged search's own places and request, for reading its report
  try {
    if (staged) {
      // Check before any site agent starts, so a site that needs no private window
      // (Marketplace) doesn't carry on alone after the others have failed.
      await assertPrivateAllowed(chrome);
      const lastUser = stored.filter((m) => m.role === 'user').at(-1);
      const run = await runStagedResearch({
        request: typeof lastUser?.content === 'string' ? lastUser.content : '',
        today: today(),
        skillBody: (await skills.getSkill(RESEARCH_SKILL)).body,
        sitesMd: await skills.readSkillFile(RESEARCH_SKILL, 'references/sites.md'),
        preferences: await skills.readSkillFile(RESEARCH_SKILL, 'preferences.md').catch(() => ''),
        reportFormat: REPORT_FORMAT_INSTRUCTION,
        chat,
        makeExecutor: ({ notes }) => {
          const window = createResearchWindow(chrome, { needsSignIn });
          return { ...executorFor({ window, notes, pageLimits: SITE_PAGE_LIMITS }), close: () => window.close() };
        },
        onEvent: collect,
        signal,
        concurrency: settings.researchConcurrency ?? 3, // 3 lanes (2026-12-04): the GPU was idle a quarter of the time with 2, waiting on page loads
        thinking,
        siteThinking: thinking && (settings.siteThinking ?? siteThinkingFor(settings.model)),
      });
      conv.notes.push(...run.notes);
      stagedReport = { places: run.places, request: typeof lastUser?.content === 'string' ? lastUser.content : '' };
      out.final = run.final;
      out.finishReason = run.finishReason;
    } else {
      const run = await runAgent({ chat, executor, messages, onEvent: collect, signal, thinking });
      out.final = run.final;
      out.finishReason = run.finishReason;
    }
  } catch (e) {
    out.error = e;
  }
  // Closing the private window ends its session, so the next search starts with no cookies.
  await researchWindow.close();

  const researching = loaded.has(RESEARCH_SKILL) || executor.loadedSkills.has(RESEARCH_SKILL);
  if (!out.error && researching) out.result = readReport(out.final, ledger, stagedReport);
  await saveConvData(conversationId, { skills: [...new Set([...loaded, ...executor.loadedSkills])], visited: [...ledger.urls], notes: conv.notes });
  return out;
}

export const closeResearchWindow = () => researchWindow.close();
