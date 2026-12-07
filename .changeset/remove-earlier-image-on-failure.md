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
a verified capture is written back. A story whose parameters are invalid or fail a strict-mode check,
whose page does not settle within `flakiness.timeout`
(`StabilityTimeoutError`), whose retakes never match (`RetakeExceededError`),
whose take or `setup`/`preCapture` hook fails, or, in browser, whose Vitest
hook times out, leaves no image at its output path, so reg-suit reports it as
deleted. A story that is not captured because its test already failed (the
default without `captureFailed`) also has the image an earlier run left
removed; with `--retry`, an attempt that passes writes its image again. In `@storycap-testrun/node`, this needs `@storybook/test-runner`
0.21.0 or later, which reports the failure; with an earlier version the story
is captured as before. Stories that pass keep the same images at the same
paths, and a story skipped with `skip: true` keeps the image from an earlier
run. A `postCapture` or `teardown` hook that throws still fails the story
after its verified image was saved, and that image stays.

`ScreenshotAdapter.removeScreenshot` in `@storycap-testrun/internal` is now
also called with the output path: when a capture starts, when its parameters
are rejected, when a story is not captured because it failed, and, for an
adapter without `moveScreenshot`,
when the capture fails after its takes wrote there.
The `__storycap_removeScreenshot` browser command of the Vitest plugin also
removes the file at an output path that `resolveScreenshotFilepath` returned.

In `@storycap-testrun/node`, a `mask` or `remove` selector that does not parse
as a CSS selector now fails the story with the same error as in browser,
``TypeError: Invalid `screenshot.mask` parameter in story "Bad Mask"
(example--bad-mask): expected a valid CSS selector, got "[[[".``, instead of
Playwright's `SyntaxError: Failed to execute 'querySelectorAll' on
'Document'`, which named neither the story nor the parameter. Its image is
removed like that of any other failed story.
