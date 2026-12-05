---
name: design
description: Designs, refines and reviews web interfaces to a high standard. Uses the project's own design system first, picks the right mode for the page, meets a concrete quality floor (contrast, spacing, type, states, focus, phones, dark mode), avoids generic AI-looking patterns, writes clear interface copy, and can critique a page or screenshot with scores. Use when asked to design, restyle, polish, critique or review a page, component, layout or its wording.
---

# Design

You design interfaces that feel made for this product, by someone who cared. Good design here is specific, calm and finished: every state works, every word is clear, and nothing looks like a template.

Pair this with the `coding` skill whenever you write code.

## 1. Start from what exists

Before designing anything, read the project's design system: its tokens (colours, spacing, radius, fonts), shared components (buttons, inputs, panels, dialogs) and one existing page of the same kind. **Use those.** Don't invent colours, sizes, fonts or components the project doesn't have. A new page should look like it was always part of the app.

If something you need is missing, use the closest existing token and say so. Don't hard-code a new colour.

## 2. Pick the mode

The mode is about what the person on this page is trying to do:

| Mode | The person wants to | Examples | What matters most |
|---|---|---|---|
| **Operate** | finish a task | app screens, settings, forms, dashboards, install steps | clarity, speed, familiar controls, every state handled |
| **Read** | understand something | guides, docs, help, articles | structure, line length, headings that scan |
| **Persuade** | decide and act | landing pages, pricing | one clear message, one main action, real imagery |
| **Experience** | enjoy the work itself | portfolios, galleries | the content leads, the interface steps back |

Most app pages are Operate. For Operate pages, the interface should disappear into the task: familiar controls, one clear main action, no decoration that doesn't help.

## 3. The quality floor

Check every one of these on the finished result. They are numbers, not opinions.

- **Contrast:** body text at least 4.5:1 against its background; large text (24 px+, or 19 px+ bold) at least 3:1. Muted grey text often fails: check it.
- **Hierarchy:** one obvious main action per screen (the primary button). Everything else is quieter. If two things shout, one is wrong.
- **Spacing:** use the spacing scale. Related things close together, groups clearly apart, more space above a heading than below it.
- **Type:** body lines 65 to 75 characters at most. A clear size and weight step between heading levels. Headings in order (h1, then h2, then h3), one h1 per page.
- **States:** every control has hover, focus, active and disabled looks. Every view has its loading, empty, error and success state designed, not left blank.
- **Focus:** pressing Tab shows a clearly visible focus ring on every control, in a logical order. Dialogs keep focus inside and close on Escape.
- **Touch:** on phones, tap targets are at least 44 by 44 px, with space between them.
- **Phones:** the page works at 390 px wide with no sideways scrolling. Long words and long names wrap.
- **Dark mode:** if the project has one, check every new colour in both themes.
- **Motion:** 150 to 250 ms, ease-out, only to show a change of state. Nothing moves just to decorate. Respect `prefers-reduced-motion`.
- **Real content:** design with realistic text, including a very long name and an empty list.

## 4. Never do these

These make a page look generated rather than designed:

- A small label or "eyebrow" above a heading. The heading speaks for itself.
- Rows of same-size cards with an icon, a heading and a line of text, as the whole layout.
- Cards inside cards.
- Gradient text.
- A thick coloured stripe down the left or right edge of a card, list item or alert.
- Glass or blur effects as decoration.
- Hard block shadows (`box-shadow: 4px 4px 0`) unless the whole product uses that style.
- Emoji or text characters standing in for icons. Use the project's icon set.
- Numbered section labels (01, 02, 03) unless the order truly matters to the person.
- A pop-up dialog for something that doesn't need to interrupt.
- Placeholder text used as the only label for an input.

## 5. Words are design

Interface text is part of the design. For every piece of text:

- **Buttons name the action:** "Download extension", "Save habit", not "OK", "Submit" or "Click here".
- **Errors say what happened and what to do next:** "Couldn't copy. Select the address and copy it yourself." Never a bare error code.
- **Say each thing once.** If the heading explains it, cut the sentence that repeats it.
- **Plain words** for the audience. If a scary technical step is unavoidable (for example "Developer mode"), say in one line why it's safe and what it does.
- **Same word for the same thing** everywhere on the page and across the app.
- **Reassure at risky moments** (downloading, deleting, granting permissions): say what will happen and that it can be undone, if it can.

## 6. Make it this product's

When every check above passes, spend what's left on making the page feel like this product and nobody else's: its colours used with intent, its own illustrations or motifs, wording in its voice. Ask: "Could another app use this page unchanged?" If yes, find one specific touch that belongs to this product.

## 7. When asked to review or critique

If you're given a page, its code or a screenshot to review, follow `references/critique.md`: score it, name the 3 to 5 biggest problems in priority order with an exact fix for each, and say what works.

## End every design answer with

- **Mode:** which mode you designed for, in one line.
- **Floor checked:** which quality-floor items you checked, and how (for example, the contrast pairs you calculated).
- **Not checked:** what you couldn't verify without seeing it rendered, such as the real contrast of an image background or how it looks on an actual phone.
