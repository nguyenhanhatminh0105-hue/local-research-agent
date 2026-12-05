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

## Apostrophe inside single quotes

```js
toast({ title: 'Couldn't copy' })   // Wrong: the string ends at "Couldn", the file no longer parses
toast({ title: "Couldn't copy" })   // Right: double quotes around any text with an apostrophe
```

This was sent six times with the parse error in view, including after being told to write an escape code: the escape code came out as a plain apostrophe every time. So the rule is simply: text with an apostrophe goes in double quotes.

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
