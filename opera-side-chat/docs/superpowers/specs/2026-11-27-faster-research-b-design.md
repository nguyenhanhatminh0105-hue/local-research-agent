# Faster product research, step B: the code browses, the model judges

2026-11-27. A project, built in phases after step A has been measured. This document plans it; nothing is built yet.

## Why

The user wants product searches as fast as possible in the Opera extension, close to how quickly Claude gets through sites with its browser extension. Step A trims what each model step reads, but the model still drives the browser: about 12 steps per site, and every step writes something. On this PC the model writes about 4 to 8 tokens a second while two agents share it. In the first recorded run, writing took as long as reading (353 s against 316 s over 14 steps).

B cuts the number of model calls instead. The extension's own JavaScript does the mechanical part: open, read, pick out listings, open listings, grab photos. The model is called only to decide things. Target: a 20-site search in about 8 to 15 minutes (a guess until phase 1 is measured), with reports at least as good as today's.

## How one site will run (the code path)

1. **Open the search address.** Same private research window, approved-site list and pacer (3 to 5 seconds between pages on one site) as today.
2. **Read the listings into a table (code).** Each row: title, price, rating and review count, seller, location, delivery or shipping words, link, and where the main photo sits on the page.
3. **Check the table (code).** See "Self-checks". If any check fails, this site runs on today's agent (with A's fixes) for this search, and the panel logs why.
4. **Judge (model call 1, text only).** Input: the table, the must-haves, the budget and the site's rules. Output: `{"open": [row numbers, at most 4], "skip": {"<row>": "<reason>"}, "cheapest_fit": <row or null>}`.
5. **Open the picks (code).** For each, read:
   - the page's structured product data when it has any (schema.org JSON-LD or microdata: name, brand, model, SKU, price, rating);
   - the key text blocks (price, specs, seller, condition, delivery), using today's page reader with a small budget;
   - the main product photo: the largest image in the page's main area, scrolled into view, captured with the research window's screenshot, and cropped to the photo (about 512 px, roughly 300 to 500 tokens).
6. **Notes (model call 2, one per site, not one per listing).** The code pre-fills each note's title, price, currency, link, seller and location from what it read, so the model can't miscopy them. The model adds, for each must-have, met, missed or unknown; condition; scam flags; and `needs_lookup` (the user's vague-listing rule). Photos are attached only when:
   - the listing looks vague (no brand or model in the structured data, and no model-like word in the title), or
   - it's second-hand (the scam check compares the seller's own photo against a stock photo).
7. **The site's one-line result** is built by the code from the counts plus the model's one-line note.

That's 2 model calls per site, against about 12 today. The check step (price history, lookups) and the report step stay as they are after A.

## The listing reader

**Layer 1: a link pattern per site, kept in `sites.md` as data.** Every store's listing pages have a recognisable address. A table row is the largest block around a listing link that contains no other listing. Fields come from inside that block: the title is the link text or heading, the price is the first `$`, `CA$` or `US$` amount, the rating is "x out of 5" or stars, and the seller, location and delivery come from keyword lines. A first guess at the patterns, all to be checked against saved pages in phase 0:

| Site | Listing address contains |
|---|---|
| Amazon | `/dp/` |
| Best Buy | `/en-ca/product/` |
| Kijiji | `/v-` |
| Facebook Marketplace | `/marketplace/item/` |
| Newegg | `/p/` |
| Walmart | `/ip/` |
| eBay | `/itm/` |
| Memory Express | `/Products/` |
| Costco | `.product.` |
| Staples | `/products/` |
| AliExpress | `/item/` |
| Temu | `-g-` |
| Poshmark | `/listing/` |
| r/CanadianHardwareSwap | `/comments/` |

Sponsored listings are kept and marked `sponsored` (my call), so the model can weigh them.

**Layer 2 (phase 3): recipes learned by the model.** See below.

## Self-checks

A table passes when:
- it has at least one row, unless the page says there are no results;
- every row has a title of at least 8 characters, and a link that matches the site's pattern and is on the approved list;
- at least 70% of rows have a price that parses (second-hand sites may show "Free" or no price);
- no link appears twice.

On a failure, the site falls back to the agent. The panel's steps and the monitor show `reader failed on <site>: <which check>`.

## Saved pages for tests

- **A new panel setting, "Save page copies for testing"** (off by default, my call). When it's on, every results page and listing page the code reads is saved in the panel's storage: address, time, the main area's HTML with scripts and styles removed, and any structured data.
- **An "Export test pages" button** downloads them to the Downloads folder. `npm run import-pages` sorts them into `tests/fixtures/pages/<site>/`, which is git-ignored: Marketplace pages include the user's name.
- **The reader's tests run on every saved page:** the checks must pass, with a minimum row count and the main fields present. A store redesign shows up as a failing test instead of a bad report.

## Recipes learned by the model (phase 3)

When layer 1 fails its checks on a site:
1. The code builds an outline of the page's repeated blocks (element path, how many times it repeats, and 80 characters of sample text), about 1 to 2k tokens.
2. The model answers with selectors: `{"card": "...", "title": "...", "price": "...", "link": "...", "seller": "..."}`.
3. The code tests the recipe with the same self-checks. If it passes, it's saved for that site with the date and reused until it fails. A site re-learns at most once per search, and otherwise falls back to the agent.

Recipes are CSS selectors only. They say where to read, so they can't click, type or open anything new.

## Safety (unchanged)

- Same private research windows, approved-site list and pacer.
- The code path never clicks buttons. It opens listing links by address, and those pass the approved-list check like any other address.
- No buy, cart, offer or message action exists in the code path.

## Phases

Each phase gets its own short design check and a test-first plan, and stays uncommitted until "go".

0. **After A is measured:** build page saving, then collect pages from one or two normal searches across all 20 sites. Check the link patterns and how many sites carry structured product data.
1. **Code path for Amazon, Best Buy and Kijiji** (all three provinces), behind a per-site switch in `sites.md` (`reader: on`). Every other site stays on the agent. Measure against A.
2. **The remaining stores:** Walmart, Costco, Staples, Memory Express, Newegg, eBay, Poshmark, AliExpress and Temu. Then Facebook Marketplace, the hardest because its page structure is deliberately messy; it may stay on the agent. Measure.
3. **Self-healing recipes,** and automatic tests on newly saved pages.
4. **Tuning:** with small prompts, try 3 or 4 sites at once instead of 2 (the 64k context and LM Studio's 4 parallel slots should allow it). Try judging several sites' tables in one model call, if that turns out faster. Measure against the targets.

## Measuring

Same recording and per-site summary scripts as step A. Targets:
- about 1.5 minutes or less per code-path site;
- 8 to 15 minutes for a 20-site search;
- reports with at least as many listings carrying a price, specs and a link as today;
- every price traceable to a page (prices come from the code, not the model).

## Non-goals

- New sites.
- Changing the model or LM Studio settings.
- Changing the report's format.

## Anti-goals

- A wrong-but-plausible table reaching the report. The self-checks catch most cases, and the judge step can answer `{"table_wrong": "<why>"}`, which sends the site to the agent.
- Browsing faster than a human pace.
- Any weakening of the safety rules or the private windows.

## Settled after the design check (my calls)

- **Area and delivery rules.** Location and delivery words are optional fields in a row: Kijiji rows often show only a city. The judge applies the site's rules where the row says enough, and can open a listing to check. The notes call applies the rule from the listing page, quoting the delivery words, or rejecting the listing as "pickup only, too far". No self-check requires a location.
- **Province and city rows stay separate sites.** The 3 Kijiji and 5 Marketplace rows each keep their own judge and notes calls (2 calls each), so their tables stay small and they can run side by side. Merging rows, or judging several tables in one call, is phase 4 tuning, decided by measurement. At most 4 listings are opened per row, as today.
- **Notes keep today's format.** Code-path notes are the same objects the agent saves with `add_note`, with the same fields (title, model, price, currency, condition, seller, location, link, a verdict per must-have, `needs_lookup`). They go into the same notes list, so the check step and the report don't change.
- **The model's work runs in the panel page, not the service worker.** Photo cropping uses an ordinary canvas there.
- **Loading pages.** A results page counts as ready when at least one listing link has appeared: check every second, for up to 10 seconds, then run the checks as usual. On pages that load more as you scroll, scroll once if fewer than 8 rows appear. A page that never fills in fails the checks and falls back.
- **Falling back.** It happens once per site per search, for a failed check or the judge's `table_wrong`. The agent starts again from the search address in the same window. Fallback time counts in the measurements.
- **Measuring tools move into the repo.** Phase 0 turns today's scratch scripts (the recording breakdown and the per-site summary) into `orchestrator/runstats.mjs`. The benchmark is the same single gas-spring monitor arm search, compared first against step A's measured run.
- **Phase 0 gate.** Step A must be measured first.
- **`sites.md` layout.** Link patterns and the per-site switch go in a new `## Listing links` table (`| Site | Listing address contains | Reader |`), separate from the search-address table, so today's parsing of search addresses is untouched. Loose patterns (Newegg `/p/`, Temu `-g-`) are fine until phase 0 checks them.
- **Page saving** is a new section in the panel's existing Settings screen.
- **Photo capture is a phase 0 test.** The research window takes focus when it opens, so screenshots work then. Whether they still work for a window behind others, with 2 to 4 sites running, hasn't been tested in Opera. Phase 0 checks it before anything depends on it.

## Left to the builder

- How each field is found inside a listing block (keyword lists, price formats).
- The outline format for recipe learning.
- The exact JSON field names, apart from those given above.
