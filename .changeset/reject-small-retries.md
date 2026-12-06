---
'@storycap-testrun/internal': patch
'@storycap-testrun/browser': patch
'@storycap-testrun/node': patch
---

Reject `flakiness` retry counts that can never succeed, with the minimum and how to turn the check off

`flakiness.retake.retries` below 2 and `flakiness.metrics.retries` below 10 made
every capture fail, even of a static story, with `RetakeExceededError` or
`MetricsTimeoutError` and no hint that the value was the cause. With `retries: 1`
the image was also written before the error.

These values now fail with a `RangeError` that gives the minimum and says that
`flakiness.retake.enabled: false` or `flakiness.metrics.enabled: false` turns the
check off. A small `retake.retries` is rejected before the capture starts. A
small `metrics.retries` is rejected when metrics monitoring starts, so it is
still accepted where monitoring is skipped (browsers other than Chromium).
Skipped stories and disabled checks are not affected. The README states both
minimums.
