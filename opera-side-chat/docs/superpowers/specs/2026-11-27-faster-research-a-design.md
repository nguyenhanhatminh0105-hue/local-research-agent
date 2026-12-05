# Faster product research, step A: smaller prompts, less writing

2026-11-27. A small change, a few hours of work.

## Why

A 20-site search was on track to take about an hour and a half: Best Buy alone took 7.6 minutes. The user wants searches as fast as possible in the Opera extension, close to how fast Claude gets through sites with its browser extension. This change is step A. Step B, where the code reads listings and the model only judges, comes after A has been measured, one site at a time.

What the recorded run showed (14 site-agent steps, Amazon and Best Buy):
- Every step re-read its whole prompt. An Amazon step was 28,519 tokens and waited 50 seconds before the first word. The one step whose prompt only grew at the end waited 1 second.
- About 93% of the Amazon prompt was three whole pages. Instructions plus the tool list were about 5,000 of 80,000 characters.
- The last 3 pages are always kept in full, whatever the budget. A re-read of the same page sent it again while the old copy stayed.
- Pages are large: Amazon fills the 16,000-character text limit, and the buttons-and-links list adds 7,000 to 8,600 characters. On Best Buy search pages that list was 4,900 of 6,300 characters.
- Writing was half the time: 1,613 tokens written took 353 seconds, against 316 seconds for reading 199k prompt tokens. The Best Buy agent wrote 200 to 700 characters of commentary before acting.
- Token counts were estimated at 3.5 characters per token, but real pages ran 2.8 to 3.2.
- Signed-out Amazon showed French pages in the private window.

## Goals

1. **Only the newest page stays whole** in site and check agents. When a new full page arrives, earlier full pages, and any partial replies that came after them, become one line: `[earlier page: <address> | <title>]`. Lines that have been shrunk never change again, so the start of the prompt stays the same from step to step and LM Studio can reuse it.
2. **Re-reading a page sends only what changed.** Button and link numbers stay the same across reads of the same page: elements that already have a number keep it, and new ones get the next numbers. The numbering starts over when the address changes. `scroll` and `read_page` on the same address reply with only the new text lines and new elements, headed "New on this page (earlier content and element numbers still apply)", or "Nothing new on this page since the last read."
3. **Smaller pages for site and check agents:** text 16,000 → 8,000 characters, buttons and links 150 → 60, labels 80 → 60 characters. The side chat's single conversation keeps today's sizes.
4. **Token estimates at 2.8 characters per token**, matching what this model measured.
5. **No commentary:** site and check agents call the next tool with nothing written before it, and notes hold only the listed fields, in short phrases.
6. **Amazon in English:** add `&language=en_CA` to the Amazon search address in `sites.md`.
7. **Vague listings** (the rule the user confirmed):
   - Site agent: when a listing could fit but the page doesn't confirm a must-have (no brand, model or specs), it takes a screenshot to look at the photos for a logo, model label or shape. Then it saves the note with `needs_lookup`: the model, or what the photo suggests.
   - Check step: before price history, it looks up `needs_lookup` notes on Amazon, Best Buy or Newegg product pages, or on RTINGS. It only does this for listings that would otherwise make the shortlist (within budget, no must-have missed), at most 3, and saves what it confirms.
   - Report: a listing whose must-haves are still unconfirmed goes under `rejected` with the reason "couldn't confirm specs: not a match".
   - `SKILL.md` gets the same rule, for the single-conversation mode.

## Non-goals

- Step B (code reads listings, the model judges): next, after A is measured.
- Searching fewer sites (option C).
- Changing LM Studio or the model's settings.
- Changing the side chat's single conversation, beyond goal 4.

## Anti-goals

- Faster but worse reports: losing prices, specs, links or listings that a full page would have shown.
- Any change to the safety rules or the private research windows.

## Constraints

- Other Claude sessions use LM Studio. Don't restart it or reload the model.
- A search is running in the panel now, on the code it already loaded. Changes take effect when the user reloads the extension.
- Write tests first. Keep the whole suite green. Leave everything uncommitted, and show the changes as VS Code diffs.

## Approaches

- **A, trim only (picked):** same agent design, with smaller and steadier prompts and less writing. Small and low risk, and the fallback agent needs these fixes anyway. Rough guess: 30 to 40 minutes for 20 sites.
- **B, the code browses and the model judges (next):** about 2 to 4 model calls per site instead of about 12. Readers check themselves, and the model re-learns a site's recipe when its reader breaks. Bigger, and it needs real saved pages from each site. Built site by site after A.
- **C, fewer sites per search (not now):** fastest to build, but it loses coverage.

## Measuring it

After the user reloads the extension, re-run the same monitor-arm search and compare it with today's recording using the same scripts. Targets: no site-agent step over about 8k prompt tokens, and per-site time about half of today's. The orchestrator's monitor will show LM Studio's real prompt-token count and the waiting and writing seconds (my call).

## Left to the builder

- Exact prompt wording.
- How "new lines" are matched (exact line text).
- The shrunk-page line format.
