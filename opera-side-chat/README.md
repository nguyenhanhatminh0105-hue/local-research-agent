# Local Side Chat for Opera GX

A side-panel chat that talks only to the AI model running on this PC in LM Studio. It can look at screenshots, tab recordings and the page you're on, and it can use skills. The first skill, `product-research`, searches stores in a separate research window and reports back in the chat.

Nothing is sent to any AI company. The extension itself only connects to LM Studio at `http://127.0.0.1:1234`.

## Install

1. Open `opera://extensions` in Opera GX.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose `C:\Users\Beep Bob\LocalAI\opera-side-chat\extension`.
4. Click the extension's toolbar button, or its icon in Opera's sidebar, to open the panel.

Before the first product search:

- Open **LM Studio** and leave it running. The panel tells you if it can't reach it.
- Sign in to **Amazon.ca** and **Facebook** in Opera GX once, so searches use your Prime prices and Marketplace.
- Keep Opera's built-in AI (**Aria**) and **VPN** switched off. Both send data to Opera's servers.

The first time you take a screenshot, record, read a page or start a product search, Opera asks for permission to see pages. Say yes once.

## Using it

- **Chat:** type and press Enter. Shift+Enter adds a line.
- **Think:** the model thinks before answering. Slower, usually better. Untick it for quick answers.
- **Buttons under the message box:** attach an image or video, screenshot this tab, screenshot part of this tab, record this tab (up to 30 seconds), read this page.
- **Skills:** type `@` and pick one, for example `@product-research 27 inch 1440p monitor under $350`.
- **Product research** opens a separate small window and browses there. Leave that window alone while it works. The result arrives as a chat message. **Show full table** opens it wide in a tab. **Save as file** saves a copy.
- **Watch this** (on a research result) re-checks the search while the panel is open: second-hand sites every 30 minutes, everything else daily. Updates appear as new chat messages. Closing the panel stops everything.

## What it will not do

These are enforced in code, not just in the instructions:

- Open any site that isn't on the approved list (it asks you before adding one).
- Click buy, cart, checkout, bid, offer or message buttons.
- Type into anything except search boxes.
- Show a listing as a finding unless it links to a page it actually opened. Others are marked "Unverified".

## Changing the skill

The skill's files live in `C:\Users\Beep Bob\.lmstudio\skills\product-research\`. After editing them:

```
cd "C:\Users\Beep Bob\LocalAI\opera-side-chat"
npm run copy-skills
```

Then press **Reload** on the extension in `opera://extensions`. Your shopping preferences are edited in the panel's Settings instead; the panel keeps its own copy.

## Keeping LM Studio offline

```
powershell -ExecutionPolicy Bypass -File "C:\Users\Beep Bob\LocalAI\lmstudio-internet.ps1" block
```

Use `allow` to download a model or update LM Studio, and `status` to check. This doesn't affect the extension.

## For development

```
npm install
npm test
```

Tests cover the safety rules, the LM Studio connection, storage, page reading, the report checks, the agent loop and watch-mode timing. The parts that need a real browser (screenshots, recording, the panel itself) are checked by hand in Opera GX.
