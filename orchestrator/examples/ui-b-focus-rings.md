Keep the raked rings on the Focus page from running behind the form controls.

## What's there now

The right-hand panel (`.focus-panel`) shows the timer with 12 raked rings behind it. The rings are an SVG inside `#rake` (class `rake`): an absolutely positioned square, 560 px wide and tall (440 px at 960 px and below), centred with `left: 50%; top: 50%; translate: -50% -58%`, so it sits a little above the panel's middle. The circles are drawn at radius 50 to 96 in a 200 × 200 viewBox. The rings are the session's progress: during a session they fill in one by one.

Before a session starts, the setup form (`#setup`: the 15/25/50/90 min picker, the "Working on" select, the "Ring a bell" option and the Begin button) sits over the rings' lower half. Ring lines cross every control and strike through the "Ring a bell when time's up" label, which makes it hard to read.

## What to do

- While the setup form is showing, fade the rings out above the form: keep the rings around and above the time (they frame it), and let them fade to fully transparent before they reach the length picker.
- While a session runs (`#running` is showing) and on the done screen (`#done` is showing), show every ring exactly as now, with no mask. These states are switched with the `hidden` attribute on `#setup`, `#running` and `#done`.
- Use a CSS `mask-image` gradient on the rake, applied only while the form is visible, for example with `.focus-panel:has(#setup:not([hidden])) .rake { … }`. A mask works on transparency, so it suits the light and dark themes alike. Add the `-webkit-mask-image` twin too.
- Work out where the form starts relative to the rake box at both sizes. Remember the box is shifted up by 58% of its own height, and the panel centres its content vertically.

## Files

Only `web/src/styles/focus.css`.

## Checks

The project is built, then a browser screenshots small areas with the rings shown and hidden and counts the pixels that change. Before a session: zero changed pixels around each control, and clear ring pixels above the time. During a session and on the done screen: no mask and full rings. Tested at 1280 px (light and dark) and 390 px.
