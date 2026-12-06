# Dense 27B vs mixture-of-experts 35B for the research agent

## Why look at a MoE model

The product-research agent runs on one AMD Radeon RX 7900 XTX (24 GB) through LM Studio. On a real search (11 wireless fans, 22 sites, 2026-12-04) the dense Qwen 3.5 27B (Q4_K_M) took 21 minutes from plan to report. LM Studio's counts showed where the time went: site agents made 219 model calls with 1.11M prompt tokens and 40k written tokens, and **writing was about two-thirds of the model's time**, at 25 tokens/s per stream with three streams at once.

A mixture-of-experts model computes only a few experts per token. Qwen 3.6 35B-A3B activates about 3B of its 35B parameters, so it should write much faster on the same GPU, as long as it fits.

## Method: replay a real run

Comparing two live searches is noisy: listings change between runs, and pages load at different speeds. So I first compared the models offline on identical inputs.

[`orchestrator/research/moe-ab.mjs`](../orchestrator/research/moe-ab.mjs) reads a raw LM Studio log capture (`lms log stream --source model --json`) of the 27B's real search. The capture holds the exact rendered prompt and the reply of every model call. The harness takes:

- every plan step, an even sample of 40 site-agent steps, the last check step and the last report step (43 steps);
- for each one, the recorded prompt, sent unchanged to the candidate model through `/v1/completions`, one request at a time;
- from each streamed reply: time to first token (prompt reading), writing speed, the tool call it chose, and for the plan and report steps whether the JSON parses and validates against the report schema.

Each step is compared with what the recorded model did next: the same action (open, click, note, finish), and when the action matched, the same page or element. Both models used their own default sampling (temperature 1.0, top-k 20, top-p 0.95, presence penalty 1.5). Forcing a low temperature made this model family loop in earlier tests.

An unattended script ([`moe-swap-test.sh`](../orchestrator/research/moe-swap-test.sh)) ran the baseline, waited for the 21 GB download and for LM Studio to be idle, swapped in the MoE, replayed the same steps, then restored the 27B exactly as it was.

## Results

| | Qwen 3.5 27B (dense, in use) | Qwen 3.6 35B-A3B (MoE, Q4_K_M) |
|---|---|---|
| Time for all 43 steps | 8.4 min | 2.8 min |
| Reading the prompt | 905 tok/s | 3,400 tok/s |
| Writing | 41 tok/s | 153 tok/s |
| First token | 4.9 s | 1.3 s |
| Report step | 137 s | 32 s |
| Valid report JSON | yes | yes |
| Same next action as the logged run | 27/40 | 21/40 |
| Same page or element, when the action matched | 15/24 | 15/18 |
| Ended a site early (finished where the log kept browsing) | 0 | 4 |
| Tokens written per step | 283 | 398 |
| Fits in 24 GB | 64k context, 4 parallel slots | 32k context, 1 slot (23.2 GB) |

## Reading the numbers

- **Speed:** the MoE is about 3x faster end to end, and 3.7x faster at writing. One MoE stream (153 tok/s) writes faster than three 27B streams together (75 tok/s).
- **Decisions:** the 27B's own 27/40 is the ceiling, not 40/40. At temperature 1.0 a model doesn't repeat its own choices either, so this is the agreement you'd expect from a second run of the same model. The MoE agreed less often (21/40). When it did choose the same action, it picked the same target more often (15/18).
- **The risk:** the MoE ended a site early four times where the 27B kept browsing. In a real search that's how a listing gets missed. Even the 27B dropped the cheapest fan (a $42 Best Buy listing) in the run being replayed, so there's little margin.
- **Memory:** the MoE only fits with a 32k context and one slot, so three site agents can't run in parallel. Requests queue instead, and the per-step speed makes up for it.
- **What a replay can't show:** every replayed step continues the 27B's history, so it measures single decisions, not whether a whole MoE-driven search finds as much. That needs a live run.

## Live run (2026-12-05)

Then the real test: the same request in the browser panel, with the MoE doing every step (32k context, one slot, so the panel's three site lanes queued for it). It's compared below with the 27B's live run of the day before. Listings can change overnight, so small differences in what was found are expected. Large ones aren't.

| | Qwen 3.5 27B (2026-12-04) | Qwen 3.6 35B-A3B (2026-12-05) |
|---|---|---|
| Plan to report | **21 min** | 24.6 min |
| Model calls | 233 | 206 |
| Tokens written | **39k** | 77k |
| Median writing speed per call | 31 tok/s (3 streams at once) | 69 tok/s (1 stream) |
| Report step | 127 s | **60 s** |
| Listings noted by site agents | **29** | 8 |
| Candidates in the report | **3** (Amazon, $54 to $68 per fan) | 0 |
| Verdict | wait (correct: 11 fans can't be had for $200) | wait (correct) |
| Replies that hit the 8k-token limit | **0** | 1 (eBay: thinking looped, 2 min lost) |

What happened:

- **Slower overall, not faster.** Each call was faster, but the MoE wrote twice as many tokens (mostly thinking), and its single slot meant site agents waited for each other. Its live writing speed was also less than half the offline 153 tok/s: other programs held GPU memory (the Windows desktop compositor alone 3.7 GB), so part of a model that needs 23.2 of 24 GB sat in system RAM (measured below).
- **Less thorough.** Its site agents saved 8 notes against the 27B's 29, and the report had no candidates at all. The Amazon listings the 27B ranked ($54 to $68 per fan) never appeared. It did note three Best Buy listings, including a TL LCD Wireless 140 at $43.68, which the 27B's run didn't report.
- **One thinking loop.** Writing eBay's closing line, it repeated the same paragraph until the 8,000-token limit. The agent loop's cut-off retry then got the line, so eBay's result was kept, but the loop cost two minutes. The 27B didn't do this at its default settings.

**Decision:** the dense 27B stays as the agent's model. The MoE's speed only shows up in isolated replays: in the real pipeline its memory needs remove the parallelism, and its shorter browsing finds less.

### Fixes and tuning after the trial (2026-12-05)

Fixes, each with a test, in the pipeline for both models:

- **Loop stop.** The agent loop checks every 400 characters of a reply: if its last 300 characters already appeared twice, the reply is stopped and the step is asked again with thinking off. A second loop in a row ends that agent.
- **No listing read without a note.** Before a site agent closes, the harness names any listing page it opened without saving a note, shows it the page text again, and gives it only `add_note`. In the recorded logs this would have asked for 9 notes in each run: the MoE's $48.55 Amazon fan, and also a Best Buy TL Wireless 140 single pack the 27B read and never noted.
- **Closing turns think less.** The notes turn and the "reply with only the JSON line" turns run with thinking off.
- **Plan keeps model numbers, drops "I don't need" items.** The planner keeps every model number the user lists, and only makes what the user requires a must-have.

Tuning replays on the same recorded search (40 site steps each, `--sample 40 --skip report,check`, other programs open as usual):

| Model, GPU offload, site thinking | Same action as the 27B's recording | Site-step minutes | Tokens per step | Writing speed | Model memory in system RAM |
|---|---|---|---|---|---|
| MoE, all on GPU, on | 22/40 | 4.8 | 300 | 70 tok/s | 3.8 GB |
| MoE, all on GPU, off | 25/40 | 2.6 | 126 | 70 tok/s | 3.8 GB |
| MoE, 90%, on | 24/40 | 4.2 | 308 | 85 tok/s | 1.2 GB |
| MoE, 90%, off | 19/40 | 2.5 | 166 | 86 tok/s | 1.2 GB |
| 27B, all on GPU, on (2026-12-04) | 27/40 | 5.7 | 160 | | |
| 27B, all on GPU, off | 25/40 | 6.4 | 160 | 34 tok/s | 3.2 GB |

Read: agreement moves by about 6 of 40 between runs at temperature 1.0, so these runs can't separate thinking on from off. Time can: thinking off halves the MoE's site steps, and doesn't change the 27B's (it already keeps its site thinking to a sentence). So site agents now run with thinking off when the model setting names the MoE (`siteThinking` in settings overrides it), and the 27B keeps its thinking. Loading the MoE at 90% GPU offload writes faster than full offload while other programs hold GPU memory (`lms load qwen/qwen3.6-35b-a3b --gpu 0.9`). To test the MoE again: close GPU-heavy programs first, and set the model setting to its own name rather than loading it under the 27B's identifier, so the extension can tell which model it is.

## Qwen3.8-27B and MTP drafting (2026-12-05)

Qwen3.8-27B (unsloth UD-Q4_K_M, 16.6 GB) has the same architecture and size as the 3.5-27B in use, plus an MTP layer for drafting tokens. LM Studio turns MTP on by default for a model that has one (`--no-speculative-draft-mtp` turns it off). Same recorded fan search, all at 49,152 context and 4 slots on Vulkan:

| Run | Writing speed | Tokens per site step | Time | Same action as the recording |
|---|---|---|---|---|
| 3.5, one request at a time, 20 site steps | 41 tok/s | 180 | 3.2 min | 16/20 |
| 3.8, MTP off | 41 tok/s | 348 | 4.5 min | 10/20 |
| 3.8, MTP on | 86 tok/s | 337 | 3.1 min | 12/20 |
| 3.5, three at once (the extension's lanes), the same 30 site steps | | 124 | **185 s** | 25/30 |
| 3.8, three at once, MTP off | | 214 | 212 s | 16/30 |
| 3.8, three at once, MTP on | | 201 | 251 s | 17/30 |
| Report step: 3.5 / 3.8 with MTP | 36 / 96 tok/s | 4,427 / ~6,100 | 122 s / 63–77 s | |

Read:
- MTP doubles the writing speed of a single request, and slows three at once: drafting wastes the GPU's time when requests share it. LM Studio sets it at load, not per request.
- 3.8 writes about twice as much per step (longer thinking), so the site agents, most of a search, take 15% longer with MTP off and 36% longer with it on.
- Reports, from the same notes (one request, so n = 3 for 3.5 counting the recording, 2 for 3.8): all four said "wait", correctly. Both 3.5 reports got the 11-fan totals wrong ($695 "before tax" for $534; $539 for $593). One 3.8 report had every total right; the other got its "total" fields $3–14 off its own breakdowns and misread eBay's "C$57.64 total" as a pack of 13 at $4.38 a fan.
- So 3.8 isn't faster here, and its quality edge isn't clear from one search. The extension stays on 3.5; a live search on 3.8 (MTP off) would be the next test.
- Memory after use, 4 slots at 49k: 3.5 21.5 GB, 3.8 21.1 GB (22.1 GB with MTP). llama-server's shared (system RAM) use starts at 0.09 GB after loading and grows to about 0.75 GB during the first requests for every model and setting, the same at 65k context; writing speed is unaffected.

## Reproducing

```
# 1. capture a real search
lms log stream --source model --json > raw.jsonl
# 2. replay it through each model (load one at a time)
node orchestrator/research/moe-ab.mjs raw.jsonl --model qwen/qwen3.5-27b --sample 40 --out ab-27b.json
node orchestrator/research/moe-ab.mjs raw.jsonl --model qwen/qwen3.6-35b-a3b --sample 40 --out ab-moe.json
# site steps only, with thinking off for them (the tuning table)
node orchestrator/research/moe-ab.mjs raw.jsonl --model qwen/qwen3.6-35b-a3b --sample 40 --skip report,check --no-think site --out ab-moe-nothink.json
```

The raw captures stay out of the repo: they hold full page text from signed-in sites.
