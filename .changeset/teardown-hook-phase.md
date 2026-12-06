---
'@storycap-testrun/internal': minor
'@storycap-testrun/browser': minor
'@storycap-testrun/node': minor
---

Add a `teardown` hook phase that runs after every capture, and clean up after a failed capture

When a capture failed after the `setup` hook phase, the built-in animation
style and mask boxes stayed in the page, and so did any change a user hook made
in `setup` and undid in `postCapture`. The next story in the same file was then
captured with them, and its test still passed.

Hooks now have a `teardown` method. It runs at the end of every capture,
whether it succeeded, failed, or (in `@storycap-testrun/browser`) was stopped
because the Vitest hook calling `screenshot()` timed out. Hooks run their
`teardown` in reverse order, after the built-in hooks, and every one runs even
when another throws.
`postCapture` still runs only after the screenshot was saved.

The built-in animation and mask hooks remove what they added in `teardown`, so
a failed capture no longer leaves them in the page. On success, they still
remove it in `postCapture` as before, so screenshots do not change.

If the capture failed, its error is the one `screenshot()` throws, and an error
from `teardown` is logged with `console.error`. Otherwise an error from
`teardown` makes `screenshot()` throw it.
