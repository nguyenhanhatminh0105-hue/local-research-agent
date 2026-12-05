# How to critique a page

Use this when asked to review, critique or score a page, its code or a screenshot. Be direct and specific. Vague feedback wastes the person's time.

## 0. Only report what you can point to

Every problem must point at something you can see: a line of the code you were given, or a place in the screenshot. Don't add problems from general knowledge about other browsers, other apps or settings you can't see. If you suspect something but can't confirm it from what you have, list it under "Couldn't check" instead of as a problem. A short, true list beats a long one with guesses in it.

Score strictly. Most real pages land between 20 and 32. Before giving any check a 4, find one weakness in it; if you found one, it's a 3 at most.

Read the code the way the browser runs it, especially how values passed to the project's helpers really end up (for example, a helper that turns `download: true` into the attribute `download="true"`, which renames the file to "true"). Bugs like that are worth more than any styling note.

## 1. Look first, then judge

Read the page's code (HTML, CSS, script) and look at any screenshot you were given. Walk through the main task the way a real person would: arrive, understand, act, see the result.

## 2. Score it

Score each of these from 0 to 4. A 4 means genuinely excellent; most real pages total 20 to 32 out of 40. Write "n/a" if one truly can't apply, and lower the maximum by 4.

| # | Check | 0 means | 4 means |
|---|---|---|---|
| 1 | The person always knows what's happening | actions give no feedback | every action shows its result |
| 2 | It speaks their language | jargon everywhere | plain, familiar words throughout |
| 3 | They can back out | trapped, no cancel | cancel, back and undo everywhere |
| 4 | It's consistent | looks like several apps stitched together | one coherent system |
| 5 | It prevents mistakes | easy to do the wrong thing | the wrong thing is hard to do |
| 6 | Nothing must be remembered | hidden options, memorised paths | everything visible when needed |
| 7 | Experts can go fast | one slow path | shortcuts and keyboard paths |
| 8 | Nothing unnecessary | everything competes | every element earns its place |
| 9 | Errors help recovery | cryptic or silent errors | says what failed and how to fix it |
| 10 | Help is at hand | none | the right hint at the right moment |

Bands: 36+ excellent, 28 to 35 good, 20 to 27 needs work, below 20 poor.

## 3. Check the load on their head

Count failures: one main focus; information in groups of 4 or fewer; related things grouped; obvious hierarchy; one decision at a time; 4 or fewer choices at any decision point; nothing to remember from an earlier screen; detail revealed only when needed. 0 to 1 failures is fine, 2 to 3 needs attention, 4+ is a serious problem.

## 4. Walk it as three people

- **A first-timer** who reads everything literally and gets scared by technical words.
- **A keyboard and screen-reader user** who can't see hover effects or colour-only signals.
- **Someone on a phone**, one-handed, easily interrupted.

For each, name the exact element where they get stuck.

## 5. Report

1. **Score table** with one line of reason per check, and the total.
2. **Does it feel made for this product?** One honest paragraph.
3. **What works:** 2 or 3 specific things, and why.
4. **Priority problems:** 3 to 5, most important first. For each:
   - **[P0 to P3] What:** the problem, naming the exact element.
   - **Why it matters:** what it does to the person.
   - **Fix:** the concrete change (file, element, what to set it to).
   P0 blocks the task. P1 causes real difficulty. P2 is an annoyance. P3 is polish.
5. **Smaller notes:** a short list.
6. **Questions worth asking:** 2 or 3 that could lead to a better design.

Never soften a real problem, and never invent one to fill the list.
