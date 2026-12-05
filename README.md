# local-research-agent

[![tests](https://github.com/nguyenhanhatminh0105-hue/local-research-agent/actions/workflows/test.yml/badge.svg)](https://github.com/nguyenhanhatminh0105-hue/local-research-agent/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A browser agent that researches products across 25+ stores, second-hand marketplaces and review sites, powered entirely by an LLM running on my own PC. No cloud AI: the model (Qwen 3.5 27B, or a Qwen 3.6 35B mixture-of-experts model) runs in LM Studio on one 24 GB GPU, and the extension reaches it only at `127.0.0.1`, so no page or request goes to an AI company.

It lives in Opera GX's side panel as a Manifest V3 extension. Ask `@product-research 11 Lian Li 140mm wireless fans, $200 for all 11` and it plans the search, sends one small agent to each site, checks price history, and returns a ranked report whose every link points to a page it actually opened.

The repo also holds the tooling I built to run that model like a production system: a live step monitor, a replay harness for comparing models, A/B tests for prompt (skill) changes, and a log of 60+ observed failure modes with the fix for each.

## Highlights

- **Multi-agent pipeline on a small local model.** A single long conversation re-sent 20 to 26k tokens per step and ran out of room before writing its report. Splitting the work into plan → one short agent per site (three in parallel) → price check → report from notes keeps every prompt under about 10k tokens. [`staged.js`](opera-side-chat/extension/src/agent/staged.js)
- **Guardrails in code, not in the prompt.** The model can only open allowlisted sites, can only type into search boxes (never payment, address or message fields), and can't click anything that buys, bids, messages a seller, applies, votes or replies. Research runs in private (signed-out) windows. CAPTCHA and login walls stop the agent instead of being worked around. [`rules.js`](opera-side-chat/extension/src/guard/rules.js)
- **Grounded reports.** A visit ledger records every page the research window opened. A listing whose link isn't in it is marked "Unverified" and left out of the ranking, so a hallucinated link can't reach the user. Reports are validated against a schema and normalized, and units are put back as the user wrote them. [`schema.js`](opera-side-chat/extension/src/report/schema.js)
- **Runs in the background.** Searches run in the extension's service worker, so closing the panel doesn't stop a 20-minute search. Reopening it shows the progress so far. [`turns.js`](opera-side-chat/extension/src/background/turns.js)
- **Watch mode.** It re-checks a saved search on a schedule and posts only what changed: new listings, price changes, items gone.
- **Tested.** 233 Vitest tests cover the safety rules, the streaming client, storage, page extraction, report grounding, the agent loop, the staged pipeline and the background runner. They run on every push.

## How a search runs

```mermaid
flowchart LR
    U["@product-research request"] --> P["Plan<br/>must-haves, budget,<br/>search words, skips"]
    P --> S1["Site agent<br/>Best Buy"]
    P --> S2["Site agent<br/>Kijiji"]
    P --> S3["Site agent<br/>Marketplace"]
    P --> S4["... 20+ sites,<br/>3 at a time"]
    S1 & S2 & S3 & S4 --> N[("Notes +<br/>visit ledger")]
    N --> C["Check<br/>price history,<br/>reviews"]
    C --> R["Report<br/>from notes only"]
    R --> G["Validate + ground<br/>(unvisited links<br/>marked Unverified)"]
```

Each site agent gets only its own site's rules and a ready search address. A second refusal from the guardrails ends its browsing, and it returns one JSON line. The report step never sees raw pages, only the notes.

## Running a local model like a production system

The [`orchestrator/`](orchestrator) folder holds the tools for watching the model, measuring it and improving it with evidence:

| Tool | What it does |
|---|---|
| [`monitor.mjs`](orchestrator/monitor.mjs) | Follows LM Studio's log stream and prints one line per model step (job, prompt size, latency, action), flagging loops, repeated clicks, cut-off answers, oversized prompts and stuck sites |
| [`research/moe-ab.mjs`](orchestrator/research/moe-ab.mjs) | Replays logged steps from a real run through another model and compares speed and decisions step by step |
| [`skilltest.mjs`](orchestrator/skilltest.mjs) | A/B tests a skill (prompt) change: replays a real task several times and scores each reply against mistakes the model really made |
| [`orchestrate.mjs`](orchestrator/orchestrate.mjs) | Runs the local model as a coding agent: brief, allowed files, checks, and a feedback loop with guards against looping and lost formatting |
| [`FLAWS.md`](orchestrator/FLAWS.md) | 60+ failure modes seen in real runs (dropped quantities, invented distances, ignored refusals, unit slips), each with its evidence and the fix in the harness, the prompt or the skill |

### Dense 27B vs mixture-of-experts 35B

Most of the model's time goes to writing, so a mixture-of-experts model, which runs about 3B of its 35B parameters per token, was the obvious speed lever. I replayed the same 43 logged steps of a real search through both:

| | Qwen 3.5 27B (dense) | Qwen 3.6 35B-A3B (MoE) |
|---|---|---|
| Time for all 43 steps | 8.4 min | **2.8 min** |
| Writing speed | 41 tok/s | **153 tok/s** |
| Report step | 137 s | **32 s** |
| Same next action as the logged run | **27/40** | 21/40 |
| Ended a site early | **0** | 4 |
| Fits in 24 GB VRAM | 64k context, 4 slots | 32k context, 1 slot |

In replay the MoE was three times faster but closed sites sooner. The live test settled it. Running the whole search in the browser, the MoE took 24.6 minutes against the 27B's 21: with only one slot in memory its site agents queued, and it wrote twice as many tokens. It also noted 8 listings against 29 and hit one thinking loop. The dense model stays. Full method and both runs: [`docs/moe-evaluation.md`](docs/moe-evaluation.md).

## Repo layout

```
opera-side-chat/   the extension (Manifest V3): agent, guardrails, browser tools, panel, background runner, tests
skills/            the prompts the model follows: product-research (sites, rules, report format), coding, design
orchestrator/      monitor, model and skill evaluation harnesses, coding orchestrator, FLAWS.md
docs/              the original design and plan, and the MoE evaluation
```

## Running it

You need LM Studio with a model loaded (`lms load qwen/qwen3.5-27b --context-length 65536`) and Opera GX (any Chromium browser with side panels should work). Setup steps: [`opera-side-chat/README.md`](opera-side-chat/README.md).

```
cd opera-side-chat
npm install
npm test
```

## Tech

JavaScript (ES modules, no framework), Chrome Extensions Manifest V3 (service worker, side panel, scripting, incognito windows), IndexedDB, the LM Studio OpenAI-compatible streaming API with tool calling, Vitest, jsdom and fake-indexeddb, Node.js tooling, Qwen 3.5/3.6 GGUF models on an AMD Radeon RX 7900 XTX.

## License

[MIT](LICENSE)
