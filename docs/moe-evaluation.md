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
| Replies that hit the 8k-token limit | **0** | 1 (eBay: thinking looped, no result) |

What happened:

- **Slower overall, not faster.** Each call was faster, but the MoE wrote twice as many tokens (mostly thinking), and its single slot meant site agents waited for each other. Its live writing speed was also less than half the offline 153 tok/s. The likeliest cause is the browser and a video sharing the GPU's last gigabyte with a model that needs 23.2 of 24 GB (not verified).
- **Less thorough.** Its site agents saved 8 notes against the 27B's 29, and the report had no candidates at all. The Amazon listings the 27B ranked ($54 to $68 per fan) never appeared. It did note three Best Buy listings, including a TL LCD Wireless 140 at $43.68, which the 27B's run didn't report.
- **One thinking loop.** Writing eBay's closing line, it repeated the same paragraph until the 8,000-token limit and never answered. That cost two minutes and the site's result. The 27B didn't do this at its default settings.

**Decision:** the dense 27B stays as the agent's model. The MoE's speed only shows up in isolated replays: in the real pipeline its memory needs remove the parallelism, and its shorter browsing finds less. Things to try before testing it again: thinking off for site agents' closing lines, a lower token cap on those lines, and a loop stop in the streaming client.

## Reproducing

```
# 1. capture a real search
lms log stream --source model --json > raw.jsonl
# 2. replay it through each model (load one at a time)
node orchestrator/research/moe-ab.mjs raw.jsonl --model qwen/qwen3.5-27b --sample 40 --out ab-27b.json
node orchestrator/research/moe-ab.mjs raw.jsonl --model qwen/qwen3.6-35b-a3b --sample 40 --out ab-moe.json
```

The raw captures stay out of the repo: they hold full page text from signed-in sites.
