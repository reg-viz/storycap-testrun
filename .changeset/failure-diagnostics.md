---
'@storycap-testrun/internal': minor
'@storycap-testrun/browser': minor
'@storycap-testrun/node': minor
---

Record why a capture failed when the page does not settle or the retakes never match

When a story fails with `MetricsTimeoutError`, `StabilityTimeoutError` or
`RetakeExceededError`, storycap now watches the page for one second and
records what kept it from settling: the page metrics that kept changing, the
elements added, removed or changed (named by a CSS selector), the animations
still running and their targets, the images and fonts still loading, and the
requests in flight when the wait ended. For `RetakeExceededError` it also
keeps the last two captures, which differ, and the regions where they differ
with the elements there.

- **The error** ends with a one-line summary of what was seen and the path of
  the full report.
- **The report** goes to `<diagnostics.dir>/failures/`, outside the screenshot
  output: `report.md`, `report.json` and, for a retake failure, `frame-1.png`
  and `frame-2.png`. The browser package puts each Vitest project in a
  directory of its own. `diagnostics.dir` defaults to
  `__storycap_diagnostics__` in the current working directory; in the node
  package it is a new `screenshot()` option, `diagnostics.dir`.
- **On by default.** Turn it off with `diagnostics.failures: false` (a plugin
  option in the browser package, a `screenshot()` option in the node package)
  to fail as before.
- **Stale reports are removed.** When `screenshot()` runs for a story, the
  report an earlier run wrote for it is removed, also when the story failed in
  its play function, is skipped, or fails parameter validation. A story that
  captures is not watched and writes nothing. The report of a story that no
  longer reaches `screenshot()` (deleted, renamed, filtered out) stays.
- **Tradeoff.** The second of watching comes after the failure, so a failing
  story takes about a second longer, and a `StabilityTimeoutError` arrives
  about a second after the `flakiness.timeout` limit. The default limits leave
  room for it. In the browser package the watching is fitted into what is left
  of Vitest's `hookTimeout`: shorter when little is left, and skipped, with a
  note after the unchanged error, when under a second is left. In the node
  package, whose test timeout storycap cannot read, a `flakiness.timeout` set
  within about two seconds of Jest's timeout may now end in Jest's timeout.
- **Adapters.** `ScreenshotAdapter` has a new optional `diagnostics` member,
  `DefaultStabilityTimeout` a new optional `runnerTimeout`, and
  `RequestTracker` a new `getPendingRequests()`.
