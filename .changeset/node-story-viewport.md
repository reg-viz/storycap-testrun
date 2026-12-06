---
'@storycap-testrun/node': minor
---

Capture a story at the size its `parameters.screenshot.viewport` sets in `@storycap-testrun/node`

The parameter was accepted and checked, but the screenshot was always taken at
the test-runner's viewport. The page is now resized with
`page.setViewportSize()` before the `setup` hooks run and restored after the
`teardown` hooks, so the stories that follow keep the original size. An omitted
dimension keeps the page's current size. Stories without the parameter are
captured as before.
