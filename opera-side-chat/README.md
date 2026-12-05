# Local Side Chat for Opera GX

A side-panel chat that talks only to the AI model running on this PC in LM Studio. It can look at screenshots, tab recordings and the page you're on, and it can use skills. The first skill, `product-research`, searches stores in a separate research window and reports back in the chat.

Nothing is sent to any AI company. The extension itself only connects to LM Studio at `http://127.0.0.1:1234`.

## Install

1. Copy the skills into the extension. From a fresh clone, use the repo's own copy in `skills/`:

   ```
   cd opera-side-chat
   npm install
   npm run copy-skills -- ../skills
   ```

   For your shopping preferences, copy `skills/product-research/preferences.example.md` to `preferences.md` first, or set them later in the panel's Settings.
2. Open `opera://extensions` in Opera GX.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose `opera-side-chat\extension`.
5. Click **Details** on Local Side Chat and turn on **Allow in private mode**. Research runs in private windows and stops if this is off.
6. Click the extension's toolbar button, or its icon in Opera's sidebar, to open the panel.

Before the first product search:

- Open **LM Studio** and leave it running. The panel tells you if it can't reach it. LM Studio can run with no window (only its tray icon); the panel only needs its server, which `lms server start` turns on.
- Sign in to **Facebook** in Opera GX once, so Marketplace works. Every other site is searched signed out (see "Private research" below).
- Keep Opera's built-in AI (**Aria**) and **VPN** switched off. Both send data to Opera's servers.

The first time you take a screenshot, record, read a page or start a product search, Opera asks for permission to see pages. Say yes once.

## Using it

- **Chat:** type and press Enter. Shift+Enter adds a line.
- **Think:** the model thinks before answering. Slower, usually better. Untick it for quick answers.
- **Buttons under the message box:** attach an image or video, screenshot this tab, screenshot part of this tab, record this tab (up to 30 seconds), read this page.
- **Skills:** type `@` and pick one, for example `@product-research 27 inch 1440p monitor under $350`.
- **Several searches in one message:** start each one with `@product-research` (one per line). They run one after the other, each with its own report, so you can queue them and walk away. Stop ends the queue.
- **Product research** opens a separate small window and browses there. Leave that window alone while it works. The result arrives as a chat message. **Show full table** opens it wide in a tab. **Save as file** saves a copy.
- **Closing the panel:** chats and searches run in the extension's background, so you can close the panel and they keep going. Open it again to see the progress so far, or the finished answer (a chat that finished while you were away gets the unread dot). A search can't ask you to allow a new site while the panel is closed, so it skips that site. Reloading the extension or closing Opera stops a search.
- **Watch this** (on a research result) re-checks the search while the panel is open: second-hand sites every 30 minutes, everything else daily. Updates appear as new chat messages. Closing the panel stops watch mode (but not a search you started).

## How a product search runs

A new `@product-research` request runs in small steps instead of one long conversation (which used to re-send 20 to 26k tokens on every step and could run out of room before writing its report):

1. **Plan:** the model reads your request and the skill and writes down the must-haves, the budget, the search words and any sites to skip. If something is missing it asks you instead.
2. **Sites:** one short agent per shopping site, two at a time, each in its own small research window. Each one searches, opens the promising listings and saves notes. None of them sees another site's pages.
3. **Check:** one agent looks up price history and an independent review for the best candidates.
4. **Report:** the model writes the report from the notes alone.

Two agents at once need the model loaded with a 64k context in LM Studio:

```
lms load qwen/qwen3.5-27b --context-length 65536
```

With a 32k context, set `researchConcurrency` to 1 (or turn the steps off with `stagedResearch: false`) in the panel's saved settings. Follow-up messages and **Watch this** re-checks still use a single conversation.

To watch what the model is doing step by step (prompt sizes, each action, and warnings when it repeats itself or gets cut off), run `node monitor.mjs` in `orchestrator`.

## Private research

Research windows are private (incognito) windows, so stores can't tie searches to your accounts, the visits stay out of your Opera history, and they don't shape the ads or prices you see later. Private windows close when a turn finishes, so each search starts with no cookies.

- **Facebook Marketplace and Reddit are the exceptions.** Marketplace doesn't work signed out and Reddit shows a human check in private windows, so they open in a second, normal research window with your sign-in. The list is `SIGN_IN_DOMAINS` in `extension/src/guard/rules.js`. Account actions (vote, join, follow, reply, share, report) are blocked on every site.
- **Amazon is signed out,** so it shows regular prices, not Prime prices. Reports say when a Prime price or delivery may be better.
- **If a private window can't be opened,** the turn stops with a message saying why. It never falls back to a normal window.
- Private windows hide your cookies and history, not your IP address. All private windows share one session until the last one closes, including any you opened yourself.

## What it will not do

These are enforced in code, not just in the instructions:

- Open any site that isn't on the approved list (it asks you before adding one).
- Browse a site in a normal, signed-in window, except Facebook Marketplace.
- Click buy, cart, checkout, bid, offer or message buttons, or any Apply / Easy Apply / Submit application button on job sites (job boards are on the approved list for reading postings only).
- Type into anything except search boxes.
- Show a listing as a finding unless it links to a page it actually opened. Others are marked "Unverified".

## Changing the skill

The skill's files live in `%USERPROFILE%\.lmstudio\skills\product-research\`. After editing them:

```
cd "opera-side-chat"
npm run copy-skills
```

Then press **Reload** on the extension in `opera://extensions`. Your shopping preferences are edited in the panel's Settings instead; the panel keeps its own copy.

To refresh the public copy in the repo's `skills/` folder (product-research, coding and design; never `preferences.md` or other skills), run `npm run snapshot-skills`.

## Keeping LM Studio offline

```
powershell -ExecutionPolicy Bypass -File "lmstudio-internet.ps1" block
```

Use `allow` to download a model or update LM Studio, and `status` to check. This doesn't affect the extension.

## For development

```
npm install
npm test
```

Tests cover the safety rules, the LM Studio connection, storage, page reading, the report checks, the agent loop, the staged search, the background runner and watch-mode timing. The parts that need a real browser (screenshots, recording, the panel itself) are checked by hand in Opera GX.
