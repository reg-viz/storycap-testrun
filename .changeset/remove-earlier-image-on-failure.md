---
'@storycap-testrun/internal': patch
'@storycap-testrun/browser': patch
'@storycap-testrun/node': patch
---

Leave no image at the output path of a story whose capture fails

A failed capture left the image an earlier run wrote at the story's output
path, so a visual regression step compared that outdated image as if it were
this run's result, and an agent re-running a story locally could not tell
the two apart. In `@storycap-testrun/node`, a capture that failed with
`RetakeExceededError` also left its last unstable frame there.

Now, in both `@storycap-testrun/browser` and `@storycap-testrun/node`, the
image at a story's output path is removed when its capture starts, and only
a verified capture is written back. A story whose parameters are invalid,
whose page does not settle within `flakiness.timeout`
(`StabilityTimeoutError`), whose retakes never match (`RetakeExceededError`),
whose take or `setup`/`preCapture` hook fails, or, in browser, whose Vitest
hook times out, leaves no image at its output path, so reg-suit reports it as
deleted. Stories that pass keep the same images at the same paths. A skipped
story, or one not captured because its test already failed (see
`captureFailed`), keeps the image from an earlier run. A `postCapture` or
`teardown` hook that throws still fails the story after its image was saved.

`ScreenshotAdapter.removeScreenshot` in `@storycap-testrun/internal` is now
also called with the output path: when a capture starts, and, for an adapter
without `moveScreenshot`, when the capture fails after its takes wrote there.
The `__storycap_removeScreenshot` browser command of the Vitest plugin also
removes the file at an output path that `resolveScreenshotFilepath` returned.
