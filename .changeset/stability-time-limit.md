---
'@storycap-testrun/internal': minor
'@storycap-testrun/browser': minor
'@storycap-testrun/node': minor
---

Fail a story that does not settle within a time limit, with an error that names it

A story whose page never settled, such as one with a web font that never
loads, ran until the test runner's own timeout killed it: Vitest's
`Hook timed out in 30000ms` or Jest's `Exceeded timeout of 15000 ms for a
test`. Neither names the story or the setting to change. The wait for the page
to settle before a capture (page load, in-flight requests, metrics monitoring,
and the check for images and fonts still loading) now has a time limit, the new
`flakiness.timeout` option, and a story that has not settled by then fails with
`StabilityTimeoutError`:

```
StabilityTimeoutError: The page of story "FontNeverLoads" (explore--font-never-loads) did not settle within 24000 ms, the time limit set by the default of the `flakiness.timeout` option (80% of the Vitest `hookTimeout` of 30000 ms). Still loading when the limit passed: font "Brand". If the story takes a while to settle, set the `flakiness.timeout` option, or the `screenshot.flakiness.timeout` parameter for this story, to a larger value below the test runner's timeout; ...
```

The default is shorter than the runner's own timeout:

- `@storycap-testrun/browser`: 80% of the Vitest project's `hookTimeout`, read
  when the capture runs (24000 ms with the browser-mode default of 30000 ms).
  When `hookTimeout` is `0`, 24000 ms.
- `@storycap-testrun/node`: 12000 ms, 80% of the test-runner's default test
  timeout of 15000 ms. It does not follow a raised `--testTimeout` (or
  `testTimeout` in `test-runner-jest.config.js`), which the test cannot read:
  if you raised it, set `flakiness.timeout` too.

The `delay` parameter and the retakes come after the wait and do not count
against the limit, and
`flakiness.metrics.retries` keeps its default of 1000. A request that never
finishes still ends the wait after `flakiness.network.timeout` (10000 ms) with
a warning, below the limit, so such a story keeps passing.

Trade-off: a story that settles only after the new limit, but before the
runner's timeout, passed before and now fails. In `@storycap-testrun/browser`
with default settings, that is a story whose wait takes between 24 and about
30 seconds; in `@storycap-testrun/node`, between 12 and about 15 seconds,
minus the time its render and play function take. Raise `flakiness.timeout`,
or set `parameters.screenshot.flakiness.timeout` for that story, below the
runner's timeout.

`parameters.screenshot.flakiness` accepts `timeout` too. A `flakiness.timeout`
that is not a finite number above 0 fails the story with an error naming the
story and the setting.

Passing stories capture the same images at the same paths as before.

For adapter implementors: `ScreenshotAdapter.getDefaultStabilityTimeout` is
new and required. `ScreenshotAdapter.waitForStable` now always receives a
`signal`, which also aborts when the time limit passes.
