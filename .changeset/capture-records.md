---
'@storycap-testrun/internal': minor
'@storycap-testrun/browser': minor
'@storycap-testrun/node': minor
---

Add opt-in capture records for comparing two runs

With `diagnostics.records: true` (the browser plugin option, or the node
`screenshot()` option) or `STORYCAP_RECORDS=1`, storycap writes one JSON
record per story it runs for, passing or failing, to
`<diagnostics.dir>/records/`. A record holds the story's visible text, the
images and web fonts in the page with their state, the requests it finished
and those still in flight with their HTTP status, and the number of
screenshots taken. Values that change between runs of the same code (the
start time, the time spent in each wait, request timings, the error message)
are kept apart under `run`, so `diff` over `jq 'del(.run)'` of two records
shows only what rendered differently, such as a web font that loaded in one
run and failed in the other.

Records are off by default and write nothing then. With them on, file count
and artifact size grow with the Storybook, and each story spends a few
milliseconds reading the page after its capture. Screenshots are unchanged.
With records on, importing `@storycap-testrun/browser` raises the page's
Resource Timing buffer from 250 to 10000 entries, so that a story loading
hundreds of images lists all of them.

`@storycap-testrun/internal`: adds `ScreenshotAdapter.records`
(`CaptureRecordsAdapter`), `inspectCapturePage`, `extendResourceTimingBuffer`,
`buildCaptureRecord`, `createCaptureRecorder`, `stringifyCaptureRecord`,
`resolveCaptureRecordPath`, `CAPTURE_RECORDS_DIRNAME`, their types
(`CaptureRecord`, `CapturePageState`, `CaptureRecorder`,
`CaptureRecordStatus`, `CaptureRecordRequestKind`),
`RECORDS_ENVIRONMENT_VARIABLE`, `parseEnvironmentFlag` and the `records` key
of `ScreenshotDiagnosticsOptions`.
