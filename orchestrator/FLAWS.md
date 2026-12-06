# Qwen3.5 27B: flaws seen while managing it

Observed 2026-11-11 to 2026-11-20, while it built parts of UStudy and ran product research in the side chat. Each entry has what happened and the evidence. The `@coding` skill (`%USERPROFILE%\.lmstudio\skills\coding\`) and the orchestrator's guards exist to prevent these. Run logs are in `tasks/runs/<task>/<time>/`.

## Coding

| # | Flaw | What happened | Caught by |
|---|---|---|---|
| 1 | **Drops the end of a required format** | Wrote every file correctly but left off the closing `=== END FILE ===` line, five rounds in a row. | Orchestrator parser (now tolerant) |
| 2 | **Uses library habits instead of the project's own helpers** | Passed `className: 'x'` to the project's `h()` helper, which only understands `'tag.class'` and attribute props, so no styles applied. The helper's source was in its context. | My review, then a test |
| 3 | **Invents syntax a helper doesn't support** | Wrote `h('div[role="group"][aria-label="…"].guide-picker')`, CSS-selector syntax `h()` has never supported. The page crashed on load. | Browser check |
| 4 | **Code that builds is not code that runs** | Both bugs above passed the build and the file-content tests. Only loading the page in Chrome showed a blank page with a crash. | Browser check |
| 5 | **Breaks strings with apostrophes** | Asked for a curly apostrophe, wrote `'Couldn't copy'` inside single quotes: invalid JavaScript. | Build |
| 6 | **Repeats the same broken line after being shown the error** | Sent the identical `'Couldn't copy'` line three rounds running, with the exact parse error and line number in front of it. | Build |
| 7 | **Applies review notes partially** | Of three review points it fixed two, ignored the apostrophe, and introduced the `h('div[…]')` crash while fixing the others. | Review, browser check |
| 8 | **Rebuilds the whole UI on every interaction** | Re-rendered the entire page when a browser button was pressed, so keyboard focus jumped away. | My review |
| 9 | **Forgets to initialise content it creates later** | Rendered new Copy buttons after start-up without turning their icon placeholders into icons. | My review, browser check |
| 10 | **Copy-pastes instead of sharing** | Repeated the same four install steps five times instead of one helper. | My review |
| 11 | **Doesn't think about cases the brief didn't name** | Would have shown desktop install steps to phone browsers. | My review |

### Added 2026-11-20 (UStudy UI pass, tasks A to H)

| # | Flaw | What happened | Caught by | Fix now in place |
|---|---|---|---|---|
| 17 | **Thinking loops until the token limit** | Habits legend, round 1: had the right answer in its first 1,500 characters, then wrote one paragraph over and over (69,158 characters, 448 s, no files). Happened at temperature 0.2; never again at the model's own settings. | Orchestrator (`finish=length`) | Harness: model's sampling defaults; loop guard stops a repeating reply after ~3,000 characters (`test-loop.mjs`) |
| 18 | **Skips requirements no check tests** | Brief: "keep the numbers in one place (custom properties)". It repeated `var(--s-5) + 240px + var(--s-5)` instead, though its own thinking had planned custom properties. | My review | Skill: write the requirements list first and tick it off |
| 19 | **Leaves out values the brief names** | Left out the 1 px card border the brief named; the letters were 1 px off, inside the check's tolerance. | Scorer, then a tighter check (0.5 px) | Skill: requirements list; check tolerance tightened |
| 20 | **Changes lines nobody asked about** | Changed `content: ' min'` to `" min"` (no apostrophe in it) while adding a mask. | My review | System prompt: copy unchanged lines exactly |
| 21 | **Can't type typographic characters** | Rewriting a file turned every `“ ” ’` into plain quotes, lost some altogether (`'You’ve reached today’s'` came back as `'Youve reached today's'`: broken JS), shortened `// ── … ──` dividers, and reworded `'Add what’s due'` to `'Add what is due'` to dodge the apostrophe. Its thinking said "restore curly quotes" and still wrote straight ones. | My review, build | Harness: typography guard puts the original line back (`test-typography.mjs`); system prompt says never reword to dodge a character |
| 22 | **A rule it was given beats the reviewer** | Told twice to put `' min'` back, it kept `" min"`; told "same single quotes", it switched the line to double quotes. The skill's apostrophe rule won. | My review | Skill: the quote rule applies to new text only; a reviewer's line note wins |
| 23 | **Undoes earlier fixes while applying a new note** | Asked only to delete four unused lines, it also removed the border term it had added the round before. Later turned a clean `done ? 'done' : a.priority` into `bucket === 'late' ? a.priority : a.priority`. | Scorer; my review | Skill: change only what the note names, earlier fixes stay |
| 24 | **Removes the wrong line** | Asked to remove `align-items: start` from `.task`, it removed the original `align-self: start` from `.task > .pebble`. | My review | Skill: find exactly what a note names |
| 25 | **Adds code that does nothing** | A media-query override nothing read; `order: -1` on an element already first; `display: block` undoing a rule that was gone. | My review, code review | Skill: every added line must do something |
| 26 | **Takes the minimum that passes, not the look asked for** | "Fade the rings out" became `black 32%, transparent 35%`: a hard cut through the middle of the timer digits. | Screenshot | Skill: deliver the look |
| 27 | **Picks a similar but wrong property** | Used `align-items: start` where the stretch came from rows (`align-content`). | Browser check | none needed: the check catches it |
| 28 | **Drops an element while adding one** | Adding labels to the chart, it left the `<i>` bar out of every day that had minutes, so all the real bars vanished. | Browser check | none needed: the check catches it |
| 29 | **Whack-a-mole on several CSS requirements** | Rooms empty state: five rounds, each fixing some checks and breaking others. Exact line-level notes then fixed it in one round. | Browser check | Process: after two failed rounds, send exact notes |
| 30 | **Copies values instead of fixing the conflict, and collides with shared names** | Copied `.empty`'s padding, border and radius into `rooms.css`; put a class named `empty` on the list, which picked up the shared `.empty` style (a dashed box around a dashed box). | Improved browser check, my review | Review notes |
| 31 | **Mixes up the prompt's fences** | Closed a file with `--- END FILE ---` (half the context fence, half the answer marker): parse error. | Build | Parser drops a stray closing fence |
| 32 | **Misses layout edge cases** | A label "1h 15m" wrapped onto two lines (absolute positioning at `left: 50%`), and on phones the labels were wider than their columns and overlapped. (My brief missed the first one too.) | Browser check, code review | Checks for clipping and overlap |
| 33 | **Leaves out a file it was told to write** | Rooms, round 1: sent `rooms.js` only, no CSS. | Browser check | none needed |

## Research and reporting (side chat)

| # | Flaw | What happened |
|---|---|---|
| 12 | **Fills gaps with invented facts** | With no browser, wrote a full report with "estimated" prices, a 2023 date and non-existent Best Buy locations, behind a disclaimer. |
| 13 | **Guesses numbers it can't know** | Stated a seller in Camrose, AB was "~53 km" from Saskatoon (it is about 500 km). |
| 14 | **Cites the wrong page** | Linked a Marketplace search page as a listing's own page. |
| 15 | **Lumps things together** | Rejected "Various 1TB Gen4 NVMe SSDs (Kingston, Samsung…)" as one entry, with no link or exact price. |
| 16 | **Bends fixed vocabularies** | Used `"checked"` where only `found / nothing_suitable / skipped / blocked` were allowed, sinking the whole report. |

### Added 2026-11-22 (side chat: 4K mini-LED monitors and the 7900 XTX trade search)

Tracked step by step from LM Studio's own log (`node monitor.mjs`). Runs: the panel's single-conversation monitor search (40 steps, 21 min), the first staged trade search, and the staged retest after the fixes.

| # | Flaw | What happened | Fix now in place |
|---|---|---|---|
| 34 | **Runs out of room and never writes the report** | The monitor search grew to 32,767 of 32,768 tokens; its last reply stopped mid-sentence ("I need to understand if") with no report. LM Studio also logged requests of 34,791 tokens that couldn't run at all. The history trimming assumed 4 characters per token; these pages ran about 3.5. | Staged research (small steps); 3.5 characters per token; model loaded at 64k |
| 35 | **A cut-off reply ends the whole search** | "Let me open some of these" was taken as the final answer because it had no tool call. | The loop nudges a cut-off reply to act, up to twice |
| 36 | **Compares the pre-tax price with a total budget** | Called a $674.99 refurbished MSI "within budget!" for a $700 total; with tax it is $749.24. | Skill (step 4) and the report step |
| 37 | **Rules things in or out from memory** | "I know from general knowledge that this model is 1440p"; "VA panels typically have 3000:1 to 6000:1". | Skill hard rule 2; site steps: unknown is "unknown" |
| 38 | **Clicks the same element again and again** | Clicked element 36 three times on one Amazon page without the page changing. | Skill and site steps: read the page, never the same number twice |
| 39 | **Presses back repeatedly and gets lost** | Two `go_back`s in a row, then "I'm still on the Best Buy page". | Skill: open the search address again instead |
| 40 | **Leaves the user's exact question unanswered** | Asked whether each contrast figure was native or with local dimming; no page was checked for it and no report came out. | Skill (step 3): quote the page's words, or "not stated" |
| 41 | **Treats a trade request as a shopping request** | Asked who would trade for the user's 7900 XTX, it researched 7900 XTX listings for sale (some in euros, from Germany) and then looked up the price history of the user's own card. | Trade mode in the skill and the staged steps; r/CanadianHardwareSwap added |
| 42 | **Runs out of steps on the sites that matter most** | Facebook Marketplace and eBay stopped at the step limit with nothing reported. | A site agent out of steps is asked once, without tools, for what it saw |
| 43 | **Keeps sites that can't help** | The trade plan kept eBay (not local); search words mixed several models ("7900 XTX RTX 4090"). | Planner told to use one model per search for trades; eBay still kept in the retest (open) |

Staged retest (same trade request, after the fixes): all four relevant sites finished with a real result (2 of 4 before), every seller was checked for openness to trades, no price check on the user's own card, a valid report in about 13 minutes. Prompts per step were 2 to 10k tokens against 20 to 31k in the single conversation, and steps took about 25 s against about 55 s.

Seen only in my own test harness (a Playwright browser, not the extension): stores blocked it (Best Buy "Access Denied", Amazon "Something Went Wrong", Memory Express Cloudflare check), and the extension's wall detector didn't recognise those pages as blocks, so the model got near-empty pages. The panel in Opera GX was not blocked. The detector now reports them as "access denied" (tested on the recorded pages).

### Added 2026-11-29 (side chat: X3D CPU upgrade, then HAVN HS 420 VGPU case, queued in one message)

Logs and notes: `research/runs/2026-11-29-cpu-case/` (`raw.jsonl` is the full model log, `notes.md` the step-by-step review, `ground-truth.md` the prices I checked myself). The CPU run took 34 minutes: 17 site agents and about 150 steps, then the check and report steps.

| # | Flaw | What happened | Fix now in place |
|---|---|---|---|
| 46 | **Rewrites the user's search words** | Asked for "ryzen x3d" and, on second-hand sites, "x3d"; the plan used "AMD Ryzen X3D CPU gaming AM5" (6 words, over its own 3 to 5) and "x3d CPU Ryzen". The HAVN plan did it again ("havn" became "havn hs 420"). Short titles on Kijiji and Marketplace don't match padded searches. | Planner JSON format asks for "the search words the user gave, exactly", plus a rule not to pad them |
| 47 | **Drops the user's skip list** | The CPU plan copied "Skip Poshmark, Temu and Costco"; the HAVN plan returned `skip: []` for "Skip Poshmark, Temu, AliExpress and Costco", so four site agents searched for a PC case on Poshmark and Temu. | Harness: sites named in the request's "Skip ..." phrases are skipped whatever the plan says (`userSkips`, tested) |
| 48 | **Opens the same listing again after re-opening the search** | Kijiji (SK): click 20, back without a note, re-open the search, click 20, back, re-open... Kijiji (MB) the same. 7 such clicks in the two runs. The "[earlier page: ...]" line for that listing was in its context. | Site prompt: open each listing once (those lines show what was opened); an opened listing that doesn't fit gets a one-line note saying why |
| 49 | **Says "found" for listings its own note rules out** | Kijiji (AB): "found, 3", with the note "all pickup only in Alberta". Facebook Calgary, Edmonton and Winnipeg the same. | Site prompt: "found" only when a noted listing meets every must-have and the site's rules, such as pickup distance |
| 50 | **Gives a listing as the site's search link** | Amazon, Kijiji (AB) and Memory Express gave a product page as `url`, so "Places checked" linked to one listing. | Harness keeps the agent's address only when it is a search on that site (template prefix); otherwise the planned search address (tested) |
| 51 | **Closes with prose instead of its result line** | Marketplace (Saskatoon) searched properly, then ended with "Based on my thorough search..."; the harness listed it as a site that never finished. | Harness asks once, without tools, for only the JSON line (tested) |
| 52 | **Sees the price history and doesn't save it** | The check step opened CamelCamelCamel, whose search page showed the 7800X3D at $359.99 and the 9800X3D at $529.98, both labelled "Best Price". It saved nothing from it, wrote notes saying "CamelCamelCamel ... lookup pending", and replied "done" with 5 of 14 steps left. | Check prompt: save model, price, label and link as soon as the search page shows them; "done" only when each picked model has a price-history note |
| 53 | **Puts a status in a field with a meaning** | The same notes put "RTINGS page not found" and "lookup pending" into `needs_lookup`, which the report step reads as "unconfirmed specs: reject". | Check prompt: `needs_lookup` is only for vague listings, never a status |
| 54 | **"Confirms" specs from memory** | "specs_confirmed: AM5 socket, 8-core gaming CPU with 3D V-Cache" after RTINGS had no page and Reddit showed a CAPTCHA. AliExpress's line called its C$395.32 "cheaper than typical Canadian Black Friday pricing" (memory, and false: Amazon had $359.99). | Check prompt: a price or spec goes in a note only if a page shows it (skill rule 2 already says so) |
| 55 | **The report step thinks until it runs out of room** | 35,909 characters of thinking, all 12,000 tokens, 77 characters of JSON (331 s). The loop's cut-off nudge then produced a valid report (125 s more). The same input with thinking off gave a valid report in 5,327 tokens. | Report step runs with thinking off (tested). One comparison so far: re-check on the next runs |
| 56 | **Recommends a far pickup-only listing** | The panel's report made a "new sealed" 9800X3D for $500 on Marketplace Winnipeg (about 780 km, "Winnipeg, MB (pickup)", no delivery wording on the page) its #1, and called it "$29.98 under" the $529.98 store price (the store total is $588.28). The cheapest new X3D, Amazon's 7800X3D at $399.59 with tax, came 6th of 6. The HAVN report did the same: its only pick was a used case for $275 in Winnipeg, whose page offers only Kijiji's own banner ("Courier on Uber can pick up and deliver this item for you", a local courier, not the seller shipping). The report step never saw the distance rule: only site agents get the site rules. | Report prompt: a private sale outside Saskatoon is rejected as "pickup only, too far" unless its note quotes delivery or shipping (tested) |
| 57 | **Invents a preference as a reason** | Rejected a used 7800X3D because "user may prefer new given budget flexibility"; the request said "New or used". | Report prompt: reasons come from the notes or the request, never a guess about what the user prefers |
| 58 | **Leaves listings out of both lists** | Not in items or rejected: AliExpress's two 7800X3Ds, Best Buy's 7800X3D ($559.99), Kijiji's $375 7800X3D, a $600 7950X3D, eBay's two, a sealed $470 7800X3D in Regina. | Report prompt: every listing in the notes appears once, under items or rejected |
| 59 | **Small step wasters, still open** | Clicked one element twice in a row (1 in about 300 steps); 2,565 characters of commentary before a tool call (2 times); didn't open the 9850X3D it saw with steps to spare; opened Best Buy's 7800X3D and saved no note; skipped Best Buy's open-box check; opened an RTINGS address from memory. | Existing rules; not worth more prompt text yet |
| 60 | **Tries every search it can think of** | On sites without the HAVN case, agents ran 4 or 5 search variations (Newegg: "havn hs 420 vgpu pc case", "havn hs 420", "havn case", "havn", "HS 420 VGPU") and many ran to the step limit with nothing found; the skill says to try once more, then stop. | Harness: two different searches per site (four for trades); opening the same search again to get back to its results is free (tested) |
| 61 | **Wrong currency** | Kijiji (MB) noted the Winnipeg case at 275 "USD"; Kijiji prices are Canadian (the check note said CAD). | Not fixed: the report used CAD. Watch for it |

Harness faults found the same night (mine, not the model's):

| Fault | Effect | Fix |
|---|---|---|
| `chrome.scripting.executeScript` had no time limit | A Best Buy search page stopped answering right after a scroll, twice (both runs). Its agent waited 5 minutes each time, and the run waits for every agent, so the report would never have come. Closing the research window ended each hang. | The tool gives up after 20 s, closes the hung window and answers "ERROR: the page stopped responding..."; the next tool opens a fresh window (tested) |
| One research request per message | The user wanted two searches queued before going out; a second Enter during a run does nothing. | Several "@product-research" requests in one message run one after the other, each with its own report; Stop or LM Studio going down ends the queue (tested) |
| Monitor REPEAT fired on any action seen in the last 3 steps | About 10 alarms on routine scroll and go_back, mostly false, each one costing supervisor attention. | REPEAT only for the same action back to back; REVISIT for a click repeated within 4 steps. Replay of this night: 3 REPEAT, 7 REVISIT, all real |
| Monitor labels cut to 22 characters | "Facebook Marketplace (Saskatoon)" and "(Regina)" both showed as "worker:Facebook Market". | Short labels (FB Saskatoon, Kijiji SK) |
| No alarm for one stuck agent | A whole-run "no step" alarm can't see one stuck agent while the other works. | Monitor STUCK: a site agent with no step for 3 minutes before its closing reply. Replay finds both Best Buy hangs at +3 min and nothing else |

Site gaps (the user's decision, not changed): Canada Computers isn't on the approved list, and it was the store with the HAVN HS 420 VGPU at $349.99 ("SAVE $70"). PC parts have no working independent review source: RTINGS doesn't review CPUs, and Reddit (reviews and r/CanadianHardwareSwap, the best used-parts source) shows a CAPTCHA in private windows.

Tokens and time (from LM Studio's own counts): the CPU search took 36 minutes and the HAVN search 22. Site agents made 439 steps with 2.09M prompt tokens (about 4.8k a step; LM Studio reuses the unchanged start of each prompt) and wrote 60k tokens. Where it went to waste: the six far-away second-hand agents per run (Marketplace Regina, Calgary, Edmonton and Winnipeg, Kijiji Alberta and Manitoba) took 151 steps and 589k prompt tokens, 28% of all site work, and none of their finds counted (both wrong #1 picks came from them); the four sites the user had said to skip took 31 steps and 119k tokens; the CPU report step's 12,000 tokens of thinking took 5.5 minutes. The fixes for #47, #55 and #60 remove those; the far-away share is the user's choice of search area (2026-11-27), so I raised it with them instead of changing it.

### Added 2026-12-04 (side chat: 11 Lian Li 140 mm wireless fans for $200)

Run folder: `research/runs/2026-12-04-lianli-fans/` (prompt, raw.jsonl, monitor.txt). First run with the 2026-11-29 fixes loaded, three site agents at a time and four new stores (Canada Computers, Vuugo, PC-Canada, Mike's Computer Shop). The verdict was right ("wait": no 11 fans for $200; the cheapest new one is about $42).

| # | Flaw | What happened | Fix now in place |
|---|---|---|---|
| 62 | **Drops the quantity** | The plan's must-haves left out "11 fans" and the budget became "$200", not "$200 for all 11". The report still multiplied by 11, but a site agent could have called one $48 fan "in budget". | Plan prompt: keep quantities and what the budget covers, with the fan example (tested) |
| 63 | ~~Invents a user request~~ (withdrawn) | My mistake, not the model's: the user had typed "Skip Temu, reddit AliExpress and Poshmark", and the plan's skip "user requested to skip Reddit" was right. I had compared the plan with my draft of the prompt, not with what was sent. | No change (the filter I added was removed). Lesson: check the request as sent, from the log |
| 64 | **Ignores REFUSED** | The search limit worked (19 refusals), but the Edmonton Marketplace agent was refused 9 times in a row and kept inventing searches until its steps ran out. The skill says one REFUSED is enough. | Harness: a second refusal ends the agent's browsing and asks for its JSON line (`runAgent` `stopWhen`, tested) |
| 65 | **Drops the cheapest listing** | Best Buy had "UNI FAN SL INFINITY REVERSE 140 RGB WHITE - 14RSLIN1W" at $42.00, online only. The site's line mentioned it, but it appears in neither "items" nor "rejected", although it was the cheapest new fan anywhere. | Not fixed: the report rule already says every listing appears once; the agent probably didn't add_note it. Watch |
| 66 | **Reads a model list as exhaustive** | Rejected Memory Express's TL140 LCD Reverse Wireless (14RTLLCD1W1W, $69.99, Saskatoon pickup) as "LCD models excluded". The request allowed LCD models and only forgot to list that reverse-LCD code. | Partly my prompt. Watch: a list of codes is examples of a family unless the user says "only" |
| 67 | **Same model, two verdicts** | Amazon's 14RTL1W1B and 14TL1W1B went under "items", while the same models at Newegg were rejected because 11 of them exceed $200; the Amazon ones do too. | Not fixed. Watch |
| 68 | **Re-orders words as a "retry"** | Canada Computers searched "lian li wireless 140", then "lian li 140 wireless" (same results). sites.md says to retry there with the short model name (`tl140`); that search finds the 140 mm fans. | Not fixed: the site note is in its prompt. Watch |

Site results: Mike's Computer Shop was blocked (Cloudflare), so it adds nothing; PC-Canada and Vuugo worked (Vuugo's 140 mm fans were all out of stock). Canada Computers works with short model names only.

Harness faults: two false STUCK alarms at the start came from my own smoke test of moe-ab.mjs (replaying two old CPU-run steps), which the run's raw capture recorded. Lesson: stop the capture before replaying, or capture to a new file. The run's raw.jsonl and monitor.txt were trimmed to the search itself (untrimmed copies kept). The keep-awake script never worked: PowerShell reads `0x80000003` as a negative Int32, so `SetThreadExecutionState` threw (the user was home, so nothing was lost). Fixed in the script: `[uint32]2147483651`.

Tokens and time (LM Studio's counts): 21 minutes from plan to report for 22 sites (the 11-29 searches took 22 and 36 minutes for 20). Site agents: 219 steps, 1.11M prompt tokens, 40k written. Writing is still the slow part: 25 tokens/s per stream with three at once, 2/3 of the model's time. Notes average 314 tokens and a site's closing line is 60% thinking, measured on the 11-29 log.

MoE trial (offline, `research/moe-ab.mjs`, results in the run folder as `ab-*.txt`): the same 43 logged steps (plan, 40 sampled site steps, check, report), each prompt replayed alone, one stream at a time. Both models wrote a valid report.

| | qwen3.5-27b (in use) | qwen3.6-35b-a3b (MoE, Q4_K_M) |
|---|---|---|
| Time for all 43 steps | 8.4 min | 2.8 min |
| Reading the prompt | 905 tok/s | 3,400 tok/s |
| Writing | 41 tok/s | 153 tok/s |
| First token | 4.9 s | 1.3 s |
| Report step | 137 s | 32 s |
| Same next action as the logged run | 27/40 | 21/40 |
| Same page or element, when the action matched | 15/24 | 15/18 |
| Ended a site early (closing line where the log kept browsing) | 0 | 4 (steps 10, 22, 29, 38) |
| Words written per step | 283 tokens | 398 tokens |
| Fits in 24 GB | 64k context, 4 slots | 32k context, 1 slot (23.2 GB) |

The 27B's own 27/40 is the ceiling: at temperature 1.0 it doesn't repeat itself either. Read: the MoE is about 3 times faster, but it closes sites sooner, which could miss listings like #65. A replay only tests one step on the 27B's own history, so it can't show whether a whole MoE run finds as much. Next: one live run in the panel with the MoE, same fan request, compared with this run's report. At 32k context it would need one site lane at a time (one MoE lane still writes faster than three 27B lanes together, 153 vs 75 tok/s).

Reddit-only follow-up (19:20–19:25, 27 model calls, `prompt-reddit.txt`, first run after the Reload and the user's Reddit sign-in): the verdict was "wait", nothing on r/CanadianHardwareSwap. I couldn't check that myself: Claude in Chrome blocks reddit.com, and the monitor wasn't capturing, so there is no log of this run. What's below comes from the report and the code. The report's "Places checked" linked Best Buy, Amazon and Newegg searches that aren't in the morning capture, and `groundReport` only links pages the research window opened: so this run's check step searched those three stores (its `LOOKUP_SITES`), all of which the user had skipped.

| # | Flaw | What happened | Fix now in place |
|---|---|---|---|
| 69 | **Retries with made-up words** (mine and the model's) | The user gave "lian li wireless 140" and second-hand words "lian li fan". The last Reddit search was "lian li uni fan"; "lian li fan" was never used, because the harness didn't count r/CanadianHardwareSwap as second-hand (only sites named in sites.md's short-words line get `shortQuery`). The morning run's Marketplace retries did the same ("lian li uni fan wireless"). | sites.md: r/CanadianHardwareSwap joins the short-words line. Harness: each site agent gets the user's other set of words as a ready retry address (`retryUrl`, tested) |
| 70 | ~~Applies the local-area rule to Reddit~~ (withdrawn) | My mistake: sites.md says only Saskatchewan posts count on r/CanadianHardwareSwap unless the post offers shipping, so rejecting Calgary and Toronto posts on location followed the skill. | No change |
| 71 | **Near-misses left out of the table** | The 120 mm posts are only mentioned in the Reddit line; "Didn't make the list" is empty, with no links. Probably never noted, since they weren't opened. | Site prompt: right-kind listings that plainly fail a must-have get one note together (titles, prices, why, the search link), without opening them (tested) |
| 72 | **Unit slip** | "140 inch" under "What you're looking for". | Harness: `fixUnits` puts back the request's unit in the plan's item and must-haves (before site agents see them) and in the report's requirements, notes and verdict (tested) |
| 73 | **Check step ignores the user's skips** | The "$48–$63 per fan" came from the check step's searches on Best Buy, Amazon and Newegg, all skipped by the user, with no listing to check. | Harness: the check step drops lookup and check sites the user skipped (only the user's skips, so a plan that skips second-hand sites keeps Reddit reviews), and is told to look up only listings from the notes and reply "done" if none qualifies (tested) |
| 74 | **Places list rewritten by the model** (mine) | The report listed all 23 skipped sites, each on its own line, with the model's own reasons, and linked skipped stores to the check step's searches. | Harness: a staged search shows its own record of places (`readReport` `places`); skipped places get no fallback link; sites skipped for the same reason share one line (tested) |

Lesson: run `node monitor.mjs` (capture on) for every live search, so a review can check the request, the words and the pages from the log instead of guessing from the report.

### Added 2026-12-05 (MoE live trial: the same fan request on qwen3.6-35b-a3b)

Full comparison in `docs/moe-evaluation.md`. The first attempt stopped right after its plan: the side panel was closed, and all the work ran in the panel page. Searches now run in the extension's service worker (`src/background/turns.js`), and the second attempt ran to the end (24.6 minutes, verdict "wait", correct).

| # | Flaw | What happened | Fix now in place |
|---|---|---|---|
| 75 | **Thinking loops to the token limit** (MoE) | eBay's closing step repeated one paragraph ("I will write the JSON... One detail: the user's search words...") until 8,000 tokens and never closed its thinking: 117 s lost. The cut-off retry then got the JSON line, so eBay's result was kept. | Agent loop: a reply whose last 300 characters already appeared twice is stopped at once and the step is asked again with thinking off; a second loop in a row ends that agent (tested) |
| 76 | **Notes far fewer listings** (MoE) | Site agents saved 8 notes, against the 27B's 29 on the same request the day before. The report had no candidates; the Amazon TL Wireless 140 listings ($54 to $68) were never noted. Amazon's agent opened the $48.55 TL Wireless 140, read it and went back without add_note. Counting both runs' logs: 9 listings read without a note in each, the 27B's too (Best Buy's TL Wireless 140 single pack). | Harness: before a site agent closes, listings it read without a note are named back to it with their page text and only add_note (tested) |
| 77 | **Turns "I don't need" into a must-have** (MoE plan) | "I don't need another controller, so single packs without one are fine" became the must-have "No controller needed". No listing was rejected for it this time. | Plan prompt: only what the user requires is a must-have; what they don't need, or are fine with either way, is left out (tested) |
| 78 | **Summarizes exact model codes into family names** (MoE plan) | The ten codes in the request (14TL1W1B, ...) became "TL Wireless 140, SL-INF Wireless 140, or LCD versions". | Plan prompt: every model number the user lists stays in the must-have that names it (tested). Agents had matched by name and rejected the wired SL-INF correctly |

### Added 2026-12-05 (test run of #75–78: an X3D CPU search on qwen3.5-27b)

34 minutes, 313 model calls, report valid, no cut-offs. The #76 guard fired 8 times and saved a 9950X3D on Amazon that would have gone unnoted.

| # | Flaw | What happened | Fix now in place |
|---|---|---|---|
| 79 | **Applies the distance rule to some pickups and not others** (and the rule was wrong) | Six potential items were private sales in Regina, Calgary, Edmonton and St. Albert, with "buy" the used 7800X3D in Regina, while five others (Calgary, Edmonton, Winnipeg) were rejected as "pickup only" under the prompt's rule: outside Saskatoon only sellers who deliver count. The user wants all of them: they ask far-away sellers whether they deliver or meet partway. | Prompts and skill: a private listing anywhere in Alberta, Saskatchewan or Manitoba counts however far (r/CanadianHardwareSwap: AB, SK, MB, or anywhere if it ships); the report never rejects one for distance, and a verdict recommending one says to ask the seller about delivery first (tested) |
| 80 | **Notes listings at made-up addresses** | The Edmonton Marketplace agent saved notes on four listings at item/1740008600390049 to ...052, consecutive numbers it never opened. Two reached the potential items; `groundReport` set those aside as unverified, but the report still reasoned from the made-up notes. | Harness: `add_note` refuses a link to a listing page that was never opened, and says to open it or use the search address (search pages and notes without a link are saved). It answers ERROR, not REFUSED, because a site agent stops at a REFUSED. A verdict whose item is set aside as unverified becomes "wait" and says why, instead of "Buy now" over a listing that isn't shown (tested) |
| 81 | **Repeated buttons crowd out listings** | On the Marketplace and Kijiji results, one "Add to My Favourites" button per listing, plus a second link to each listing, took about half of a site agent's 60 elements. | Page reader: a link to an address already listed, or a button with a label already listed, is left out (tested) |

## Harness faults (mine, not the model's)

Found and fixed on 2026-11-20. Each would have been blamed on the model.

| Fault | Effect | Fix |
|---|---|---|
| Sampling forced to temperature 0.2 | The model's thinking looped until the token limit (#17). Its `model.yaml` asks for temperature 1.0, top-k 20, top-p 0.95, presence penalty 1.5. | Sampling left to the model's defaults |
| A dropped stream counted as a round | On 11-13 the engine died and the next four rounds were spent in one second on empty replies. | Retries with a pause; stops if LM Studio stays down |
| Parser lost the final newline | Every reply that ended at `}` wrote a file without a final newline; looked like the model ignoring a review note. | Parser always ends with one newline |
| Each run overwrote the last one's logs | The only copy of the looping reply was lost. | One folder per run |
| Two jobs at once | LM Studio shares the 32k context between requests; a micro-test and a task together hit "Context size has been exceeded" and both were killed. | One model job at a time (`skilltest.mjs` defaults to one request) |
| A crashed check looked like a good attempt | It printed two lines, so the best-attempt keeper kept the broken version. | A crashed check counts as worst |
| My checks were too loose or too tied to one design | 1 px tolerance hid the missing border; a fake DOM test failed a valid design and missed a real bug; real rooms piled up against a limit of 3. | 0.5 px; real flows (create a room as a throwaway account); a code review after the checks pass |

## What works well

- It follows a precise, concrete brief closely. Of 11 review rounds on 2026-11-20, 6 applied every note cleanly in one round (45 to 180 seconds each); the other 5 applied most notes but missed one or broke something else (#22, #23, #24). The more exact the note (the line to write, not a description), the more reliable.
- At its own sampling settings it thinks briefly (1,000 to 9,000 characters) and answers in 1 to 3 minutes on this PC.
- Its weaknesses are all things a check, a guard or a review can catch. On 2026-11-20 every flaw above was caught before it shipped except #19 (the missing border), which went into one commit, was found by a scorer afterwards, and was fixed in the next commit.

## How the `@coding` skill changes were tested (2026-11-22)

`skilltest.mjs` replays a real task from its original files, five times per version, and scores each reply against the mistakes the model actually made (`skilltests/scenarios.mjs`; the scorers are checked against the real bad and good answers in `skilltests/test-scenarios.mjs`). Replies passing every rule, out of 5:

| Scenario | Skill before | Draft 1 | Draft 2 + answer checklist (now live) |
|---|---|---|---|
| Habits legend: include the 1 px border the brief names | 0 | 0 | 3 |
| Assignments: change one line, reword and re-quote nothing | 3 | 2 | 3 |
| Focus rings: soft fade, no stray edits | 4 | 5 | 5 |

What the numbers showed:
- Advice to "list the requirements first" in the skill changed nothing: the model never wrote the list. Making the checklist part of the answer format did (border 0/5 → 3/5).
- Draft 1's "only the lines the task needs" made the model under-deliver: it left out whole files (both files sent 4/5 → 2/5) and the asked-for refactor (custom properties 5/5 → 3/5). Draft 2 says the brief decides the scope instead.
- The system-prompt line "copy unchanged lines exactly" already stopped the quote edits (#20) in every baseline reply, so the skill doesn't repeat it.
- The checklist costs time: replies took 2 to 4 times longer.
- Still open: about 2 replies in 5 leave out a file the brief requires. The browser checks catch it in the real loop.

The previous skill is kept in `skill-drafts/coding-before-2026-11-22/`.

## So the setup is

1. Write the tests and browser checks first, tight (0.5 px, zero changed pixels) and on real flows: they decide what "correct" means. Watch each fail before the model starts.
2. Give it the project's own helpers in context, and the `@coding` skill as its rules. Leave sampling to the model's defaults.
3. Run one model job at a time.
4. Loop until the checks pass (the orchestrator), with the loop guard, transport retries and the typography guard on.
5. Then review: the diff line by line, a screenshot at desktop and phone width, and a code review. Send problems as exact, line-level notes; after two failed rounds on the same point, give the exact target.
