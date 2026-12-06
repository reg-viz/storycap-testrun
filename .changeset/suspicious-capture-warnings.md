---
'@storycap-testrun/internal': minor
'@storycap-testrun/browser': minor
'@storycap-testrun/node': minor
---

Warn about a capture that passes but looks wrong, and about `parameters.screenShot`

- **Three new checks**, each a warning that names the story and what was
  found, listed in the end-of-run summary and `warnings.json` of the browser
  package and written to stderr by the node package:
  - `emptyRender`: nothing in the page was visible when the story was
    captured. The warning names the element the story renders into and how
    many elements it holds.
  - `unloadedResource`: an `<img>` or a web font had failed to load, or was
    still loading, when the story was captured. The warning lists the URLs,
    shortened as capture records shorten them (query values dropped), and the
    font families. It replaces the plain warning about images and fonts still
    loading after `flakiness.network.timeout`, which was printed once per
    message outside the summary; with `flakiness.network.enabled: false` the
    images and fonts loading at the capture are now listed too (Chromium).
  - `flakyCapture`: the capture passed only after a retake, because two
    consecutive captures differed. The warning lists where they differed, in
    CSS pixels, with the element there.
- **These three never fail a story, in strict mode either**, since they depend
  on timing or on what the story means to show. Turn one off for a story with
  `parameters.screenshot.checks`, for example
  `checks: { emptyRender: false }`.
- **Misspelled `screenshot` key.** A key of a story's `parameters` that differs
  from `screenshot` only in case or by one character, such as `screenShot` or
  `screenshots`, now produces a `misspelledKey` warning, which fails the story
  in strict mode.
- The browser summary says which warnings strict mode would fail, and leaves
  out the `STORYCAP_STRICT=1` hint when none would.
- Images and paths of captures are unchanged. Each capture reads the page once
  more right before its first take, for up to 1 s, and a capture that matched
  only after a retake compares two of its takes in the page, for up to about
  1.5 s within the time left before the test's timeout. The warnings are
  reported after the postCapture and teardown hooks, only for a capture that
  passed.
- `ScreenshotAdapter` gains the optional `getParameterKeys` and
  `inspectCapture` members. The node package now always passes its
  `diagnostics` adapter (with `diagnostics.failures: false` it removes and
  writes nothing) so that the frames of a retake can be compared.
