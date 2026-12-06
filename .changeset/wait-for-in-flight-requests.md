---
'@storycap-testrun/internal': minor
'@storycap-testrun/browser': minor
'@storycap-testrun/node': minor
---

Wait for images, fonts and other requests still in flight before a capture (Chromium)

A story whose image or web font took longer than about 500 ms to load was
captured with it missing, and the test passed. The capture now waits for
requests still in flight, seen through the CDP `Network` domain, together with
the metrics check, and repeats both until they settle at the same time.

- Scripts, stylesheets, images and fonts hold the capture until they finish.
- Fetch and XHR requests hold it until no request has started or finished for
  `flakiness.network.quietPeriod` (500 ms), so a story that leaves a request
  pending on purpose, like a loading state, is not held until the timeout.
- `flakiness.network.timeout` (10000 ms) bounds the wait. When it passes, the
  screenshot is taken anyway and a warning lists the requests still in flight.
- In `@storycap-testrun/browser`, `<img>` elements and web fonts still
  loading are waited for too, since requests are tracked from the start of
  each capture and the requests of a story's first render are not seen.
- After `delay` and before the preCapture hooks, in both packages, `<img>`
  elements and web fonts still loading are waited for again, within what is
  left of the timeout, for an element that mounts after the wait above has
  ended.

This only makes the wait longer, so only images captured while something was
still loading change. In other browsers than Chromium nothing changes.

Only fetch and XHR requests end the wait after the quiet period. A slow image
cannot be told apart from one that never loads, so an image, font, script or
stylesheet whose request never finishes now adds up to the timeout (10 s) to
its story on every run, and the warning names its URL. To avoid that for one
story, set `parameters.screenshot.flakiness.network.enabled: false`, or a
shorter `parameters.screenshot.flakiness.network.timeout`; the same keys of the
`flakiness.network` option change it for every story.

New option `flakiness.network.minimumWait: false` in
`@storycap-testrun/browser` skips the 500 ms every capture waited for no
request to finish before the checks. It makes captures faster, but can change
images of stories whose content appears on a timer within that time, or waits
for a fetch or a CSS background image the story started before the capture
(requests are tracked only from the start of the capture; a loading `<img>`
that is not `loading="lazy"`, and a loading web font, are still waited for),
so it is off by default. It applies only while the wait for in-flight requests runs.
It has no effect in `@storycap-testrun/node`, whose only fixed wait is the
test-runner's `networkidle` step after a page load: the story of that capture
renders before requests are tracked, so the step stays.

`parameters.screenshot.flakiness` accepts `network` with the same keys, to
change the wait for one story.

For adapter implementors: `ScreenshotAdapter.waitForStable` now receives
`{ metrics, network, signal }` instead of `{ enabled, retries, signal }`, and
the `CDPSession` type also requires `on` and `off` for the `Network` events.
The new optional `ScreenshotAdapter.waitForLoadingResources` is called after
`delay` and before the preCapture hooks while `flakiness.network.enabled`.
