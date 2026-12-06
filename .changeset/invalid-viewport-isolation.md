---
'@storycap-testrun/browser': patch
---

Keep an invalid per-story `viewport` override from failing every later story in the file

A story whose `parameters.screenshot.viewport` could not be applied, such as
`{ width: -100 }` or `{ width: 400.5 }`, made every later story in the same test
file fail too, with the same `page.setViewportSize` protocol error. Playwright
records the requested size before the browser rejects it, so the next capture
read the rejected size back as the page's viewport and tried to restore to it.

The override is now checked before the resize: each dimension must be an integer
from 1 to 10000000, and the error names the story and the parameter. If a resize
still fails while the page has an emulated viewport, that viewport is set again,
so the failure stays with the story that caused it.
