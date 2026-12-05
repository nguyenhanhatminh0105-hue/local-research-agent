# Orchestrating the local model (Qwen3.5 27B in LM Studio)

Tools for getting real work out of the local model, watching what it does, and improving its skills with evidence. What it gets wrong, and what fixes each problem, is in `FLAWS.md`.

## Before anything

Load the model with a 64k context, so two or three jobs fit at once (each research or coding step needs 10 to 30k):

```
lms load qwen/qwen3.5-27b --context-length 65536
```

At 32k, run one job at a time: two large requests together overflow the shared context and LM Studio kills both. If `lms` says it can't find LM Studio, open LM Studio from the Start menu first.

## Watching the model

```
node monitor.mjs                  live: one line per model step, any job (side chat, coding, research steps)
node monitor.mjs --file log.jsonl replay a saved `lms log stream --source model --json` capture
```

Flags: `REPEAT` (the same action twice in a row), `REVISIT` (re-clicked a listing it opened in the last 4 steps), `BIG` (prompt over ~24k tokens), `NARRATES` (prose instead of acting), `CUT-OFF` (ended without acting or reporting), `LOOP` (repeating itself). Live, it also prints `STUCK <site>` when a site agent has had no step for 3 minutes before closing (a page that stopped answering).

After a staged run: `research/check-report-steps.mjs <log.jsonl>` says whether each report step was cut off or valid, `research/show-report-step.mjs <log.jsonl> <n>` prints one compactly, and `research/rerun-report.mjs <log.jsonl> [--nth n]` writes the report again from the same notes (thinking off) when the panel's was cut off.

`research/workflow.mjs <server log> <from HH:MM> <to HH:MM>` shows, from LM Studio's server log, how big each request's context was.

## Coding with it

```
node orchestrate.mjs tasks/<task>.json [--feedback review.md] [--rounds N]
```

A task names the repo, a brief, read-only context files, the files it may write and the checks that decide when it's done (see `examples/`). Each round sends the brief, the files and the last failure; the model answers with a requirements checklist and whole files. Guards: the model's own sampling settings, a loop stop, transport retries, putting back typographic characters it can't type, and keeping the best attempt. Logs go to `tasks/runs/<task>/<time>/` (`summary.json` has every round).

The browser checks for the web app it was used on (`checks/ui/`) stay out of this repo with the app. Write the check first and watch it fail.

## Testing a skill change

```
node skilltest.mjs <scenario> --skill <skill dir> --label <name> [--reps 5] [--checklist]
```

Replays a real task from its original files several times and scores each reply against mistakes the model really made (`skilltests/scenarios.mjs`). Run the current skill and the draft, compare, and only deploy a draft that wins. `node skilltests/test-scenarios.mjs` checks the scorers themselves.

## Side-chat research

The Opera GX side chat runs product research in small steps (see `opera-side-chat/README.md`). Its own browser is the real test bed: stores block automated browsers. `research/run.mjs` runs the same extension code from Node with a Playwright window, which is useful for sites that don't block it. `research/read-lms-log.mjs` and `research/staged-outputs.mjs` turn a log capture into readable steps and results; `research/grade.mjs` grades a `research/run.mjs` run.

## Tests for these tools

```
node test-parse.mjs; node test-loop.mjs; node test-typography.mjs; node skilltests/test-scenarios.mjs
```

These replay real model replies from `tasks/runs/` and the web app repo, which stay on the machine that ran them.
