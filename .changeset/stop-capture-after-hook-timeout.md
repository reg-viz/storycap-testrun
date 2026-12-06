---
'@storycap-testrun/internal': patch
'@storycap-testrun/browser': patch
---

Stop `screenshot()` when the Vitest hook calling it times out

When the `afterEach` hook that calls `screenshot()` timed out, the call kept
running while Vitest rendered the next story. It then captured the next story
and wrote it under the timed-out story's name, and its viewport restore ran in
the middle of the next story's capture, which failed with
`page.screenshot: Clipped area is either empty or outside the resulting image`.

`screenshot()` now stops when Vitest aborts the test context's `signal`: it
starts no further step, hook or capture, removes the animation style and mask
boxes it added, and restores the viewport right away. The timed-out story
writes no image, and the next story is captured normally.

A signal that is already aborted when `screenshot()` is called, such as after
the test itself timed out, is ignored. Such a story failed, so it is captured
only with the `captureFailed` option (see the change that skips failed stories).
Vitest cannot abort that signal a second time, so a story whose test and
`afterEach` hook both time out is not stopped by this change.
