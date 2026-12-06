---
'@storycap-testrun/internal': patch
'@storycap-testrun/browser': patch
---

Keep the image of a failed capture out of the output path

Every retake wrote its image to the output path, so a capture that failed
with `RetakeExceededError` left its last unstable frame there, replacing any
image from an earlier run. A visual-regression step run on that directory
could compare the unverified frame, or accept it as a new baseline.

`@storycap-testrun/browser` now writes each take to a temporary file in the
directory of the output path (`.storycap-<random>.tmp`) and moves it to the
output path only after two consecutive takes match. When the takes never
match, a take fails, or the Vitest hook calling `screenshot()` times out, the
temporary file is removed and nothing is moved to the output path (an image
an earlier run left there is removed when the capture starts); a timeout
during the move of a verified image still leaves that image. A temporary
file the page could not remove, such as after a timeout in the last story of
a test file, is removed when Vitest closes, or when its process exits after
Ctrl-C or SIGTERM. A `postCapture` or
`teardown` hook that throws still fails the story after its image was saved.
The image format is still chosen by the output path's extension.

`ScreenshotAdapter` in `@storycap-testrun/internal` gains the optional
`moveScreenshot` and `removeScreenshot` members that do this, and
`isTemporaryScreenshotFilepath` to check that a move keeps a temporary file in
the directory it was taken in. An adapter without `moveScreenshot`, such as
the one in `@storycap-testrun/node`, still writes every take to the output
path, and removes it with `removeScreenshot` when the capture fails.
