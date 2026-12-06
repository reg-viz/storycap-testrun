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

These values are now rejected with a `RangeError` before any capture step runs.
The message gives the minimum and says that `flakiness.retake.enabled: false` or
`flakiness.metrics.enabled: false` turns the check off. When a check is disabled,
its `retries` is not checked. The README states both minimums.
