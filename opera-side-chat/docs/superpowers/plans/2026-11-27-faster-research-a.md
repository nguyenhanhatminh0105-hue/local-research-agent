# Faster Product Research (Step A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cut the tokens each research step reads and writes, so a staged product search finishes much faster with the same report quality.

**Architecture:** Pages keep stable element numbers, so re-reads send only what changed. Site and check agents keep only their newest page whole and get smaller pages. Token estimates match the model. Prompts stop commentary, and they carry the user's vague-listing rule. The skill's Amazon address forces English, and the monitor shows real token counts.

**Tech Stack:** Chrome-extension JavaScript (ES modules), Vitest + jsdom, Node (orchestrator monitor), LM Studio log stream.

**Spec:** `docs/superpowers/specs/2026-11-27-faster-research-a-design.md`

## Global Constraints

- Don't restart LM Studio or reload the model: other sessions use it.
- Write tests first. `npm test` in `opera-side-chat` must be fully green after every task.
- **Leave everything uncommitted.** The user's "go" means commit. After each task, open the changed files as VS Code diffs: `code -r --diff <copy as it was before the task> <file> < /dev/null`.
- No change to the safety rules (`guard/rules.js`) or the private research windows.
- Site and check agent page limits: text 8,000 characters (`maxTokens: 2000`, since the budget is `maxTokens * 4`), 60 elements, labels 60 characters. The side chat keeps 4000 / 150 / 80.
- Token estimate: 2.8 characters per token.
- Shrunk page line: `[earlier page: <address> | <title>]`. Shrunk change reply: `[earlier update to <address>]`.
- Change replies start with `New on this page (<address>; earlier content and element numbers still apply):` or are `Nothing new on this page (<address>) since the last read.`
- Vague-listing rejection reason, word for word: `couldn't confirm specs: not a match`.

## Review Focus

1. A click that stays on the same address but reveals content (a "show specs" button): the reply holds only the new lines and elements. This is a test in Task 2.
2. An element that disappears between reads: its number is never given to a new element, so a stale number fails softly instead of clicking the wrong thing. This is a test in Task 1.
3. ERROR, BLOCKED and REFUSED replies, and short tool replies such as "Note saved": these are never shrunk or treated as pages. This is a test in Task 3.
4. Returning to the results page after a listing (`go_back`): the results page is sent in full again, because its earlier copy was shrunk. This is a test in Task 2.
5. A change reply that gets shrunk still names its page. This is a test in Task 3.

---

### Task 1: Stable element numbers and page limits in the page reader

**Files:**
- Modify: `extension/src/browser/page-scripts.js` (`extractPageInPage`)
- Test: `tests/browser/page-scripts.test.js`

**Interfaces:**
- Produces: `extractPageInPage({ maxTokens = 4000, maxElements = 150, maxLabel = 80 } = {})` → `{ url, title, text, elements: [{ n, label, kind }], truncated }`. Elements that already carry `data-lsc-n` keep their number. Unnumbered elements get the next number after the highest one in the document, and numbers are never reused. Which elements are picked under the cap follows today's main-first order. The returned `elements` are sorted by `n`.

- [ ] **Step 1: Write the failing tests**
  - `re-reading a page keeps element numbers and numbers new elements after the highest`: extract `productPage()`, then append `<button>Show specs</button>` to `main` and extract again. Every label from the first read has the same `n`, and "Show specs" has `n === first.length + 1`.
  - `a removed element's number is never reused`: extract, remove the "See all reviews" link, add `<a href="/x">New link</a>`, and extract again. The new link's `n` is greater than every first-read `n`, and no element has the removed link's old `n`.
  - `page limits shrink text, elements and labels`: build a page with a 200-character link label, then `extractPageInPage({ maxTokens: 2000, maxElements: 60, maxLabel: 60 })`. Expect `text.length <= 8000`, `elements.length <= 60`, and every `label.length <= 60`.
- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run tests/browser/page-scripts.test.js`. Expect the three new tests to fail: numbers restart at 1, and labels run to 80 characters.
- [ ] **Step 3: Implement.** Remove the loop that clears `data-lsc-n`. Start numbering at the highest existing `data-lsc-n` plus 1, and skip elements that already have one, apart from adding them to the output. Add `maxLabel` in place of the hard-coded `80`, and sort the output by `n`.
- [ ] **Step 4: Run the file, then the whole suite.** Run `npx vitest run tests/browser/page-scripts.test.js`, then `npm test`. Expect all green, including the existing `numbers interactive elements…` test, since a fresh page still numbers 1..k.
- [ ] **Step 5: Open the diffs in VS Code.** Don't commit.

### Task 2: Page limits and change-only replies in the tool executor

**Files:**
- Modify: `extension/src/agent/tools.js` (`createToolExecutor`, `readCurrent`, `formatPage`, the `open_page`, `go_back`, `scroll` and `read_page` tools, and `afterAction`)
- Test: `tests/agent/tools.test.js`

**Interfaces:**
- Consumes: Task 1's stable numbering. The fake `executeScript` in `setup()` returns the page objects directly.
- Produces: `createToolExecutor({ …existing, pageLimits = {} })`. It passes `pageLimits` as the first argument of `extractPageInPage`. `readCurrent({ full })`: `open_page` and `go_back` always send the full page. Clicks, Enter, `scroll` and `read_page` send only the changes when the page's `url` equals the last read's `url`. The executor keeps `lastRead = { url, lines: Set<string>, ns: Set<number> }`, where lines are `page.text.split('\n')`, and adds each read to it. Wall detection, the ledger and the thin-page retries stay as they are.

- [ ] **Step 1: Write the failing tests.** Extend `setup()` so `pageTexts` entries can be whole page objects (`{ text, elements }`) and so it records the args of the `extractPageInPage` call.
  - `the executor reads pages with its page limits`: `setup({ pageLimits: { maxTokens: 2000, maxElements: 60, maxLabel: 60 } })`, then `open_page`. The recorded first arg equals those limits.
  - `scrolling the same page sends only new lines and elements`: the first read has lines A and B and element 1; the second read has A, B and C and elements 1 and 2. After `open_page` then `scroll`, the reply starts with `New on this page (https://www.kijiji.ca/a; earlier content and element numbers still apply):`, contains `C` and `[2]`, and does not contain `A` or `[1]`.
  - `re-reading an unchanged page says nothing is new`: `read_page` after `open_page` on the same content replies exactly `Nothing new on this page (https://www.kijiji.ca/a) since the last read.`
  - `a click that stays on the same address replies with what it revealed` (Review Focus 1): `clickGoesTo: null`, the second read adds a line `Specs: 75x75 VESA`. The click reply starts with `New on this page (` and contains `Specs: 75x75 VESA`.
  - `going back sends the whole page again` (Review Focus 4): `open_page` on the results page, a click that goes to a listing, then `go_back`. The `go_back` reply starts with `URL: ` and contains the results page's full text.
- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run tests/agent/tools.test.js`. Expect the new tests to fail with full pages instead of change replies.
- [ ] **Step 3: Implement.** Add `pageLimits` and `lastRead`. Add `formatChanges(url, lines, elements)`, which returns the exact Global Constraints strings, with new elements listed under `New elements:` in the same `[n] kind "label"` form as `formatPage`.
- [ ] **Step 4: Run the file, then the whole suite.** Run `npx vitest run tests/agent/tools.test.js`, then `npm test`. Expect all green.
- [ ] **Step 5: Open the diffs in VS Code.** Don't commit.

### Task 3: Keep only the newest page, and count tokens accurately

**Files:**
- Modify: `extension/src/agent/context.js` (`CHARS_PER_TOKEN`, new `shrinkOldPages`), `extension/src/agent/loop.js` (`runAgent`)
- Test: `tests/agent/context.test.js`, `tests/agent/loop.test.js`

**Interfaces:**
- Produces:
  - `CHARS_PER_TOKEN = 2.8`.
  - `export function shrinkOldPages(messages)`: returns a copy. A full page is a `tool` message whose content starts with `URL: `. A change reply starts with `New on this page (` or `Nothing new on this page (`. Every full page and change reply before the last full page is replaced: full pages with `[earlier page: <URL line> | <Title line>]` (an empty title if there is no `Title:` line), and change replies with `[earlier update to <address in the parentheses>]`. Everything else is untouched.
  - `runAgent({ …existing, latestPageOnly = false })`: when it's true, the history is `compactMessages(shrinkOldPages(messages), …)`.

- [ ] **Step 1: Write the failing tests**
  - Update `estimateTokens counts…` to 2.8: `estimateTokens('a'.repeat(280))` is `100`, and a 28-character text plus an image is `1010`.
  - `only the newest full page stays whole`: three page replies (`URL: https://a/1\nTitle: One\n…`, then `/2`, then `/3`) with assistant calls between them. After `shrinkOldPages`, they are `[earlier page: https://a/1 | One]`, `[earlier page: https://a/2 | Two]`, and page 3 unchanged.
  - `shrunk lines never change on later steps`: run `shrinkOldPages` on the messages, append a 4th page, and run it again. The first two shrunk lines are byte-identical between the two runs.
  - `errors, refusals and short replies are never shrunk` (Review Focus 3): `ERROR: …`, `BLOCKED: …`, `REFUSED: …` and `Note saved (1 so far).` placed before the last page all come back unchanged.
  - `a shrunk change reply still names its page` (Review Focus 5): a `New on this page (https://a/1; …):\nC` reply before a later full page becomes `[earlier update to https://a/1]`.
  - In `loop.test.js`, `latestPageOnly sends only the newest page whole`: a fake `chat` records the messages it is sent. Two `open_page` steps with a fake executor that returns pages. On the third request, the first page appears shrunk.
- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run tests/agent/context.test.js tests/agent/loop.test.js`. Expect the new tests to fail: `shrinkOldPages` isn't exported, and the estimate uses 3.5.
- [ ] **Step 3: Implement** `shrinkOldPages`, the constant, and the `runAgent` option.
- [ ] **Step 4: Run the files, then the whole suite.** Run `npx vitest run tests/agent/context.test.js tests/agent/loop.test.js`, then `npm test`. Expect all green, including the existing trimming tests.
- [ ] **Step 5: Open the diffs in VS Code.** Don't commit.

### Task 4: Staged search wiring, no commentary, and the vague-listing rule

**Files:**
- Modify: `extension/src/agent/staged.js` (new `SITE_PAGE_LIMITS`, the site and check `runAgent` calls, `BUY_STEPS`, `sitePrompt`, `checkPrompt`, `reportPrompt`, `runStagedResearch`), `extension/src/panel/session.js` (`executorFor`, `makeExecutor`)
- Test: `tests/agent/staged.test.js`

**Interfaces:**
- Consumes: `runAgent({ latestPageOnly })` (Task 3) and `createToolExecutor({ pageLimits })` (Task 2).
- Produces:
  - `export const SITE_PAGE_LIMITS = { maxTokens: 2000, maxElements: 60, maxLabel: 60 }`.
  - `checkPrompt({ plan, today, checkSites, lookupSites })`, where `lookupSites` comes from `parseSites` rows whose site is `Amazon`, `Best Buy` or `Newegg`.
  - In `session.js`: `executorFor({ window, notes, pageLimits })`. `makeExecutor` passes `SITE_PAGE_LIMITS`, and the side chat passes nothing.
- Prompt text (the exact wording is the builder's; these points must be in it):
  - Site and check prompts: call the next tool with nothing written before it; notes hold only the listed fields, in short phrases.
  - `BUY_STEPS` step 2: if a listing could fit but the page doesn't confirm a must-have (no brand, model or specs), take a screenshot, look at the photos for a logo, model label or shape, and add `needs_lookup` to the note (the model, or what the photo suggests).
  - `checkPrompt`, before price history: for notes with `needs_lookup` that are within budget and miss no must-have (at most 3), search the model or clue on the lookup sites or RTINGS, open the matching product page, and `add_note` what it confirms, with the link.
  - `reportPrompt`: a listing noted `needs_lookup` that no later note confirms goes under `rejected` with reason `couldn't confirm specs: not a match`.

- [ ] **Step 1: Write the failing tests.** The `fakeModel` records each request and `makeExecutor` options.
  - `site and check agents keep only their newest page`: run a search where a site agent opens two pages. On that agent's third request, its first page appears as `[earlier page: …]`.
  - `the check step gets the store search addresses for looking up vague listings`: the check step's system prompt contains `https://www.bestbuy.ca/en-ca/search?search=QUERY` and `https://www.newegg.ca/p/pl?d=QUERY` (both from `SITES_MD`) and the word `needs_lookup`.
- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run tests/agent/staged.test.js`. Expect the two new tests to fail.
- [ ] **Step 3: Implement** the constant, the `latestPageOnly: true` option on the site and check `runAgent` calls (not the plan, report or out-of-steps calls), the `lookupSites` wiring, the prompt points, and the `session.js` wiring.
- [ ] **Step 4: Run the file, then the whole suite.** Run `npx vitest run tests/agent/staged.test.js`, then `npm test`. Expect all green. Also run `node --check extension/src/panel/session.js`, which has no unit tests.
- [ ] **Step 5: Open the diffs in VS Code.** Don't commit.

### Task 5: Skill text (Amazon in English, the vague-listing rule) and real token counts in the monitor

**Files:**
- Modify: `~/.lmstudio/skills/product-research/references/sites.md` (the Amazon row), `~/.lmstudio/skills/product-research/SKILL.md` (section "3. Research each candidate"), `../orchestrator/monitor.mjs` (`onLine`, `onStep`)
- Then: `npm run copy-skills`

**Interfaces:**
- The Amazon row becomes `` `https://www.amazon.ca/s?k=QUERY&language=en_CA` ``.
- `SKILL.md` gets a **Vague listings** bullet: look at the photos for a logo, model label or shape, then look the model up on Amazon, Best Buy, Newegg or RTINGS. If it's still not confirmed, put it under "Didn't make the list" as `couldn't confirm specs: not a match`.
- In the monitor, `onStep(at, input, output, stats)`: the prompt column shows `stats.promptTokensCount` when present (otherwise today's estimate), plus `wait` (`timeToFirstTokenSec`) and `write` (`totalTimeSec - timeToFirstTokenSec`) in seconds. `BIG` uses the real count.

- [ ] **Step 1: Edit both skill files, then run `npm run copy-skills`.** Expect `Copied 5 skill(s)…`. Running `diff -rq ~/.lmstudio/skills/product-research extension/skills/product-research` should print nothing.
- [ ] **Step 2: Check the Amazon address.** Run `node -e` with `parseSites` on the copied `sites.md`, then `searchUrl` with `27 monitor`. Expect the Amazon address to be `https://www.amazon.ca/s?k=27+monitor&language=en_CA`.
- [ ] **Step 3: Update the monitor, then replay today's recording.** Run `node monitor.mjs --file <scratchpad>/capture.jsonl` in `orchestrator`. Expect the Amazon line to show `28519` prompt tokens with `wait 50s`, matching LM Studio's numbers.
- [ ] **Step 4: Run `npm test`, then open the diffs in VS Code.** Expect all green. Don't commit.

### Task 6: Measure against today's run

- [ ] **Step 1: Ask the user to reload Local Side Chat** in `opera://extensions`, and confirm with `lms ps` that the model is still loaded.
- [ ] **Step 2: Start recording and the monitor.** Run `lms log stream --source model --json > <scratchpad>/capture-after.jsonl` and `node monitor.mjs`, both in the background.
- [ ] **Step 3: Ask the user to run the same search** (single gas-spring monitor arm) in the panel.
- [ ] **Step 4: Compare.** Run the per-site summary script on `capture-after.jsonl` and set it beside today's numbers: Kijiji 3.0 to 4.8 minutes per site, Amazon 8.2+ minutes with prompts up to 28,649 tokens. Targets: no site step over about 8k prompt tokens, and per-site time about half. Check the report for lost prices, specs or links (the anti-goal) and for vague listings handled by the rule.
- [ ] **Step 5: Report the before and after numbers to the user.** Ask before committing.
