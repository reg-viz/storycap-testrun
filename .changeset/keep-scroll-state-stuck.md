---
'@storycap-testrun/browser': patch
---

Draw a sticky element that is a scroll-state container (`container-type: scroll-state`) in the style it has when it is stuck on the first screen in a full-page capture (issue #495). Such an element was turned into `position: relative`, which no `@container scroll-state(stuck: …)` query matches, so a `bottom: 0` bar that adds a shadow once stuck was drawn without it. It now stays sticky and its insets move with each chunk, so it is stuck in every chunk exactly when it is stuck on that screen, as in Playwright's own full-page screenshot, which `@storycap-testrun/node` takes. A scroll-state container under an ancestor with `transform`, `filter` or similar, or with its own `transform`, is still drawn without its stuck style. Images of pages without a scroll-state container do not change.
