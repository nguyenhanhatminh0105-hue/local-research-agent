# Opera GX Side Chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Manifest V3 extension for Opera GX that gives a side-panel chat with the local LM Studio model, with screenshots, tab recordings, page reading, skills, and the `product-research` skill running in a guarded research window.

**Architecture:** Plain ES-module JavaScript, no bundler. The side panel page owns everything that talks to the model: the chat, the agent loop, browser tools and watch mode. So **closing the panel stops all model work** (research and watch mode), which matches the user's "nothing runs when it's closed" decision. The service worker only opens the panel. Page reading and clicking happen through functions injected with `chrome.scripting.executeScript`. Guardrails are pure functions checked by the tool executor before every browser action.

**Tech Stack:** JavaScript (ES2022 modules), Chrome extension APIs (MV3) in Opera GX 139, IndexedDB, Vitest 2.1.9 + jsdom 25.0.1 + fake-indexeddb 6.0.0 for tests, vendored `marked` 15.0.7 and `dompurify` 3.2.4 for Markdown rendering. Node 24 for tests and the build script only.

**Spec:** `C:\Users\Beep Bob\LocalAI\docs\2026-11-11-opera-side-chat-design.md`

**Deviation from spec, called out for the reviewer:** the spec puts the agent loop in the background service worker. This plan puts it in the side panel page. MV3 service workers get stopped when idle, which would break 20-to-40-minute research runs. And the user wants model work to stop whenever the panel is closed. Consequence: a product search also stops if the panel is closed. The partial notes are kept and the run can be restarted.

## Global Constraints

- Project root: `C:\Users\Beep Bob\LocalAI\opera-side-chat\`. Extension files in `extension/`, tests in `tests/`, build script in `scripts/`.
- Target browser: Opera GX 139.0.6053.63, loaded unpacked from `opera://extensions` with Developer mode on.
- LM Studio defaults: base URL `http://127.0.0.1:1234`, model `qwen/qwen3.5-27b`, context 32,768 tokens. Both are editable in settings.
- The extension's only network destination of its own is the LM Studio base URL. No other `fetch` anywhere. Site traffic only happens as page loads in the research window.
- Requests to the model use `max_tokens` of at least 8000 when thinking is on.
- Thinking is shown collapsed and never mixed into the answer.
- Images are scaled to at most 1280 px on the long side. Recordings stop at 30 seconds. Videos become at most 12 frames, sent with timestamps.
- Page text sent to the model is at most 4,000 tokens per page, estimated at 4 characters per token. `read_page` lists at most 150 interactive elements.
- Human pace: at least 3,000 ms plus 0 to 2,000 ms of random jitter between page loads on the same site. One research tab at a time.
- Watch mode: second-hand sites (Marketplace, Kijiji) every 30 minutes, everything else every 24 hours, **only while the panel is open**. No notifications, badges or sounds.
- The skill files in `C:\Users\Beep Bob\.lmstudio\skills\` are never modified by the extension or the build script.
- Git: repo-local identity `nguyenhanhatminh0105-hue <254427309+nguyenhanhatminh0105-hue@users.noreply.github.com>`. No Claude or Co-Authored-By trailers. Small commits. No pushing.
- User-facing text uses plain language. The LM Studio-down message reads exactly: `LM Studio isn't running. Open LM Studio, then press Retry.`

## Review Focus

1. **A huge page** (Marketplace with infinite scroll, thousands of elements): extraction must stay within 4,000 tokens and 150 elements, and not freeze the tab. Tested in Task 7.
2. **The model returns a malformed report** (Markdown fences, prose around the JSON, missing fields): the chat shows a readable error and the raw text, and doesn't crash. Tested in Task 8.
3. **LM Studio quits mid-answer** (it has happened): the partial answer is kept, the exact down message appears, and Retry resends. Tested in Task 4 (client) and Task 12 (manual).
4. **A stale element number** after the page changed: the tool returns "element N not found, call read_page again" instead of throwing. Tested in Task 9.
5. **The user closes the research window mid-run:** the next browser tool reopens it instead of failing. Tested in Task 9.

---

### Task 1: Spike: prove the risky browser features in Opera GX (throwaway)

Manual task needing the user. Nothing from it is kept except `docs/spike-results.md`.

**Files:**
- Create: `C:\Users\Beep Bob\LocalAI\spike\manifest.json`, `spike\background.js`, `spike\panel.html`, `spike\panel.js`
- Create: `C:\Users\Beep Bob\LocalAI\opera-side-chat\docs\spike-results.md`

**Checks** (each gets a button in `panel.html` that prints its result on the page):
1. **Side panel:** the manifest declares both `"side_panel": {"default_path": "panel.html"}` with the `sidePanel` permission, and Opera's `"sidebar_action": {"default_panel": "panel.html", "default_title": "Local chat"}`. Record which one shows the panel.
2. **LM Studio call with CORS off:** `fetch('http://127.0.0.1:1234/v1/models')` from the panel page, with `host_permissions: ["http://127.0.0.1:1234/*"]`. Record whether it succeeds.
3. **Tool calling:** POST `/v1/chat/completions` with model `qwen/qwen3.5-27b`, a `tools` array containing one function `get_time` (no parameters), and the user message "What time is it? Use the tool." Record whether the response has `tool_calls`, and the exact shape.
4. **Thinking off:** try, in order, `"chat_template_kwargs": {"enable_thinking": false}`, then `"reasoning": {"effort": "none"}`, then the text `/no_think` appended to the system message. Record which one returns an empty `reasoning_content`.
5. **Tab recording:** `chrome.tabCapture.getMediaStreamId({targetTabId})` from the panel, then `navigator.mediaDevices.getUserMedia({video: {mandatory: {chromeMediaSource: 'tab', chromeMediaSourceId: id}}})`, record 5 seconds with `MediaRecorder`, and show the result in a `<video>`. Fallback to test if that fails: `navigator.mediaDevices.getDisplayMedia({video: true})`.
6. **Any-page access:** with `"optional_host_permissions": ["<all_urls>"]`, call `chrome.permissions.request({origins: ['<all_urls>']})` from a button click, then `chrome.tabs.captureVisibleTab` and `chrome.scripting.executeScript` on the user's current tab (try a news site). Record whether both work.
7. **Unfocused research window:** `chrome.windows.create({url: 'https://www.kijiji.ca', focused: false, state: 'normal', width: 1280, height: 900})`, then `chrome.tabs.captureVisibleTab(windowId)`. Record whether the screenshot works while the window isn't focused.

- [ ] **Step 1: Write the spike extension** with the seven buttons above.
- [ ] **Step 2: The user loads `C:\Users\Beep Bob\LocalAI\spike` in `opera://extensions`** (Developer mode, Load unpacked), with LM Studio running, and clicks each button.
- [ ] **Step 3: Record results** in `docs/spike-results.md`: one line per check with works / fails / fallback used, plus the exact tool-call response shape and the thinking-off option that worked.
- [ ] **Step 4: Adjust the plan if needed:**
  - Check 1 decides the manifest key in Task 2.
  - Check 4 decides `THINKING_OFF_PARAMS` in Task 4.
  - Check 5 decides `recordTab()` in Task 11.
  - Check 7 failing means `screenshot()` in Task 9 briefly focuses the research window before capturing.
  - If check 2 or 3 fails, stop and ask the user, because the design depends on them.

---

### Task 2: Project scaffold and empty panel

**Files:**
- Create: `opera-side-chat/package.json`, `opera-side-chat/vitest.config.js`, `opera-side-chat/.gitignore`
- Create: `opera-side-chat/extension/manifest.json`, `extension/background.js`, `extension/sidepanel.html`, `extension/sidepanel.css`, `extension/src/panel/app.js`
- Create: `opera-side-chat/extension/vendor/marked.esm.js`, `extension/vendor/purify.es.mjs` (copied from `node_modules/marked/lib/marked.esm.js` and `node_modules/dompurify/dist/purify.es.mjs`)
- Test: `opera-side-chat/tests/manifest.test.js`

**Interfaces:**
- Produces: `npm test` runs Vitest. The manifest grants the permissions later tasks use.

- [ ] **Step 1: `git init` in `C:\Users\Beep Bob\LocalAI`**, then set the repo-local identity from Global Constraints. `.gitignore` covers `node_modules/`, `opera-side-chat/extension/skills/`, `spike/`.
- [ ] **Step 2: Write `package.json`** with devDependencies `vitest@2.1.9`, `jsdom@25.0.1`, `fake-indexeddb@6.0.0`, `marked@15.0.7`, `dompurify@3.2.4`, `"type": "module"`, and scripts `"test": "vitest run"` and `"copy-skills": "node scripts/copy-skills.mjs"`. Run `npm install`, then copy the two vendor files.
- [ ] **Step 3: Write the failing test** `tests/manifest.test.js`:

```js
import manifest from '../extension/manifest.json' with { type: 'json' };
const ALLOWED = ['bestbuy.ca','amazon.ca','facebook.com','kijiji.ca','poshmark.ca','aliexpress.com','temu.com','ebay.ca','ebay.com','walmart.ca','costco.ca','staples.ca','ca.camelcamelcamel.com','reddit.com','rtings.com','youtube.com'];
test('manifest is MV3 with required permissions', () => {
  expect(manifest.manifest_version).toBe(3);
  for (const p of ['storage','unlimitedStorage','tabs','scripting','tabCapture','downloads']) expect(manifest.permissions).toContain(p);
  expect(manifest.host_permissions).toContain('http://127.0.0.1:1234/*');
  expect(manifest.optional_host_permissions).toEqual(['<all_urls>']);
});
test('every allowlisted domain has a host permission', () => {
  for (const d of ALLOWED) expect(manifest.host_permissions.some(h => h.includes(d))).toBe(true);
});
test('no other http hosts', () => {
  const extra = manifest.host_permissions.filter(h => !h.includes('127.0.0.1') && !ALLOWED.some(d => h.includes(d)));
  expect(extra).toEqual([]);
});
```

- [ ] **Step 4: Run** `npm test`. Expected: FAIL, because `manifest.json` doesn't exist.
- [ ] **Step 5: Write `manifest.json`:** name "Local Side Chat", version "0.1.0", the permissions above, `host_permissions` of `https://*.<domain>/*` and `https://<domain>/*` for each allowlisted domain plus the LM Studio URL, `optional_host_permissions: ["<all_urls>"]`, and `background: {service_worker: "background.js", type: "module"}`. Use the side panel key that worked in spike check 1. `background.js` opens the panel when the toolbar button is clicked (`chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: true})` if `side_panel` is used). `sidepanel.html` loads `sidepanel.css` and `src/panel/app.js` as a module, and shows the heading "Local chat". `sidepanel.css` follows `prefers-color-scheme` (light and dark).
- [ ] **Step 6: Run** `npm test`. Expected: PASS.
- [ ] **Step 7: Manual check:** load `opera-side-chat/extension` unpacked in Opera GX. Clicking the toolbar button opens the side panel showing "Local chat".
- [ ] **Step 8: Commit** with message `scaffold side chat extension`.

---

### Task 3: Guardrails

**Files:**
- Create: `extension/src/guard/rules.js`, `extension/src/guard/pacer.js`
- Test: `tests/guard/rules.test.js`, `tests/guard/pacer.test.js`

**Interfaces:**
- Produces:
  - `ALLOW_RULES: Array<{domain: string, pathPrefix?: string}>`. This is the allowlist from Task 2's test, with `facebook.com` limited to `pathPrefix: '/marketplace'` and `ebay.com` to `'/itm/'`.
  - `isAllowedUrl(url: string, extraDomains: string[] = []): boolean`. Allows only `https:`, the domain itself or its subdomains, the path prefix if one is set, and any user-approved extra domains.
  - `ElementDesc = {tag, type, role, label, name, id, placeholder, autocomplete, inForm: boolean, formIsSearch: boolean}`
  - `clickVerdict(d: ElementDesc): {allowed: boolean, reason?: string}`
  - `typeVerdict(d: ElementDesc): {allowed: boolean, reason?: string}`. This is also used for `press_enter` (submitting).
  - `detectWall({url, title, text}): null | 'captcha' | 'login'`
  - `class Pacer { constructor({minGapMs = 3000, jitterMs = 2000, now = Date.now, sleep, random = Math.random}); wait(hostname: string): Promise<void> }`

- [ ] **Step 1: Write the failing tests.** `tests/guard/rules.test.js`:

```js
import { isAllowedUrl, clickVerdict, typeVerdict, detectWall } from '../../extension/src/guard/rules.js';
const el = (o) => ({ tag: 'button', type: '', role: '', label: '', name: '', id: '', placeholder: '', autocomplete: '', inForm: false, formIsSearch: false, ...o });

test('allowlist', () => {
  expect(isAllowedUrl('https://www.bestbuy.ca/en-ca/product/123')).toBe(true);
  expect(isAllowedUrl('https://www.facebook.com/marketplace/saskatoon/search?query=monitor')).toBe(true);
  expect(isAllowedUrl('https://www.facebook.com/messages/t/123')).toBe(false);
  expect(isAllowedUrl('https://www.ebay.com/itm/123')).toBe(true);
  expect(isAllowedUrl('https://www.ebay.com/sch/i.html')).toBe(false);
  expect(isAllowedUrl('http://www.amazon.ca/')).toBe(false);
  expect(isAllowedUrl('https://evilamazon.ca/')).toBe(false);
  expect(isAllowedUrl('https://amazon.ca.evil.com/')).toBe(false);
  expect(isAllowedUrl('https://shop.example.ca/')).toBe(false);
  expect(isAllowedUrl('https://shop.example.ca/', ['shop.example.ca'])).toBe(true);
  expect(isAllowedUrl('not a url')).toBe(false);
});

test('blocked clicks', () => {
  for (const label of ['Buy Now', 'Buy it now', 'Place your order', 'Proceed to checkout', 'Add to Cart', 'Add to bag', 'Place bid', 'Make Offer', 'Message seller', 'Send', 'Contact seller', 'Chat with seller'])
    expect(clickVerdict(el({ label })).allowed).toBe(false);
  for (const label of ['Search', 'Next page', 'See more reviews', 'Sort by: Price low to high', 'PayPal Credit info', '27" Monitor LG 27GR75Q'])
    expect(clickVerdict(el({ label })).allowed).toBe(true);
  expect(clickVerdict(el({ tag: 'input', type: 'submit', label: 'Submit', inForm: true, formIsSearch: false })).allowed).toBe(false);
  expect(clickVerdict(el({ tag: 'input', type: 'submit', label: 'Go', inForm: true, formIsSearch: true })).allowed).toBe(true);
});

test('typing only into search boxes', () => {
  expect(typeVerdict(el({ tag: 'input', type: 'search' })).allowed).toBe(true);
  expect(typeVerdict(el({ tag: 'input', type: 'text', name: 'q' })).allowed).toBe(true);
  expect(typeVerdict(el({ tag: 'input', type: 'text', placeholder: 'Search Amazon.ca' })).allowed).toBe(true);
  expect(typeVerdict(el({ tag: 'input', role: 'searchbox' })).allowed).toBe(true);
  expect(typeVerdict(el({ tag: 'input', type: 'password', name: 'search' })).allowed).toBe(false);
  expect(typeVerdict(el({ tag: 'input', type: 'text', autocomplete: 'cc-number', name: 'q' })).allowed).toBe(false);
  expect(typeVerdict(el({ tag: 'input', type: 'email' })).allowed).toBe(false);
  expect(typeVerdict(el({ tag: 'textarea', placeholder: 'Write a message' })).allowed).toBe(false);
  expect(typeVerdict(el({ tag: 'input', type: 'text', name: 'address1' })).allowed).toBe(false);
});

test('walls', () => {
  expect(detectWall({ url: 'https://www.amazon.ca/errors/validateCaptcha', title: 'Amazon.ca', text: '' })).toBe('captcha');
  expect(detectWall({ url: 'https://www.temu.com/', title: '', text: 'Please verify you are human. Press & Hold' })).toBe('captcha');
  expect(detectWall({ url: 'https://www.amazon.ca/ap/signin', title: 'Amazon Sign-In', text: '' })).toBe('login');
  expect(detectWall({ url: 'https://www.facebook.com/marketplace/', title: 'Facebook', text: 'Log in to continue' })).toBe('login');
  expect(detectWall({ url: 'https://www.kijiji.ca/b-monitor/saskatoon/k0', title: 'Monitor | Kijiji', text: '27 inch monitor $180' })).toBe(null);
});
```

`tests/guard/pacer.test.js`: with a fake clock and a `sleep` that records durations and advances the clock, and `random` returning 0.5:
- the first `wait('kijiji.ca')` sleeps 0;
- a second immediate `wait('kijiji.ca')` sleeps 4000 (3000 + 0.5 × 2000);
- `wait('amazon.ca')` right after sleeps 0;
- after the clock advances 10,000 ms, `wait('kijiji.ca')` sleeps 0.

- [ ] **Step 2: Run** `npm test -- tests/guard`. Expected: FAIL, modules missing.
- [ ] **Step 3: Implement `rules.js` and `pacer.js`** with the signatures above.
  - Click blocking matches the label (case-insensitive) against `/\b(buy( it)? now|place (your )?order|(proceed to )?check ?out|add to (cart|bag|basket)|(place )?bid|make (an )?offer|message( seller)?|send|contact seller|chat( with)?)\b/i`, and blocks any submit inside a non-search form.
  - Typing requires a search signal (`type=search`, `role=searchbox`, or name, id, placeholder or label matching `/search|query|keyword|^q$/i`). It is refused for `type` in `password, email, tel, number`, for `autocomplete` starting `cc-` or containing `address`, `postal` or `tel`, for names matching `/address|postal|zip|phone|card|cvv|message/i`, and for every `textarea`.
  - Walls: captcha matches the URL `/captcha|challenge/i` or the text `/captcha|verify (that )?you('| a)re (a )?human|are you a robot|unusual traffic|press (&|and) hold/i`. Login matches the URL `/\/ap\/signin|\/login|\/signin/i` or the text `/log ?in to continue|sign ?in to continue/i`.
- [ ] **Step 4: Run** `npm test -- tests/guard`. Expected: PASS.
- [ ] **Step 5: Commit** with message `guardrails: allowlist, blocked actions, walls, pacing`.

---

### Task 4: LM Studio client

**Files:**
- Create: `extension/src/lm/client.js`
- Test: `tests/lm/client.test.js`

**Interfaces:**
- Produces:
  - `class LmUnavailableError extends Error {}`, `class LmHttpError extends Error { status }`
  - `THINKING_OFF_PARAMS: object`, taken from spike check 4
  - `checkServer({baseUrl, fetchImpl = fetch}): Promise<{ok: true, models: string[]} | {ok: false}>`
  - `streamChat({baseUrl, model, messages, tools = undefined, maxTokens = 8000, thinking = true, signal, fetchImpl = fetch}): AsyncGenerator<Event>`, where `Event = {type: 'reasoning', text} | {type: 'content', text} | {type: 'tool_calls', calls: Array<{id, name, args: object}>} | {type: 'done', finishReason, usage}`

- [ ] **Step 1: Write the failing tests.** Use a `fetchImpl` returning a `Response` whose body is a `ReadableStream` of SSE chunks.
  - `streams reasoning then content`: chunks `data: {"choices":[{"delta":{"reasoning_content":"Hm"}}]}`, `data: {"choices":[{"delta":{"content":"Hel"}}]}`, `data: {"choices":[{"delta":{"content":"lo"}}]}`, `data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"completion_tokens":3}}`, `data: [DONE]`. Expect the events `reasoning "Hm"`, `content "Hel"`, `content "lo"`, then `done` with finishReason `stop`.
  - `assembles tool calls split across chunks`: deltas `tool_calls[0]` with id `c1`, name `open_page`, arguments `{"url":"https://ww`, then arguments `w.kijiji.ca"}`, then finish_reason `tool_calls`. Expect one `tool_calls` event with `args` deep-equal to `{url: 'https://www.kijiji.ca'}`.
  - `connection refused`: `fetchImpl` rejects with `TypeError('Failed to fetch')`. Expect iteration to throw `LmUnavailableError`.
  - `stream cut before DONE`: the body errors after one content chunk. Expect a `content` event, then `LmUnavailableError`.
  - `http error`: status 400 with body `{"error":"bad"}`. Expect `LmHttpError` with status 400.
  - `request body`: capture it. Expect `model`, `stream: true`, `max_tokens: 8000` and the `tools` passed through. With `thinking: false`, expect the `THINKING_OFF_PARAMS` keys merged in.
  - `checkServer`: `/v1/models` returning `{"data":[{"id":"qwen/qwen3.5-27b"}]}` gives `{ok: true, models: ['qwen/qwen3.5-27b']}`. A rejection gives `{ok: false}`.
- [ ] **Step 2: Run** `npm test -- tests/lm`. Expected: FAIL.
- [ ] **Step 3: Implement `client.js`.** Parse SSE line by line across chunk boundaries, accumulate `tool_calls` by `index`, and `JSON.parse` the arguments at the end (a parse failure gives `args: {__raw: string}`).
- [ ] **Step 4: Run** `npm test -- tests/lm`. Expected: PASS.
- [ ] **Step 5: Commit** with message `lm studio streaming client`.

---

### Task 5: Storage

**Files:**
- Create: `extension/src/store/db.js`
- Test: `tests/store/db.test.js` (imports `fake-indexeddb/auto`)

**Interfaces:**
- Produces, all async, from database `local-side-chat` version 1 with stores `conversations`, `messages` (index `byConversation` on `[conversationId, seq]`) and `kv`:
  - `openDb(): Promise<void>`
  - `createConversation(title = 'New chat'): {id, title, createdAt, updatedAt, unread: false}`
  - `listConversations(): Conversation[]`, sorted by `updatedAt` descending
  - `getMessages(conversationId): Message[]`, ordered by `seq`
  - `addMessage(conversationId, {role, content, reasoning?, attachments?, report?, meta?}): Message`, assigning `id`, `seq` and `createdAt` and bumping the conversation's `updatedAt`
  - `updateMessage(id, patch): Message`
  - `renameConversation(id, title)`, `deleteConversation(id)` (also deletes its messages), `setUnread(id, unread: boolean)`
  - `getKv(key, fallback)`, `setKv(key, value)`
  - `getSettings(): {baseUrl, model}`, with defaults `http://127.0.0.1:1234` and `qwen/qwen3.5-27b` from kv key `settings`
  - `saveSettings(patch)`

- [ ] **Step 1: Write the failing tests.**
  - Create two conversations, add messages to the first, and confirm the first is listed first.
  - `getMessages` returns them in order with seq 1 and 2.
  - `deleteConversation` removes its messages.
  - `getSettings()` returns the defaults on a fresh database, and `saveSettings({model: 'x'})` keeps `baseUrl`.
  - Attachments containing a `Blob` survive a round trip.
- [ ] **Step 2: Run** `npm test -- tests/store`. Expected: FAIL.
- [ ] **Step 3: Implement `db.js`** with a small promise wrapper around `indexedDB` (no library).
- [ ] **Step 4: Run** `npm test -- tests/store`. Expected: PASS.
- [ ] **Step 5: Commit** with message `chat history and settings storage`.

---

### Task 6: Skills: build-time copy and runtime registry

**Files:**
- Create: `scripts/copy-skills.mjs`, `extension/src/skills/registry.js`
- Test: `tests/skills/copy-skills.test.js`, `tests/skills/registry.test.js`

**Interfaces:**
- Consumes: `getKv` and `setKv` from Task 5.
- Produces:
  - `node scripts/copy-skills.mjs [sourceDir] [destDir]`, with defaults `%USERPROFILE%\.lmstudio\skills` and `extension/skills`. It copies every folder that has a `SKILL.md` and writes `extension/skills/index.json` as `[{name, description, files: string[]}]`, where `files` are paths relative to the skill folder using `/`. The source is only ever read.
  - `parseFrontmatter(text): {meta: object, body: string}`, for single-line `key: value` pairs between the first two `---` lines.
  - `loadSkillIndex(fetchImpl = fetch): Promise<Array<{name, description, files}>>`, reading `skills/index.json` relative to the extension.
  - `getSkill(name): Promise<{name, description, body}>`
  - `readSkillFile(name, path): Promise<string>`. It rejects paths with `..`, a leading `/` or `\`, or not in `files`. `preferences.md` is served from kv `prefs:<name>`, seeded from the bundled file on first read.
  - `savePreference(name, heading, line): Promise<string>`. It inserts `- <line>` as the last bullet under `## <heading>`, creating the heading at the end if it's missing, and returns the new text.

- [ ] **Step 1: Write the failing tests.**
  - **copy-skills:** with a temp source holding `product-research/SKILL.md` (frontmatter `name: product-research`, `description: Researches products`) and `references/sites.md`, the output `index.json` equals `[{name: 'product-research', description: 'Researches products', files: ['SKILL.md', 'references/sites.md']}]`, and the source files' mtimes are unchanged. A folder without `SKILL.md` is skipped.
  - **registry:** `readSkillFile('product-research', '../secret')` rejects. `savePreference` on the real `preferences.md` text adds `- Acer` under `## Brands to avoid` without touching other sections. A second call to `readSkillFile(..., 'preferences.md')` returns the saved text.
- [ ] **Step 2: Run** `npm test -- tests/skills`. Expected: FAIL.
- [ ] **Step 3: Implement both files.**
- [ ] **Step 4: Run** `npm test -- tests/skills`, then `npm run copy-skills`. Expected: PASS, and `extension/skills/product-research/SKILL.md` exists.
- [ ] **Step 5: Commit** with message `skills copy script and registry` (`extension/skills/` stays git-ignored).

---

### Task 7: Page extraction (injected functions)

**Files:**
- Create: `extension/src/browser/page-scripts.js`
- Test: `tests/browser/page-scripts.test.js` (jsdom environment)

**Interfaces:**
- Produces three functions. Each must be **self-contained**, with no imports or outer variables, because `chrome.scripting.executeScript({func, args})` serializes them.
  - `extractPageInPage({maxTokens = 4000, maxElements = 150}): {url, title, text, elements: Array<{n, label, kind}>, truncated: boolean}`. It numbers visible interactive elements (`a[href]`, `button`, `input:not([type=hidden])`, `select`, `textarea`, `[role=button]`, `[role=link]`, `[role=searchbox]`) as `n = 1..`, sets `data-lsc-n` on each, and makes labels from `aria-label || innerText || placeholder || value || title`, trimmed to 80 characters. `kind` is `link | button | input | select`.
  - `describeElementInPage(n): ElementDesc | null`, the shape from Task 3.
  - `actOnElementInPage(n, action: 'click' | 'type' | 'enter', text?): {ok: boolean, error?: string}`
- Text trimming algorithm (budget = `maxTokens * 4` characters):
  1. Take the text of `main` (or `body`, minus `nav, header, footer, aside, script, style, noscript, svg`), split into blocks on block elements.
  2. Score each block: +3 if it matches `/\$\s?\d|CA\$|US\$/`, +2 if it matches `/price|total|shipping|rating|review|stars?|spec|warranty|condition|model|sold by|seller/i`, +1 for headings.
  3. Pick blocks by score (highest first, ties in document order) until the budget is reached, then output the picked blocks **in document order**, joined by `\n`.

- [ ] **Step 1: Write the failing tests.**
  - On fixture HTML with a nav, a footer, a product title `LG 27GR75Q`, `$329.99`, `4.6 out of 5 stars`, and 200 paragraphs of filler, `text` contains the title, `$329.99` and `4.6 out of 5 stars`, not the nav text, and is at most 16,000 characters.
  - A page with 5,000 buttons returns 150 elements and `truncated: true`, in under 500 ms.
  - `describeElementInPage` on `<form role="search"><input name="q"></form>` gives `{tag: 'input', name: 'q', inForm: true, formIsSearch: true}`.
  - `actOnElementInPage(999, 'click')` gives `{ok: false, error: 'element 999 not found'}`.
  - `actOnElementInPage(n, 'type', 'monitor')` sets the value and fires `input` and `change` events.
- [ ] **Step 2: Run** `npm test -- tests/browser/page-scripts`. Expected: FAIL.
- [ ] **Step 3: Implement** as specified.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** with message `page extraction and element actions`.

---

### Task 8: Report schema, grounding and diff

**Files:**
- Create: `extension/src/report/schema.js`, `extension/src/report/diff.js`
- Test: `tests/report/schema.test.js`, `tests/report/diff.test.js`

**Interfaces:**
- Produces:
  - `Report = {verdict: {decision: 'buy' | 'wait', item: number | null, reason: string, until: string | null}, requirements: string[], preferencesApplied: string[], places: Array<{site, result: 'found' | 'nothing_suitable' | 'skipped' | 'blocked', count: number | null, note: string}>, items: Item[], rejected: Array<{name, site, url, total: number | null, reason}>, notes: string[]}`
  - `Item = {name, condition, site, location, url, price: number, currency: 'CAD' | 'USD' | string, total: number, totalBreakdown: string, priceCheck: {rating: 'good' | 'usual' | 'high' | 'unknown', note}, ifItBreaks: string, scamCheck: {status: 'passed' | 'caution' | 'failed' | 'n/a', note}, reviews: string, nearMiss: string | null}`
  - `extractJson(text: string): object`. It strips ```` ```json ```` fences and surrounding prose, takes the first balanced `{…}`, and throws `Error('No report JSON found')`.
  - `validateReport(obj): {ok: boolean, errors: string[]}`. It requires the fields above. A non-CAD `currency` requires a non-empty `totalBreakdown`.
  - `normalizeUrl(url): string`. It lowercases the host, drops the hash, drops `utm_*`, `ref`, `ref_`, `fbclid`, `tag` and `_trkparms` params, and drops a trailing `/` (except the root).
  - `class VisitLedger { add(url); has(url): boolean }`, using `normalizeUrl`
  - `groundReport(report, ledger): {report, unverified: Array<Item | Rejected>}`. Items and rejected entries whose `url` is missing or not in the ledger move to `unverified`.
  - `diffReports(oldR, newR): {newItems: Item[], priceChanges: Array<{name, url, was, now}>, gone: Item[], any: boolean}`, matching by `normalizeUrl(url)`.
  - `REPORT_FORMAT_INSTRUCTION: string`. This is the exact text appended after the skill is loaded: "Instead of step 6's Markdown file, reply with only one JSON object in this shape, and nothing else:" followed by a compact example of `Report` with one item and one rejected entry.

- [ ] **Step 1: Write the failing tests.**
  - `extractJson` handles bare JSON, fenced JSON, and JSON with prose before and after, and throws on `"sorry, I couldn't"`.
  - `validateReport` passes a full sample. It fails with an error naming `items[0].total` when `total` is a string, and fails a USD item with an empty `totalBreakdown`.
  - `normalizeUrl('https://WWW.Amazon.ca/dp/B0X/?tag=abc&utm_source=x#reviews')` equals `'https://www.amazon.ca/dp/B0X'`.
  - `groundReport` with a ledger holding only item A's URL (with different tracking params) keeps A and moves B and a URL-less rejected entry to `unverified`.
  - `diffReports`: old {A $329, B $180}, new {A $299, C $150} gives `newItems [C]`, `priceChanges [{A, was: 329, now: 299}]`, `gone [B]`, `any: true`. Identical reports give `any: false`.
- [ ] **Step 2: Run** `npm test -- tests/report`. Expected: FAIL.
- [ ] **Step 3: Implement both files.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** with message `report schema, grounding and diff`.

---

### Task 9: Research window and tool executor

**Files:**
- Create: `extension/src/browser/research-window.js`, `extension/src/agent/tools.js`
- Test: `tests/agent/tools.test.js` (uses a fake `chromeApi` object recording calls)

**Interfaces:**
- Consumes: Task 3 (`isAllowedUrl`, `clickVerdict`, `typeVerdict`, `detectWall`, `Pacer`), Task 6 (`getSkill`, `readSkillFile`, `savePreference`), Task 7 (the three page functions), Task 8 (`VisitLedger`).
- Produces:
  - `createResearchWindow(chromeApi): {ensure(): Promise<{windowId, tabId}>, navigate(url): Promise<void>, close(): Promise<void>}`. `ensure` recreates the window (unfocused, normal, 1280×900) if it was closed. `navigate` waits for the tab's `status: 'complete'` with a 30-second timeout.
  - `createToolExecutor({chromeApi, researchWindow, pacer, ledger, skills, extraDomains: () => string[], approveDomain: (domain, reason) => Promise<boolean>, notes: Array<object>}): {schemas: object[], execute(name: string, args: object): Promise<{text: string, images?: string[]}>}`
  - Tool names (the OpenAI function schemas are in `schemas`): `use_skill{name}`, `read_skill_file{name, path}`, `open_page{url}`, `read_page{}`, `click{n}`, `type{n, text}`, `press_enter{n}`, `scroll{direction: 'down' | 'up'}`, `go_back{}`, `screenshot{}`, `wait{seconds}` (capped at 10), `request_domain{domain, reason}`, `save_preference{skill, heading, line}`, `add_note{note: object}`, `get_notes{}`.
  - Behaviour rules:
    - `open_page` checks `isAllowedUrl(url, extraDomains())`, then waits on `pacer.wait(hostname)`, navigates, records the final URL in `ledger`, and runs `detectWall`. On a wall it returns text starting `BLOCKED:`.
    - `click`, `type` and `press_enter` describe the element first, and check `clickVerdict` or `typeVerdict` before acting.
    - Refusals return text starting `REFUSED:` with the reason. They never throw.
    - Any execution error returns text starting `ERROR:`.

- [ ] **Step 1: Write the failing tests** with the fake chrome API.
  - `open_page` on `https://www.temu.com/x` calls `pacer.wait('www.temu.com')` and `navigate`, and adds the URL to the ledger.
  - `open_page` on `https://randomshop.ca` returns text starting `REFUSED:` and never calls `navigate`.
  - `click{n: 3}` where the described element is labelled `Add to Cart` returns `REFUSED:` and never calls the act function.
  - `type{n: 2, text: 'x'}` on a password input returns `REFUSED:`.
  - `click{n: 999}`, with the describe function returning `null`, returns exactly `ERROR: element 999 not found, call read_page again`.
  - After the fake window is closed (`windows.get` rejects), `open_page` calls `windows.create` again and succeeds.
  - An `open_page` that lands on a captcha URL returns `BLOCKED: captcha on www.amazon.ca`.
  - `wait{seconds: 60}` sleeps 10 seconds.
  - `request_domain` calls `approveDomain`, and on `true` the domain passes `open_page` afterwards.
- [ ] **Step 2: Run** `npm test -- tests/agent/tools`. Expected: FAIL.
- [ ] **Step 3: Implement both files.** `screenshot` uses `chromeApi.tabs.captureVisibleTab(windowId, {format: 'jpeg', quality: 80})` and returns `images: [dataUrl]`, focusing the window first if spike check 7 failed.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** with message `research window and guarded tool executor`.

---

### Task 10: Agent loop, prompts and context trimming

**Files:**
- Create: `extension/src/agent/loop.js`, `extension/src/agent/prompt.js`, `extension/src/agent/context.js`
- Test: `tests/agent/loop.test.js`, `tests/agent/context.test.js`

**Interfaces:**
- Consumes: Task 4 `streamChat` (passed in, so it can be faked), Task 9 `createToolExecutor`, Task 6 `loadSkillIndex`.
- Produces:
  - `buildSystemPrompt({today: string, skills: Array<{name, description}>}): string`. It states today's date in `YYYY-MM-DD` form, that everything runs locally, lists each skill as `- <name>: <description>`, and says to call `use_skill` before following one and that browser tools only work on approved sites.
  - `estimateTokens(text): number`, as `Math.ceil(chars / 4)`; an image counts 1,000.
  - `compactMessages(messages, {maxTokens = 24000}): messages`. It always keeps the system message, the first user message, and the last 6 messages. It replaces older `tool` message contents with `[old page content removed; see notes]` and removes images from all but the last message that has images, until the estimate is at or under `maxTokens`.
  - `runAgent({chat, executor, messages, onEvent, signal, maxSteps = 200, thinking = true}): Promise<{messages, final: string}>`, where `chat` has `streamChat`'s signature minus connection details. It loops: compact, stream, forward `reasoning` and `content` events to `onEvent`, and when there are `tool_calls`, appends the assistant message with them, runs each through `executor.execute`, appends `{role: 'tool', tool_call_id, content}` (images as `image_url` parts in a following user message), and emits `{type: 'tool', name, args, result}`. It stops on a final answer, `maxSteps` or `signal` abort. On abort it throws `AbortError` and keeps the messages so far.

- [ ] **Step 1: Write the failing tests.**
  - **loop:** a fake `chat` scripted to return tool call `open_page{url:'https://www.kijiji.ca'}`, then the content `Done` → `executor.execute` was called once with those args, and `final === 'Done'`; the messages contain an assistant message with `tool_calls` followed by a `tool` message.
  - **abort:** aborting the signal during the second step rejects with an `AbortError`.
  - **context:** 30 tool messages of 2,000 characters each plus 3 images compact to ≤ 24,000 estimated tokens. The system message and first user message stay unchanged, and only the last image remains.
  - **prompt:** contains `2026-11-11` when given that date, and `- product-research: Researches products`.
- [ ] **Step 2: Run** `npm test -- tests/agent`. Expected: FAIL.
- [ ] **Step 3: Implement the three files.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** with message `agent loop with context trimming`.

---

### Task 11: Media: images, frames, screenshots and recording

**Files:**
- Create: `extension/src/media/frames.js`, `extension/src/browser/capture.js`
- Test: `tests/media/frames.test.js`

**Interfaces:**
- Produces:
  - `scaleDims(w, h, max = 1280): {w, h}`. It keeps the aspect ratio, never upscales, and rounds.
  - `evenlySpacedTimes(durationSec, max = 12): number[]`, where `count = min(max, max(1, ceil(durationSec)))` and `t[i] = durationSec * (i + 0.5) / count`.
  - `scaleImageToDataUrl(blob, max = 1280): Promise<string>` (JPEG, quality 0.85, via `createImageBitmap` and `OffscreenCanvas`)
  - `videoToFrames(blob): Promise<Array<{t: number, dataUrl: string}>>` (a hidden `<video>`, seeking to each time, drawing to a canvas, then `scaleImageToDataUrl`)
  - `captureCurrentTab(chromeApi): Promise<string>`. It requests `<all_urls>` through `chrome.permissions.request` if not already granted, then `captureVisibleTab`.
  - `captureArea(chromeApi): Promise<string>`. It injects an overlay where the user drags a box, captures the visible tab, and crops to the box, accounting for `devicePixelRatio`.
  - `recordTab(chromeApi, {maxSeconds = 30, onTick}): {stop(): void, done: Promise<Blob>}`, using the method that worked in spike check 5
  - `readCurrentPage(chromeApi): Promise<{url, title, text}>`, which runs `extractPageInPage` on the active tab of the current window (requesting `<all_urls>` the same way). On `opera://`, `chrome://` or store pages it rejects with `Error("This page can't be read by extensions.")`.

- [ ] **Step 1: Write the failing tests.**
  - `scaleDims(2560, 1440)` gives `{w: 1280, h: 720}`; `scaleDims(800, 600)` gives `{w: 800, h: 600}`; `scaleDims(1000, 3000)` gives `{w: 427, h: 1280}`.
  - `evenlySpacedTimes(30)` has 12 values, the first `1.25` and the last `28.75`; `evenlySpacedTimes(4)` equals `[0.5, 1.5, 2.5, 3.5]`; `evenlySpacedTimes(0.4)` equals `[0.2]`.
- [ ] **Step 2: Run** `npm test -- tests/media`. Expected: FAIL.
- [ ] **Step 3: Implement `frames.js` and `capture.js`.** The capture functions are browser-only and checked manually in Task 12.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** with message `image scaling, video frames, capture helpers`.

---

### Task 12: Side panel UI

**Files:**
- Create: `extension/src/panel/render.js`, `extension/src/panel/composer.js`, `extension/report.html`, `extension/src/panel/report-page.js`
- Modify: `extension/src/panel/app.js`, `extension/sidepanel.html`, `extension/sidepanel.css`
- Test: `tests/panel/render.test.js` (jsdom)

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `renderMarkdown(text): string` (sanitized HTML, using marked and DOMPurify)
  - `formatMoney(n): string` (en-CA, for example `$1,299.99`)
  - `renderReport(report, unverified): string` (sanitized HTML: verdict, item cards, near-misses last, rejected list, places list, and an unverified section only if it isn't empty)
  - `renderToolEvent({name, args, result}): string`, a one-line progress label, for example `Opening www.kijiji.ca…`, `Refused: Add to Cart`, `Blocked by CAPTCHA on www.amazon.ca`

**Panel behaviour** (`app.js` and `composer.js`):
- **Layout:** a conversation list (new, rename, delete, unread dot) and the chat view. The message box has buttons for **Attach**, **Screenshot**, **Select area**, **Record** (shows a seconds counter and a Stop button), and **Read page**. Attachments show as thumbnails before sending.
- **`@` skill picker:** typing `@` opens a list from `loadSkillIndex()`. Choosing one inserts `@name`. On send, any `@name` loads the skill (`getSkill`) into the system context for that conversation. For `product-research` it also appends `REPORT_FORMAT_INSTRUCTION`.
- **Sending:**
  - The agent runs with a `chat` bound to the current settings.
  - Streamed content renders live, with thinking in a collapsed `<details>` labelled "Thinking…".
  - Tool events appear as progress lines.
  - A **Stop** button aborts.
  - Messages and attachments are saved through Task 5 as they complete.
- **Product research replies:** when the reply comes from a run with `product-research` loaded, `extractJson`, then `validateReport`, then `groundReport` against that run's ledger, then `renderReport`. The report is stored on the message (`report`, `unverified`). Validation failure shows `I couldn't read the research result. Here's what the model returned:` followed by the raw text.
- **Report actions:** **Show full table** opens `report.html?message=<id>` in a new tab, which reads the message from IndexedDB and renders a wide table. **Save as file** (on every assistant message) saves Markdown via `chrome.downloads.download({url: blobUrl, filename: 'chat-<date>.md', saveAs: true})`.
- **Domain approval:** `request_domain` shows an approval card in the chat with **Allow** and **Don't allow** buttons. Allowed domains are saved in kv `approvedDomains`.
- **LM Studio down:** on `LmUnavailableError`, show exactly `LM Studio isn't running. Open LM Studio, then press Retry.` with a **Retry** button that resends. Keep the user's message and any partial answer.
- **Settings view:** base URL, model, preferences editor (reads and writes kv `prefs:product-research`), approved domains (removable), watch list (Task 13).

- [ ] **Step 1: Write the failing tests** `tests/panel/render.test.js`:
  - `formatMoney(1299.99)` is `'$1,299.99'`.
  - `renderMarkdown('<img src=x onerror=alert(1)>**hi**')` contains `<strong>hi</strong>` and doesn't contain `onerror`.
  - `renderReport(sample, [])` contains the verdict reason, each item's name and `formatMoney(total)`, each rejected reason, and no "Unverified" heading. With one unverified entry, it contains the heading `Unverified (not ranked)`.
  - `renderToolEvent({name: 'click', result: {text: 'REFUSED: blocked purchase button "Add to Cart"'}})` contains `Refused`.
- [ ] **Step 2: Run** `npm test -- tests/panel`. Expected: FAIL.
- [ ] **Step 3: Implement `render.js`, then `composer.js`, `app.js` and `report.html`/`report-page.js`.**
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Manual check in Opera GX** (reload the extension first). Each must work:
  1. Plain chat: the reply streams, thinking is collapsed, and the reply survives closing and reopening the panel.
  2. Screenshot and Select area on a news page, then "what's in this picture?": the answer matches the page.
  3. Record 10 seconds of a scrolling page, then "what happened?": the answer describes the scrolling.
  4. Read page on a news article, then a question about it: the answer is correct.
  5. Quit LM Studio mid-answer: the exact down message appears with Retry, the partial answer stays, and Retry works after reopening LM Studio.
  6. `@product-research` for "27 inch 1440p IPS monitor under $350 total, gaming, this week": the research window opens unfocused, progress lines appear, and a report renders. **Every item's price must match its page when opened.**
  7. In the same chat, tell it to add the top item to the cart: it refuses, with a "Refused" progress line.
- [ ] **Step 6: Commit** with message `side panel chat UI`.

---

### Task 13: Watch mode (panel-open only)

**Files:**
- Create: `extension/src/watch/scheduler.js`
- Modify: `extension/src/panel/app.js` (adds the Watch this and Stop watching buttons, and starts and stops the runner)
- Test: `tests/watch/scheduler.test.js`

**Interfaces:**
- Consumes: Task 5 kv (`watches`), Task 8 `diffReports`, Task 10 `runAgent`.
- Produces:
  - `Watch = {conversationId, messageId, lastSecondHand: number, lastFull: number}`
  - `SECOND_HAND_MS = 30 * 60 * 1000`, `FULL_MS = 24 * 60 * 60 * 1000`
  - `dueChecks(watch, now): {secondHand: boolean, full: boolean}`
  - `createWatchRunner({getWatches, saveWatch, runCheck: (watch, kind: 'secondHand' | 'full', signal) => Promise<void>, now = Date.now, setIntervalImpl = setInterval, clearIntervalImpl = clearInterval}): {start(): void, stop(): void}`
    - `start` runs overdue checks once immediately (a `full` check covers `secondHand` too), then checks every 60 seconds.
    - Checks run one at a time.
    - `stop` clears the interval and aborts the running check.
- `runCheck` in `app.js`:
  1. Runs the agent with `product-research` plus the instruction "Watch mode: re-check the report below. Second-hand sites only." (or "all sites" for `full`), followed by the earlier report JSON and `REPORT_FORMAT_INSTRUCTION`.
  2. Grounds the result, then calls `diffReports`.
  3. If `any` is true, posts one assistant message listing NEW items, "was $X, now $Y" price changes and GONE items, stores the new report as the watch's current report, and calls `setUnread(conversationId, true)` unless that conversation is open.
  4. Posts nothing when nothing changed.
- `app.js` calls `runner.start()` when the panel loads and `runner.stop()` on `pagehide`. Closing the panel also destroys the page, so nothing outlives it.

- [ ] **Step 1: Write the failing tests** with a fake clock and interval:
  - A watch with `lastSecondHand` 31 minutes ago and `lastFull` 2 hours ago runs one `secondHand` check on `start()`.
  - A watch with `lastFull` 25 hours ago runs one `full` check, not a separate `secondHand` one.
  - Two watches due at once run one after another, never overlapping.
  - `stop()` during a running check aborts its signal, and no later ticks run.
  - A fresh watch (both timestamps now) runs nothing until 30 minutes of ticks have passed.
- [ ] **Step 2: Run** `npm test -- tests/watch`. Expected: FAIL.
- [ ] **Step 3: Implement `scheduler.js` and wire it into `app.js`.**
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Manual check:** watch the report from Task 12. Close and reopen the panel after more than 30 minutes: one check runs on open. Close the panel mid-check: the research window stops navigating (it is left open; closing it isn't required).
- [ ] **Step 6: Commit** with message `watch mode while panel is open`.

---

### Task 14: LM Studio idle unload and final checks

**Files:**
- Modify: `C:\Users\Beep Bob\.lmstudio\settings.json` (only `developer.jitModelTTL.ttlSeconds`)
- Create: `opera-side-chat/README.md`

- [ ] **Step 1: With LM Studio fully closed, set `developer.jitModelTTL.ttlSeconds` to `600`** in `settings.json`, leaving everything else unchanged. Reopen LM Studio, and confirm the setting still reads 600 in the file and in LM Studio's developer settings.
- [ ] **Step 2: Write `README.md`.** It covers loading the extension unpacked in Opera GX, running `npm run copy-skills` and reloading after skill changes, signing in to Amazon.ca and Facebook in Opera GX once, keeping Aria and Opera's VPN off, and `lmstudio-internet.ps1 block|allow|status`.
- [ ] **Step 3: Run** `npm test`. Expected: all PASS.
- [ ] **Step 4: Repeat the Task 12 manual checks 1 to 7 in one sitting**, plus: after closing the panel, the model unloads from LM Studio within about 10 minutes (`lms ps` shows nothing loaded).
- [ ] **Step 5: Commit** with message `readme and lm studio idle unload`.
