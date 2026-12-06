---
'@storycap-testrun/internal': patch
'@storycap-testrun/browser': patch
'@storycap-testrun/node': patch
---

Name the story, and the setting to change, in capture errors

When a capture failed, most errors did not say which story failed or which
setting to change, so in a large Storybook only the test header pointed at the
story. These errors now name the story by name and id, and say where the value
they report is set:

- An error thrown by a hook from the `hooks` option names the hook and the
  phase, and keeps the original error as `cause`:

  ```
  `hooks[1].setup` threw in story "Primary" (example-button--primary): user hook boom
  ```

- `RetakeExceededError` gives the number of captures, the setting it came from
  (the `flakiness.retake.retries` option or a story's
  `screenshot.flakiness.retake.retries` parameter), and points at `interval`,
  `screenshot.mask`, and `screenshot.delay`.
- `MetricsTimeoutError` gives the number of readings and the setting it came
  from, and points at `flakiness.metrics.enabled: false` for a story that never
  settles.
- The `RangeError` for a `flakiness.retake.retries` below 2 or a
  `flakiness.metrics.retries` below 10 uses the same form as the
  `parameters.screenshot` errors, and names the story's `flakiness` parameter
  when the count came from it:

  ```
  Invalid `screenshot.flakiness.retake.retries` parameter in story "Primary" (example-button--primary): expected 2 or more, got 1. ...
  ```

The error classes stay the same. An error thrown by a user hook is now an
`Error` wrapping it, so code that compared the thrown error by identity should
read its `cause`.
