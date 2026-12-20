---
'@storycap-testrun/browser': patch
---

Draw sticky and fixed elements once in a stitched full-page capture, where the first screen shows them, instead of repeating them in every chunk (issue #297). This is where Playwright's own full-page screenshot, which `@storycap-testrun/node` takes, paints them: a `bottom: 0` footer or a full-screen overlay stays on the first screen, and a sticky header stays where it starts. Images of stories larger than the viewport that have such elements change.
