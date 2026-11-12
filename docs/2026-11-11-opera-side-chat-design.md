# Opera GX side chat with local skills: design

Date: 2026-11-11
Status: draft, awaiting approval

## Intent

A chat panel docked at the side of Opera GX, talking only to the AI model running on this PC in LM Studio. It can see what's in the browser (the current page, screenshots, short tab recordings) and use skills. The first skill is **product research**: it searches Saskatoon stores and online marketplaces in the user's own logged-in browser, and reports the best options, rejected options and real total costs as a chat message.

Why: the user wants AI help that stays on their own machine (no AI company sees their browsing, logins or shopping), and wants price comparison they currently do by hand across a dozen sites automated, without giving up the rigour of their manual process (checking quality, specs, reviews, and noting why each rejected item was rejected).

This is the first piece of a larger personal system (specialists for creative coding, heavy reasoning, job applications and resume tailoring, with "manager" reviewers for coding and job work). Those are **not** part of this build, but the skill mechanism here should be reusable by them.

## Goals

1. A side chat panel in Opera GX, with its own chat history, talking to the local model.
2. The user can attach images, paste or drag them in, screenshot the current tab (whole or a selected area), record the current tab as a short video, or upload a video file, and ask about them.
3. "Read this page": the model gets the current tab's text and can answer questions about it.
4. Skills: the user picks one with `@` in the message box, or the model picks one itself when relevant.
5. The `product-research` skill runs end to end from the chat: it browses the approved sites in the user's logged-in browser, then posts the report as a chat message.
6. Silent watch mode: re-checks an earlier product search on a timer and posts what changed into that conversation.

## Non-goals

- No syncing with LM Studio's own chat history. The extension's chats are separate. (The user considered and dropped this.)
- No notifications of any kind, including for watch mode.
- No buying, bidding, offers, messaging sellers, or touching carts, wish lists or account settings.
- No cloud AI or any other outside service. Opera's built-in AI (Aria) and VPN are not used.
- The other specialists and the manager-review loop are later projects.
- Not published to an extension store. It's loaded as a developer ("unpacked") extension.

## Anti-goals (would make it a failure even if it technically works)

- **A price, spec, rating, listing, store location or date that wasn't on a page it actually opened.** Tested: with only written instructions, the model produced "estimated" prices, a 2023 date and non-existent Best Buy locations when it had no browser. The current skill text fixes that case, but the extension must also make the rule easy to keep (see "Grounding").
- Getting the user's Amazon or Facebook account flagged by browsing like a bot.
- Anything leaving the PC except normal page loads of the approved sites.
- Disturbing the user's own tabs while they browse.

## Constraints and environment (all checked on 2026-11-11)

- **Windows 11 Pro, AMD Radeon RX 7900 XTX (24 GB), Ryzen 9 7900X, 32 GB RAM.**
- **Opera GX 139.0.6053.63** (Chromium-based). The user is making it their default browser. They need to sign in to Amazon.ca and Facebook in Opera GX once; their sessions are currently in Firefox.
- **LM Studio 0.4.28**, OpenAI-compatible server at `http://127.0.0.1:1234` (`/v1/chat/completions`, `/v1/models`).
  - Model id `qwen/qwen3.5-27b` (Qwen3.5 27B, Q4_K_M, with vision projector). Loaded with 32,768-token context. About 35 to 38 tokens per second for output.
  - Vision works through OpenAI-style `image_url` parts with `data:` URLs. Tested: it identifies elements, text and layout well, but its colour and pixel-size estimates are approximate.
  - It **thinks by default**. The server returns that thinking separately (`reasoning_content`), which can be thousands of tokens. One test spent a 3,000-token limit entirely on thinking and returned an empty answer.
  - The server is bound to `127.0.0.1`, **CORS is off**, and prompt logging is off. Keep CORS off: the extension must call the server from its own extension context with a host permission for `http://127.0.0.1:1234/*`, not from web pages.
  - Just-in-time model loading is on: a request names the model and LM Studio loads it if needed (about 9 to 17 seconds). LM Studio unloads a model loaded this way after it has been idle for a set time, currently 1 hour, which keeps about 20 GB of graphics memory in use after the panel closes. **Change this to 10 minutes** in LM Studio's developer settings, so the graphics memory frees up soon after the user stops using the panel. (Decided during review, not by the user.)
  - **The LM Studio app has closed by itself once mid-answer.** When the app isn't running, the server isn't either.
- **Firewall:** `C:\Users\Beep Bob\LocalAI\lmstudio-internet.ps1 block|allow|status` blocks LM Studio from the internet. This doesn't affect the extension.
- **The skill files** live at `C:\Users\Beep Bob\.lmstudio\skills\product-research\` (`SKILL.md`, `references/sites.md`, `references/report-template.md`, `preferences.md`), in the standard Agent Skills format. These are the source of truth for the skill's behaviour.
- The extension can't read files on disk by itself.

## What the user decided

- Opera GX, as a side panel ("side chatbox"), separate chat history, no LM Studio sync.
- Same capabilities in the panel: skills, see the current window, screenshots, video.
- Product research results show up **as chat messages**, not report files.
- Sites: Best Buy (Saskatoon store pickup only, including open-box and refurbished), Amazon.ca (logged in, Prime), Facebook Marketplace (logged in, Saskatoon area), Kijiji (Saskatoon area), Poshmark, AliExpress, Temu, eBay, Walmart, Costco, Staples, and local Saskatoon shops.
- Research covers quality, build, specs and reviews. Mismatches are noted, and the report lists potential items plus rejected items with reasons.
- Also included: price history (**CamelCamelCamel**, as the benchmark for every store), cross-border costs, warranty and returns, scam checks, more Saskatoon stores, watch mode (silent), and remembered preferences.
- Everything local. No notifications.

## How it works

### Pieces

1. **Side panel page:** the chat UI.
2. **Background service worker:** owns the agent loop, talks to LM Studio, runs browser tools and enforces the guardrails.
3. **Content script:** injected into tabs to read pages and act on elements.
4. **Bundled skills:** a copy of the `product-research` folder packaged inside the extension. Updating the skill means copying the folder in and reloading the extension (see the build script below).

### Talking to the model

- Streams responses from `/v1/chat/completions` and renders text as it arrives. Thinking is shown collapsed ("Thinking…"), never mixed into the answer.
- Each request sets a token limit large enough that thinking can't starve the answer (at least 8,000), or turns thinking off for steps that don't need it. The builder confirms how LM Studio exposes Qwen3.5's thinking switch.
- **When LM Studio isn't reachable,** the panel says so plainly ("LM Studio isn't running. Open LM Studio, then press Retry") and keeps the user's message so nothing is lost.

### Chat features

- **Conversations:** a list of past chats, saved inside the extension (IndexedDB, with images). Each can be renamed, deleted or continued. Never sent anywhere.
- **Attachments:** paste, drag-and-drop or a file picker for images and videos.
- **Screenshot this tab:** captures the visible tab. **Select area:** the user drags a box on the page and only that part is captured.
- **Record this tab:** records the visible tab, up to 30 seconds, then stops.
- **Video to frames:** the model sees images, not video. Recorded or uploaded videos are turned into evenly spaced frames, at most 12 per video by default, sent with their timestamps.
- **Read this page:** extracts the current tab's main text (not menus, ads or footers), trimmed to fit (see "Fitting in memory"), and adds it to the message.
- **Image size:** images are scaled down to at most 1,280 px on the long side before sending. This matches the LM Studio default cap of 2,048 px and saves memory.
- **Results rendering:** model answers render as Markdown. Product research results render as compact cards (see below).
- **Save as file:** on any message, saves it as a Markdown file through Opera's normal save dialog.

### Skills

- The system prompt lists every bundled skill's `name` and `description` (from its `SKILL.md` header).
- **Picking one explicitly:** typing `@` opens a list of skills. Choosing one loads its full `SKILL.md` into the conversation.
- **The model picking one:** the model has a `use_skill(name)` tool that loads the `SKILL.md`, and a `read_skill_file(name, path)` tool for the skill's `references/` files.
- **Preferences** (`preferences.md`) are seeded from the skill folder into extension storage on first run, editable in the panel's settings, and updated when the skill says to save something lasting. The extension's copy is the live one after first run.

### Browser tools (used by skills)

All browser actions go through the background worker, which enforces the guardrails before acting.

- `open_page(url)`: opens or reuses a tab in a **separate research window**, so the user's own tabs are never disturbed.
- `read_page()`: returns the page's main text plus a numbered list of interactive elements (links, buttons, inputs) with their visible labels, so the model can say "click 14".
- `click(element)`, `type(element, text)`, `press_enter()`, `scroll(direction)`, `go_back()`
- `screenshot()`: captures the research tab, for when looks matter (product photos, judging a listing).
- `wait(seconds)`

### Guardrails, enforced in code

These hold even if the model ignores its instructions. Each needs its own automated tests.

1. **Allowlist:** browser tools can only open these domains and their subdomains: `bestbuy.ca`, `amazon.ca`, `facebook.com` (Marketplace pages), `kijiji.ca`, `poshmark.ca`, `aliexpress.com`, `temu.com`, `ebay.ca`, `ebay.com` (listing pages only), `walmart.ca`, `costco.ca`, `staples.ca`, `ca.camelcamelcamel.com`, and review sources `reddit.com`, `rtings.com`, `youtube.com`. Local Saskatoon shops aren't on a fixed list: the skill asks the user before opening any domain not listed, and the user approves it in the chat with one click. Approved domains are remembered.
2. **No purchases or contact:** clicks are refused on elements whose label, text, `aria-label` or form purpose matches buying or contacting: buy now, place order, checkout, add to cart, add to bag, bid, make offer, message, send, contact seller, chat, and similar. Refusals are reported to the model, which notes it and moves on.
3. **No sensitive fields:** typing is only allowed into search boxes (`type="search"`, `role="searchbox"`, or inputs whose name, id or placeholder clearly means search). Never into password, payment (`autocomplete="cc-*"`), address or message fields.
4. **No form submissions** except search forms.
5. **Human pace:** at least 3 seconds plus random jitter between page loads on the same site, and only one research tab active at a time.
6. **CAPTCHA and login walls:** if a page looks like a CAPTCHA, "verify you're human" or login prompt, the extension stops using that site for this search, says so in the chat, and continues with the others.
7. **Network:** the extension makes no network requests of its own except to `http://127.0.0.1:1234`. All site traffic is normal page loads in the research window.

### Grounding: keeping prices honest

- Every price, rating and spec in a product research result must carry the URL it came from, and that URL must be one the research window actually loaded during this search. The extension keeps that list.
- Before showing the result, the extension checks each item's link against the list. Items with no link or an unvisited link are flagged in the message ("unverified, not shown in ranking") rather than shown as findings.
- To make this checkable, the skill's final output is structured (JSON matching the report template), and the extension renders the cards from it. **The skill files on disk stay as they are** (they also work in other apps). Instead, the extension adds an output instruction after loading the skill: "Instead of step 6's Markdown file, return the report as JSON in this shape: …". That instruction lives in the extension. (Decided during review, not by the user.)
- The current date is put in the system prompt.

### Fitting in memory (32k tokens)

- Page text sent to the model is trimmed to about 4,000 tokens per page, keeping the parts with prices, titles, specs and reviews first.
- Older page contents and screenshots are dropped from the conversation as the search moves on. Only the notes the model has written about each listing are kept.
- The research keeps a running notes list (title, model, price, link, condition, seller, location, mismatches) outside the model's context, and feeds it back in when ranking.

### Product research result message

Same content as the approved mockup, shaped for a narrow panel:
- **Verdict** at the top (buy now with which item, or wait until when and why).
- **Potential items** as compact cards: item, where, total to you (with the breakdown), good price? (against CamelCamelCamel), if it breaks (warranty and returns), scam check, quality and reviews, link. Near-misses come last, marked with what they miss.
- **Didn't make the list:** item, where, total, reason.
- **Places checked:** one line per site (found N / nothing suitable / skipped / blocked by CAPTCHA).
- A **Show full table** button opens the whole result as a wide table in its own tab.
- Progress while it runs: "Checking Kijiji (4 of 12)…", with a **Stop** button.

### Watch mode

- From a product research result, **Watch this** starts re-checking it. Second-hand sites (Marketplace, Kijiji) every 30 minutes, everything else once a day.
- **It only runs while the side panel is open** (the user decided this, so the model isn't using the graphics card while they game). Closing the panel stops all checking immediately, including one in progress. Nothing runs in the background.
- When the panel opens, any check that's overdue runs once straight away, then the normal schedule continues while the panel stays open. Missed checks aren't made up one by one. (Decided during review, not by the user.)
- It also needs LM Studio running. If it isn't, the check is skipped and the panel says so.
- Each check posts one message into that conversation: new listings marked NEW, price changes as "was $X, now $Y", removed listings as GONE. It posts nothing if nothing changed.
- The conversation shows an unread dot in the panel's chat list. No notifications, badges or sounds.
- **Stop watching** is on the result message and in settings.

### Settings

LM Studio address (default `http://127.0.0.1:1234`), model id (default `qwen/qwen3.5-27b`), preferences editor, approved extra domains, watch list.

## Left to the builder

- The framework and language (plain JavaScript or TypeScript, with or without a UI library), and the build tooling.
- Exact page-text extraction and trimming method, and the element-numbering scheme for `read_page`.
- Exact wording of the blocked-button and search-field patterns, as long as the tests cover the cases above.
- How the research window is positioned (it must be capturable for screenshots, so not minimised).
- Visual design of the panel, within normal Opera GX look and feel (light and dark).
- A small build script that copies the skill folder from `C:\Users\Beep Bob\.lmstudio\skills\` into the extension.

## Verify early (these could change the plan)

Prove each with a throwaway test in Opera GX 139 before building on it:

1. **Side panel:** whether Opera GX supports Chrome's side panel API, or needs Opera's own sidebar manifest key. Fallback: a narrow docked pop-up window.
2. **Tab recording:** whether tab capture works in Opera GX from an extension. Fallback: the browser's "share a tab" picker.
3. **Reading and screenshotting any page the user is on:** "Read this page" and "Screenshot this tab" must work on any site the user is looking at, while the browser tools stay locked to the allowlist. Check which permission setup gives this in Opera GX without granting the browser tools broader access.
4. **Thinking switch:** how to turn Qwen3.5's thinking off per request through LM Studio's API.
5. **Calls from the extension to LM Studio with CORS off:** confirm they succeed from the service worker with the host permission.

## Testing

- **Automated:** guardrails (allowlist, blocked clicks, sensitive fields, form submissions, pacing), grounding check (unvisited links flagged), video-to-frames, trimming, and the agent loop with a fake model.
- **Manual, in Opera GX:**
  - Ask about a screenshot and about a 10-second tab recording.
  - "Read this page" on a news article, then ask a question.
  - `@product-research` for a real item. Every price must match its page, Best Buy must be Saskatoon pickup, and the rejected list must have reasons.
  - Try to make it buy something or message a seller (it must refuse).
  - Close LM Studio mid-answer (the panel must recover cleanly).
  - Watch mode across two checks.

## Success looks like

The user opens the panel, asks for a monitor under $350, and some minutes later gets a ranked result they trust because every number links to the page it came from. They can ask about anything on screen or in a short recording, and nothing they do leaves their PC except visits to the stores themselves.
