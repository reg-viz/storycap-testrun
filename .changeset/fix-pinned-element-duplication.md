---
'@storycap-testrun/browser': patch
---

Draw sticky and fixed elements once in a stitched full-page capture, where the screen shows them when the capture starts, instead of repeating them in every chunk (issue #297). This is where Playwright's own full-page screenshot, which `@storycap-testrun/node` takes, paints them: a `bottom: 0` footer or a full-screen overlay stays on that screen, and a sticky header stays where it is. Images of stories larger than the viewport that have such elements change.
