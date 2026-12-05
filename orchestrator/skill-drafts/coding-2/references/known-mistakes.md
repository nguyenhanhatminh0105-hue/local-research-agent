# Known mistakes

Real mistakes made in this setup, with the fix. Don't repeat them.

## Using a helper the way a library would

The project's `h()` builds elements from `'tag.class'` plus a props object. It is not React and not a CSS selector.

```js
// Wrong: className becomes a useless "classname" attribute, so no styles apply
h('header', { className: 'page-head' })
// Wrong: the browser is asked to create an element literally named div[role="group"]..., and throws
h('div[role="group"][aria-label="Your browser"].guide-picker')

// Right
h('header.page-head')
h('div.guide-picker', { role: 'group', 'aria-label': 'Your browser' })
```

Rule: read the helper's code first, then use only what it supports.

## Apostrophe inside single quotes (new text only)

```js
toast({ title: 'Couldn't copy' })   // Wrong: the string ends at "Couldn", the file no longer parses
toast({ title: "Couldn't copy" })   // Right: double quotes around new text with an apostrophe
```

This is about text you write or reword. It is never a reason to touch a string you weren't asked to change:

```css
content: ' min';   /* original: keep it */
content: " min";   /* Wrong: no apostrophe in it, and nobody asked; this was changed anyway */
```

## Changing lines nobody asked about

A task changed one tag line in a 270-line file. The reply also switched the curly quotes in five `aria-label`s to straight ones, and reworded `'Add what’s due …'` to `'Add what is due …'` to avoid the curly apostrophe. All of it had to be undone.

Copy every line you aren't changing exactly. If a line has typographic quotes (“ ” ’) you can't type, write a plain `"` or `'` in their place and change nothing else on the line: the tool restores them. Never reword or re-quote a line to get around a character.

## Undoing an earlier fix while applying a new note

Round 2 correctly added `var(--habit-border)` to both legend margins. Round 3 was asked only to delete four unused lines, and also dropped `var(--habit-border)` again, so every letter was 1 px off. Another round turned a clean `done ? 'done' : a.priority` into `bucket === 'late' ? a.priority : a.priority` (both sides the same).

When applying a note, start from the current file and change only what the note names. Earlier fixes stay.

## Removing the wrong line

The note said to remove `align-items: start;` from the `.task` rule. The reply removed `align-self: start;` from `.task > .pebble`, an original line that looks similar. Find exactly what a note names: the same property in the same rule.

## Skipping a requirement no check tests

The brief said "keep the numbers in one place (custom properties), so the legend follows if the card changes". The checks only measured alignment, and the reply repeated `var(--s-5) + 240px + var(--s-5)` instead. The thinking had even planned custom properties. List every requirement before writing, and tick each one off afterwards.

## Code that does nothing

```css
@media (max-width: 960px) {
  .page { --habit-pad-l: var(--s-4); }   /* Wrong: here .habit sets padding directly and the legend is hidden, so nothing reads it */
}
.official-list li > div:first-child { order: -1; }   /* Wrong: that div is already first */
```

## A fade that is really a cut

`mask-image: linear-gradient(to bottom, black 32%, transparent 35%)` stops twelve rings along one hard line through the middle of the timer. A fade is a wide band: `#000 24%, transparent 48%`.

## Rebuilding everything on each click

```js
// Wrong: replaces the whole page, so the pressed button disappears and keyboard focus is lost
button.addEventListener('click', () => { current = id; render(); });

// Right: build once; on click, update only what changed
button.addEventListener('click', () => {
  current = id;
  for (const b of picker.children) b.setAttribute('aria-pressed', String(b.dataset.id === id));
  renderSteps();              // replaces only the steps list
});
```

## Forgetting set-up for things created later

```js
function renderSteps() {
  steps.replaceChildren(...items);   // new buttons contain <i data-icon="copy">
  hydrateIcons(steps);               // Right: turn the new placeholders into icons too
}
```

## Copy-pasted data

The same four install steps were written out five times. Write one helper that takes what differs (`chromiumSteps({ extensionsUrl, developerMode, pin })`) and call it five times.

## Dropping the closing marker of a format

Every file block ended without `=== END FILE ===`. The format is part of the task: finish it.

## Not thinking past the brief

Phone browsers can't install extensions this way, but the first version offered them desktop steps. Ask "who else will open this page?" before sending.
