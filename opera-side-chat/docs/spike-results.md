# Spike results (2026-11-11, Opera GX 139 / Chromium 155, temporary profile)

1. Side panel: WORKS. `chrome.sidePanel` (incl. `open`) and Opera's `opr.sidebarAction` both exist. Use `side_panel` + `sidebar_action` keys together.
2. LM Studio fetch from an extension page with CORS off: WORKS (host permission `http://127.0.0.1:1234/*`).
3. Tool calling: WORKS. `finish_reason: "tool_calls"`, `message.tool_calls[] = {type:"function", id, function:{name, arguments: "<json string>"}}`.
4. Thinking off: `"reasoning_effort": "none"` WORKS (0 reasoning chars, 0.3 s vs 3.9 s). `chat_template_kwargs`, `reasoning:{effort}` and `/no_think` do NOT work.
5. Tab recording: NOT TESTED (needs a real click). Code tries `tabCapture` first, then the share-a-tab picker. Checked by hand in Task 12.
6. Any-page access prompt: NOT TESTED (needs a real click). Standard Chromium optional permission. Checked by hand in Task 12.
7. Research window: `captureVisibleTab` FAILS with only per-site host permissions ("Either the '<all_urls>' or 'activeTab' permission is required"). With `<all_urls>` granted it works.
   A normal window gets Opera's pinned "GX Corner" tab as the active tab, which breaks capture. A `type: 'popup'` window has only our tab: screenshot and scripting both WORK.
   `focused: false` is not honoured: the window takes focus when created.
