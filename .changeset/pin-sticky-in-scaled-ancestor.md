---
'@storycap-testrun/browser': patch
---

Draw sticky elements where the first screen shows them in a full-page capture when an ancestor has CSS `zoom` or `transform: scale()`, or the element itself has `zoom` (issue #499). The distance from an element's place in the flow to where it is stuck is measured in the viewport's pixels, but `top` and `left` are in the element's own, so under `zoom` or `scale()` the offset was scaled twice: a `top` sticky header was drawn too low or too high and a `bottom: 0` bar could disappear from the image. The scale between the two is now read from the element, so the image matches Playwright's own full-page screenshot, which `@storycap-testrun/node` takes. Images of pages without `zoom` or `scale()` do not change.
