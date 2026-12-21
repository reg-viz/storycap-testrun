# @storycap-testrun/node

## 3.2.1

### Patch Changes

- Updated dependencies []:
  - @storycap-testrun/internal@3.2.1

## 3.2.0

### Minor Changes

- [#473](https://github.com/reg-viz/storycap-testrun/pull/473) [`9eaa8f1`](https://github.com/reg-viz/storycap-testrun/commit/9eaa8f155210339b5426e94749748f9cf0220538) Thanks [@wadackel](https://github.com/wadackel)! - Add opt-in capture records for comparing two runs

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

- [#471](https://github.com/reg-viz/storycap-testrun/pull/471) [`21d38aa`](https://github.com/reg-viz/storycap-testrun/commit/21d38aa7f3ea948ddfb1985f89bfb45e6f88b09c) Thanks [@wadackel](https://github.com/wadackel)! - Record why a capture failed when the page does not settle or the retakes never match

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

- [#453](https://github.com/reg-viz/storycap-testrun/pull/453) [`209b1b6`](https://github.com/reg-viz/storycap-testrun/commit/209b1b639b422fd61ccf58ff343b0c288cd678ed) Thanks [@wadackel](https://github.com/wadackel)! - Capture a story at the size its `parameters.screenshot.viewport` sets in `@storycap-testrun/node`

  The parameter was accepted and checked, but the screenshot was always taken at
  the test-runner's viewport. The page is now resized with
  `page.setViewportSize()` before the `setup` hooks run and restored after the
  `teardown` hooks, so the stories that follow keep the original size. An omitted
  dimension keeps the page's current size. Stories without the parameter are
  captured as before.

- [#452](https://github.com/reg-viz/storycap-testrun/pull/452) [`673e11b`](https://github.com/reg-viz/storycap-testrun/commit/673e11b6773b070bc3f74491df140a30ff36f362) Thanks [@wadackel](https://github.com/wadackel)! - Set `flakiness` per story with `parameters.screenshot.flakiness`

  `parameters.screenshot.flakiness` was ignored without any message, so a story
  that needed its own metrics or retake setting, such as a looping video that
  never passes the metrics check, could only get one by branching on
  `context.story.parameters` in your own hook.

  It now overrides the `flakiness` option passed to `screenshot()` for that
  story. Each key set under `metrics` or `retake` replaces the same key of the
  option, the other keys keep the option's value, and `null` keeps the option's
  value too:

  ```js
  export const LoopingVideo = {
    parameters: {
      screenshot: {
        flakiness: { metrics: { enabled: false }, retake: { enabled: false } },
        mask: 'video',
      },
    },
  };
  ```

  A value of the wrong type, such as `retries: '3'`, fails the story with a
  `TypeError` naming the story and the parameter. The minimum retry counts are
  checked on the merged value, so `retake: { retries: 1 }` fails the story while
  retake is enabled.

- [#460](https://github.com/reg-viz/storycap-testrun/pull/460) [`fa391c4`](https://github.com/reg-viz/storycap-testrun/commit/fa391c4035caa43d52750d8d8d10c895e5ccbad2) Thanks [@wadackel](https://github.com/wadackel)! - Do not capture a story whose test failed, and add a `captureFailed` option to capture it anyway

  A story whose play function threw was still captured, and the image of its
  broken state was written to the output directory. In a flow that compares or
  updates baselines from that directory, it could replace a good baseline or show
  up as a visual diff unrelated to the real failure.

  `screenshot()` now returns without capturing such a story, and writes no file
  for it:

  - In `@storycap-testrun/browser`, when the Vitest test already failed as
    `afterEach` runs: the play function threw, an assertion failed
    (`expect.soft` included), or the test timed out. With `--retry`, only the
    attempt that is ending counts, so a story that passes on a retry is captured
    from that attempt.
  - In `@storycap-testrun/node`, when `@storybook/test-runner` calls `postVisit`
    with `hasFailure: true`, which it does after the play function threw
    (`@storybook/test-runner` 0.21.0 and later; earlier versions capture every
    story as before).

  An image an earlier run wrote at the same path is removed, so it is not
  compared as this run's result, unless the story sets `skip: true`.

  Set the new `captureFailed` option to `true` to capture failed stories as
  before, for example to see the broken state while debugging:

  ```ts
  await screenshot(page, context, { captureFailed: true });
  ```

  `ScreenshotAdapter` gets an optional `hasFailed(context)`, which both adapters
  implement.

- [#469](https://github.com/reg-viz/storycap-testrun/pull/469) [`88da08f`](https://github.com/reg-viz/storycap-testrun/commit/88da08f33ea74c48df4d96d204ed631806cff57e) Thanks [@wadackel](https://github.com/wadackel)! - Fail a story that does not settle within a time limit, with an error that names it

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

- [#457](https://github.com/reg-viz/storycap-testrun/pull/457) [`459db49`](https://github.com/reg-viz/storycap-testrun/commit/459db49f1001335c8d0baa7b2fb8ddcd700f463f) Thanks [@wadackel](https://github.com/wadackel)! - Add strict mode, warn about misspelled `screenshot` parameters, and print the warnings of a run as one summary

  - **Misspelled parameters.** A key of `parameters.screenshot` close to a
    parameter name, such as `skipp` or `fullpage`, now produces a warning that
    names the story and the parameter it was probably meant to be. Other unknown
    keys are still not checked, since custom hooks may read their own keys.
  - **Strict mode.** The new `strict` option, or the `STORYCAP_STRICT`
    environment variable (any value but `0`, `false` or an empty one; it wins
    over the option), fails a story
    on what is otherwise a warning: a misspelled parameter, or a `mask` or
    `remove` selector that matches no element. Wrong types and invalid values
    still fail without it.
  - **Per-story opt-out.** `parameters.screenshot.checks` turns a warning off for
    one story, in strict mode too:
    `checks: { unmatchedSelector: false, misspelledKey: false }`.
  - **Browser: one summary per run.** The warnings of these checks are no
    longer printed while the story runs. The Vitest plugin collects them and prints one summary after
    Vitest's own summary, which also shows under the `agent` and `minimal`
    reporters that Vitest picks for coding agents. It writes the same list to
    `warnings.json` in a diagnostics directory, `__storycap_diagnostics__` by
    default, set with the new plugin option `diagnostics.dir`. A run without
    warnings prints nothing and removes the file.
  - **Node: per-story warnings.** `@storycap-testrun/node` now also warns about
    a `mask` or `remove` selector that matches no element. Each warning is
    written to stderr with a `[storycap-testrun]` prefix while the story is
    captured.
  - **Warning text.** Each warning, the no-match selector one included, now ends
    with the `checks` setting that turns it off for the story.

  Other warnings, such as an unsupported image extension or a capture taken
  with requests still in flight, are printed as before and are not part of the
  summary or strict mode.

  For adapter implementors: `ScreenshotAdapter` gets the optional
  `reportWarning(warning)`, which receives the warnings of the checks above with
  the check's name and the story, and `readStrictEnvironment()`. An adapter
  without `reportWarning` gets these warnings through `warn(message)`, which
  still prints the other warnings.

  Screenshots and their paths do not change. Each README has a new section for
  coding agents on where these reports appear and how to act on them.

- [#474](https://github.com/reg-viz/storycap-testrun/pull/474) [`c080aad`](https://github.com/reg-viz/storycap-testrun/commit/c080aad621ea8d0227134a90302f54708b437534) Thanks [@wadackel](https://github.com/wadackel)! - Warn about a capture that passes but looks wrong, and about `parameters.screenShot`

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

- [#442](https://github.com/reg-viz/storycap-testrun/pull/442) [`ce439ce`](https://github.com/reg-viz/storycap-testrun/commit/ce439ce71336f0bf52016cdd285a335a76b7d467) Thanks [@wadackel](https://github.com/wadackel)! - Add a `teardown` hook phase that runs after every capture, and clean up after a failed capture

  When a capture failed after the `setup` hook phase, the built-in animation
  style and mask boxes stayed in the page, and so did any change a user hook made
  in `setup` and undid in `postCapture`. The next story in the same file was then
  captured with them, and its test still passed.

  Hooks now have a `teardown` method. It runs at the end of every capture,
  whether it succeeded, failed, or (in `@storycap-testrun/browser`) was stopped
  because the Vitest hook calling `screenshot()` timed out. Hooks run their
  `teardown` in reverse order, after the built-in hooks, and every one runs even
  when another throws.
  `postCapture` still runs only after the screenshot was saved.

  The built-in animation and mask hooks remove what they added in `teardown`, so
  a failed capture no longer leaves them in the page. On success, they still
  remove it in `postCapture` as before, so screenshots do not change.

  If the capture failed, its error is the one `screenshot()` throws, and an error
  from `teardown` is logged with `console.error`. Otherwise an error from
  `teardown` makes `screenshot()` throw it.

- [#462](https://github.com/reg-viz/storycap-testrun/pull/462) [`4db70e1`](https://github.com/reg-viz/storycap-testrun/commit/4db70e13dbb52db2d9a7bb9d659ddf3c91a1ac77) Thanks [@wadackel](https://github.com/wadackel)! - Wait for images, fonts and other requests still in flight before a capture (Chromium)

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

### Patch Changes

- [#451](https://github.com/reg-viz/storycap-testrun/pull/451) [`c465079`](https://github.com/reg-viz/storycap-testrun/commit/c4650797068a2b07007f3855362e883643233e9c) Thanks [@wadackel](https://github.com/wadackel)! - Add a `[displayName]` placeholder to `output.file` in `@storycap-testrun/browser`

  `[name]` is the story's export name (`DotDot` for `export const DotDot`), not
  the `name` the story sets, and the README now says so. `[name]` and the default
  file names are unchanged.

  The new `[displayName]` placeholder, and the `displayName` field in the context
  passed to an `output.file` function, hold the story's display name: the `name`
  it sets as a string literal, or the name Storybook derives from the export
  name. A story with `.test()` children has the story's name in every test. Path
  separators and other characters that are unsafe in a file name are replaced by
  `_`, so `name: 'Forms/Login'` writes `Forms_Login.png` and `name: '../x'`
  cannot leave `output.dir`.

  In both `@storycap-testrun/browser` and `@storycap-testrun/node`, a `$` in a
  placeholder value is now written as it is, instead of being read as a
  replacement pattern. This moves the file of a story whose placeholder value
  contains `$$`, `$&`, `` $` `` or `$'`, whose path was garbled before. With
  node's default `[title]/[name].png`, story `Plain` in `title: "Probe/It$'s"`
  was written to `Probe/It/Plain.pngs/Plain.png` and is now written to
  `Probe/It$'s/Plain.png`. With browser's default
  `[file]/[name].png`, the same applies to a story file path holding such a
  sequence, such as `stories/a$$b/Button.stories.js` (written under
  `stories/a$b/…` before).

  Placeholders are still substituted one key after another, so a placeholder
  written inside an earlier value is substituted as before (a story file under
  `src/app/[name]/` keeps its path). One new case follows from that: in
  `@storycap-testrun/browser`, a story file path holding the text
  `[displayName]`, such as `stories/[displayName]/Button.stories.js`, now has it
  replaced by the display name. No other path moves.

- [#450](https://github.com/reg-viz/storycap-testrun/pull/450) [`e567e1e`](https://github.com/reg-viz/storycap-testrun/commit/e567e1ef2de6f2291c81ceea6c27fb60b70da4ca) Thanks [@wadackel](https://github.com/wadackel)! - Capture elements shown by a CSS animation with `animation-fill-mode: forwards` or `both` in their end state

  The built-in animation hook removed every CSS animation with
  `animation: none`, so an element that a `forwards` or `both` animation makes
  visible (a toast, an entrance animation) kept its hidden base style and was
  captured invisible. The hook now ends animations at once with
  `animation-duration: 0s` and `animation-delay: 0s` instead.

  Screenshots change for stories with an animation whose fill mode is
  `forwards` or `both`:

  - A finite animation was captured in the element's base style, and is now
    captured in the state the animation ends in.
  - An infinite animation was captured in the element's base style, a frame the
    page never shows, and is now captured as at the end of an iteration (for
    `animation-direction: normal`, its last keyframe).

  Infinite animations without a fill mode, such as spinners, are still captured
  in their base style, and so are finite animations without a fill mode or with
  `backwards`. Transitions still jump to their end value.

  An animation running when the hook applies its style now fires
  `animationend` instead of `animationcancel`, whatever its fill mode. A
  component that changes on `animationend` (removes a class, unmounts a toast,
  moves to its next state) is now captured after that change.

- [#423](https://github.com/reg-viz/storycap-testrun/pull/423) [`7eade82`](https://github.com/reg-viz/storycap-testrun/commit/7eade820f79d0ae59463f83fc171873de0f238dd) Thanks [@wadackel](https://github.com/wadackel)! - Place the built-in mask after user `preCapture` hooks have run

  The `mask` parameter's overlays were positioned before user hooks ran their
  `preCapture`. When a user `preCapture` changed the layout (for example by
  inserting a banner above the masked element), the overlay stayed where the
  element used to be and the element was captured unmasked.

  The masking hook's `preCapture` now runs after all user `preCapture` hooks, so
  the overlays are placed from the final layout right before the capture. The
  overlays are still removed before user `postCapture` hooks run. Stories without
  user hooks capture exactly as before.

- [#458](https://github.com/reg-viz/storycap-testrun/pull/458) [`10baa15`](https://github.com/reg-viz/storycap-testrun/commit/10baa1537a84674274fece29d25357ee2d75137f) Thanks [@wadackel](https://github.com/wadackel)! - Name the story, and the setting to change, in capture errors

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

- [#433](https://github.com/reg-viz/storycap-testrun/pull/433) [`d3d048f`](https://github.com/reg-viz/storycap-testrun/commit/d3d048f132315fbaedc927de3a0b440a2f1d11e5) Thanks [@wadackel](https://github.com/wadackel)! - Cover masked elements on a scrolled page, in a modal dialog or popover, and inside scroll containers

  The same fix as `@storycap-testrun/browser` received. `mask` placed its box at
  the element's viewport position as if it were a position in the page, and
  always inside `<body>`. Three cases left the element uncovered, with no error:

  - After the page had scrolled (for example in a play function), the box landed
    that many pixels above the element.
  - An element in a dialog opened with `showModal()`, or in an open popover, is
    painted above any `z-index`, so it stayed visible over the box.
  - An element hidden by a scroll container got a box over blank space where its
    layout position was.

  The box is now positioned from where its containing block actually is, is
  placed inside the modal dialog or popover that holds the element, and covers
  only the part of the element that its clipping ancestors leave visible. A fully
  hidden element gets no box. A mask that already covered its element is drawn
  exactly as before.

- [#456](https://github.com/reg-viz/storycap-testrun/pull/456) [`41c1685`](https://github.com/reg-viz/storycap-testrun/commit/41c168592638930f3c14dfdb50d9ab2a387e22fa) Thanks [@wadackel](https://github.com/wadackel)! - Fail a story whose screenshot path falls outside `output.dir`, and warn when
  the default `output.dir` is not in the Vitest project root

  A `..` segment in `output.file` or in a placeholder value used to write the
  screenshot outside `output.dir` without an error: in
  `@storycap-testrun/node`, the title `Explore/../../Esc/Title` with the default
  `[title]/[name].png` wrote one level above `output.dir`. In
  `@storycap-testrun/browser`, a story file outside the project root gives
  `[file]` a leading `../` and did the same. Now such a story fails with an error
  that names the path, `output.dir` and the story. Both packages run this check
  through the new `resolveScreenshotFilepath` in `@storycap-testrun/internal`.
  Paths inside `output.dir` are written as before.

  In `@storycap-testrun/browser`, the default `output.dir` follows the directory
  Vitest is run from. When it differs from the project root, as with
  `vitest --root packages/web` run from the repository root, the run now prints
  a warning once per project, since projects run from one directory share one
  `__screenshots__` folder and can overwrite each other's images. The default
  does not change. Setting `output.dir` silences the warning.

- [#428](https://github.com/reg-viz/storycap-testrun/pull/428) [`ada7277`](https://github.com/reg-viz/storycap-testrun/commit/ada7277c2864f2924320bbc22183d5d9adfba6cf) Thanks [@wadackel](https://github.com/wadackel)! - Reject `flakiness` retry counts that can never succeed, with the minimum and how to turn the check off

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

- [#470](https://github.com/reg-viz/storycap-testrun/pull/470) [`52503e3`](https://github.com/reg-viz/storycap-testrun/commit/52503e3d35108e799113b8791ba7aef56f6426f1) Thanks [@wadackel](https://github.com/wadackel)! - Leave no image at the output path of a story whose capture fails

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

- [#430](https://github.com/reg-viz/storycap-testrun/pull/430) [`96b83da`](https://github.com/reg-viz/storycap-testrun/commit/96b83da8fc530f96184834c15a09ec50134b4a40) Thanks [@wadackel](https://github.com/wadackel)! - Require `selector` in a `mask` object, and name the story when its `mask` has none

  A `mask` without a selector, such as `''` or `{ color: '#00ff00' }`, failed the
  capture with `SyntaxError: ... The provided selector is empty.` from the masking
  hook, with no hint that the `mask` was the cause. A common case is a meta with a
  string `mask` and a story that sets only `color`: Storybook replaces the string
  with the object instead of merging them.

  The `ScreenshotParameters` type now requires `selector` in a `mask` object
  (`color` stays optional), and a `mask` that still has no selector after Storybook
  merged the parameters fails with a `TypeError` that names the story and its id,
  says the `mask` needs its own `selector`, and that `mask: null` turns an
  inherited mask off. Skipped stories are not affected. The README documents
  `color` as optional.

  Stories that split an object `mask` between meta and story, such as a meta with
  `{ selector: '.a' }` and a story with `{ color: '#00ff00' }`, still capture as
  before, since Storybook merges the two objects. Where those parameters are typed
  with `ScreenshotParameters`, the half without `selector` is now a type error:
  write `selector` in every `mask` object.

- [#440](https://github.com/reg-viz/storycap-testrun/pull/440) [`bcc55b0`](https://github.com/reg-viz/storycap-testrun/commit/bcc55b05194c67b749efe6ecfe45ab963af0cfb7) Thanks [@wadackel](https://github.com/wadackel)! - Write screenshots in the format their file extension names

  The image format was chosen from the `output.file` extension, but only
  lowercase JPEG extensions were recognized: `Story.JPG`, `Story.webp` and a name
  without an extension all received PNG data under that name.

  The extension is now compared case-insensitively, `.webp` writes lossless WebP
  (pixel-identical to the PNG it replaces), and `.png` and `.jpg` / `.jpeg`
  behave as before. Any other extension, or none, still writes PNG data and
  prints a warning naming the first such file: once per run with
  `@storycap-testrun/browser`, once per story file with `@storycap-testrun/node`.

  WebP needs Playwright 1.62 or later. With Playwright 1.61 or earlier, a `.webp`
  file name that used to receive PNG data now fails the screenshot with
  `type: expected one of (png|jpeg)`; upgrade Playwright or rename the files.

- [#454](https://github.com/reg-viz/storycap-testrun/pull/454) [`60220a1`](https://github.com/reg-viz/storycap-testrun/commit/60220a152af8e54addce7ed79486b14caff5c25a) Thanks [@wadackel](https://github.com/wadackel)! - Fail a story whose string `output.file` holds a placeholder the package does
  not support

  A placeholder the package does not know used to stay in the path as literal
  text, so a template moved from `@storycap-testrun/node` to
  `@storycap-testrun/browser` wrote every screenshot under a directory named
  `[title]`, and one moved the other way wrote under `[file]`, while the tests
  passed. Now any name in square brackets in a string `output.file` that is not a
  supported placeholder makes the story fail with an error that lists the
  placeholders the package supports:

  ```
  Unknown placeholder [title] in `output.file` "[title]/[name].png". Supported placeholders: [id], [file], [name], [displayName], [testName]. To write brackets literally, pass a function as `output.file`.
  ```

  Only the template is checked: a placeholder value holding brackets, such as a
  story file under `app/[slug]/` with the default `[file]/[name].png`, is written
  as before. A template that uses only supported placeholders writes the same
  paths as before. An `output.file` function is not checked, so it can still
  return a path with brackets.

- [#441](https://github.com/reg-viz/storycap-testrun/pull/441) [`90141d6`](https://github.com/reg-viz/storycap-testrun/commit/90141d6e8d99e0541608e7aec8b45a7901e83fee) Thanks [@wadackel](https://github.com/wadackel)! - Fail a story whose `screenshot` parameters have the wrong type or an invalid value, and warn when a `mask` or `remove` selector matches nothing

  `parameters.screenshot` was not checked at runtime, so a wrong value from a
  plain JS story file produced a wrong image while the test passed:
  `skip: 'false'` skipped the story, `fullPage: 'false'` captured the full page,
  `viewport: '400x300'` was ignored, and `mask: { selector: '.a', color: 'not-a-color' }`
  drew no mask. `scale: 'retina'` failed only inside Playwright, with a message
  that named neither the story nor the parameter.

  Each parameter is now checked before the capture starts, after Storybook merged
  the meta's parameters with the story's. A value of the wrong type or an invalid
  value fails the story with a `TypeError` such as:

  ```
  Invalid `screenshot.skip` parameter in story "SkipFalseString" (c2--skip-false-string): expected `true` or `false`, got "false".
  ```

  - `parameters.screenshot` itself: an object (`screenshot: false` used to capture
    with every default)
  - `skip`, `fullPage`, `omitBackground`: `true` or `false`
  - `delay`: a number of milliseconds, `0` or more
  - `scale`: `'css'` or `'device'`
  - `mask`, `remove`: a non-empty selector that parses as a CSS selector; in
    `@storycap-testrun/browser` a `mask` color must also be a value the CSS
    `background` property accepts (colors and gradients both work)
  - `viewport`: an object whose `width` and `height` are integers from 1 to 10000000. `@storycap-testrun/node` checks it too, although it does not apply
    the parameter yet.

  `null` still turns any parameter off, and a skipped story is checked only for
  `skip`.

  In `@storycap-testrun/browser`, a `mask` or `remove` selector that matches no
  element produces a warning that names the story and the selector. The story
  still passes, since some stories render an element only under some conditions.
  See the strict mode changeset for how warnings are reported.

  A `mask` object with `color: undefined` or `color: null` now uses the default
  color, where the spread of the object used to carry that value over it.

- Updated dependencies [[`9eaa8f1`](https://github.com/reg-viz/storycap-testrun/commit/9eaa8f155210339b5426e94749748f9cf0220538), [`c465079`](https://github.com/reg-viz/storycap-testrun/commit/c4650797068a2b07007f3855362e883643233e9c), [`21d38aa`](https://github.com/reg-viz/storycap-testrun/commit/21d38aa7f3ea948ddfb1985f89bfb45e6f88b09c), [`7eade82`](https://github.com/reg-viz/storycap-testrun/commit/7eade820f79d0ae59463f83fc171873de0f238dd), [`10baa15`](https://github.com/reg-viz/storycap-testrun/commit/10baa1537a84674274fece29d25357ee2d75137f), [`41c1685`](https://github.com/reg-viz/storycap-testrun/commit/41c168592638930f3c14dfdb50d9ab2a387e22fa), [`673e11b`](https://github.com/reg-viz/storycap-testrun/commit/673e11b6773b070bc3f74491df140a30ff36f362), [`ada7277`](https://github.com/reg-viz/storycap-testrun/commit/ada7277c2864f2924320bbc22183d5d9adfba6cf), [`52503e3`](https://github.com/reg-viz/storycap-testrun/commit/52503e3d35108e799113b8791ba7aef56f6426f1), [`7bdc331`](https://github.com/reg-viz/storycap-testrun/commit/7bdc331f0a5a646b0c8381106fd9c6bba9e4131d), [`96b83da`](https://github.com/reg-viz/storycap-testrun/commit/96b83da8fc530f96184834c15a09ec50134b4a40), [`bcc55b0`](https://github.com/reg-viz/storycap-testrun/commit/bcc55b05194c67b749efe6ecfe45ab963af0cfb7), [`fa391c4`](https://github.com/reg-viz/storycap-testrun/commit/fa391c4035caa43d52750d8d8d10c895e5ccbad2), [`88da08f`](https://github.com/reg-viz/storycap-testrun/commit/88da08f33ea74c48df4d96d204ed631806cff57e), [`0eaf666`](https://github.com/reg-viz/storycap-testrun/commit/0eaf666aaecaab1ae0176bdef02cde563b33313b), [`459db49`](https://github.com/reg-viz/storycap-testrun/commit/459db49f1001335c8d0baa7b2fb8ddcd700f463f), [`c080aad`](https://github.com/reg-viz/storycap-testrun/commit/c080aad621ea8d0227134a90302f54708b437534), [`ce439ce`](https://github.com/reg-viz/storycap-testrun/commit/ce439ce71336f0bf52016cdd285a335a76b7d467), [`60220a1`](https://github.com/reg-viz/storycap-testrun/commit/60220a152af8e54addce7ed79486b14caff5c25a), [`90141d6`](https://github.com/reg-viz/storycap-testrun/commit/90141d6e8d99e0541608e7aec8b45a7901e83fee), [`4db70e1`](https://github.com/reg-viz/storycap-testrun/commit/4db70e13dbb52db2d9a7bb9d659ddf3c91a1ac77), [`b54116d`](https://github.com/reg-viz/storycap-testrun/commit/b54116d64c80c72de5e3a3aba264ba5f298dd415)]:
  - @storycap-testrun/internal@3.2.0

## 3.1.3

### Patch Changes

- Updated dependencies []:
  - @storycap-testrun/internal@3.1.3

## 3.1.2

### Patch Changes

- Updated dependencies []:
  - @storycap-testrun/internal@3.1.2

## 3.1.1

### Patch Changes

- Updated dependencies []:
  - @storycap-testrun/internal@3.1.1

## 3.1.0

### Patch Changes

- Updated dependencies [[`9c86255`](https://github.com/reg-viz/storycap-testrun/commit/9c86255fefe60422f8e1ee0e71a82b5a993f3e06)]:
  - @storycap-testrun/internal@3.1.0

## 3.0.1

### Patch Changes

- Updated dependencies []:
  - @storycap-testrun/internal@3.0.1

## 3.0.0

### Major Changes

- [#288](https://github.com/reg-viz/storycap-testrun/pull/288) [`d2769c0`](https://github.com/reg-viz/storycap-testrun/commit/d2769c05e6aecc779959f0a51a4b45dbc84cfe06) Thanks [@wadackel](https://github.com/wadackel)! - Drop support for Node.js 20

  Node.js 20 reached end-of-life on 2026-04-30. All three packages now declare
  `engines.node: ">=22"` and CI runs against Node.js 22 and 24 only.

### Patch Changes

- Updated dependencies [[`d2769c0`](https://github.com/reg-viz/storycap-testrun/commit/d2769c05e6aecc779959f0a51a4b45dbc84cfe06), [`2b6b929`](https://github.com/reg-viz/storycap-testrun/commit/2b6b929d70bcf0d53ca1e8b27759136e42069f4d)]:
  - @storycap-testrun/internal@3.0.0

## 2.1.1

### Patch Changes

- Updated dependencies []:
  - @storycap-testrun/internal@2.1.1

## 2.1.0

### Minor Changes

- [#248](https://github.com/reg-viz/storycap-testrun/pull/248) [`96b0fb9`](https://github.com/reg-viz/storycap-testrun/commit/96b0fb9936a0c0bdf7aea139addd381bfcd6b0cb) Thanks [@wadackel](https://github.com/wadackel)! - Add per-story image options and fix viewport/fullPage behavior in vitest browser mode.

  **Per-story image options**: `fullPage`, `omitBackground`, and `scale` can now be set per-story via `parameters.screenshot`, overriding the global defaults.

  ```js
  export default {
    parameters: {
      screenshot: {
        fullPage: false,
      },
    },
  };
  ```

  **Viewport fix**: Added `viewport` option to the storycap plugin. This controls the screenshot capture dimensions, bypassing vitest's internal iframe scaling that previously caused screenshots to be captured at incorrect sizes.

  ```js
  storycap({
    viewport: { width: 1280, height: 720 },
  });
  ```

  **Full-page capture**: `fullPage: true` (default) now correctly captures content that extends beyond the viewport by scrolling through the iframe and stitching the results. `fullPage: false` captures only the viewport area.

### Patch Changes

- Updated dependencies [[`96b0fb9`](https://github.com/reg-viz/storycap-testrun/commit/96b0fb9936a0c0bdf7aea139addd381bfcd6b0cb)]:
  - @storycap-testrun/internal@2.1.0

## 2.0.0

### Major Changes

- [#155](https://github.com/reg-viz/storycap-testrun/pull/155) [`59f4147`](https://github.com/reg-viz/storycap-testrun/commit/59f414728cf656df66063160c25489b44b3768d2) Thanks [@wadackel](https://github.com/wadackel)! - # 🚀 storycap-testrun v2.0.0 - Major Release

  ## ✨ New Features

  ### @storycap-testrun/browser
  - **Added support for `@storybook/addon-vitest`**
    - New Vitest plugin available via `/vitest-plugin` export
    - Enables visual testing in browser-based Vitest environments
    - Maintains compatibility with existing test runners

  ## 📦 Package Restructuring

  ### @storycap-testrun/node
  - **Official successor to the deprecated `storycap-testrun` package**
    - Dedicated support for `@storybook/test-runner`
    - Optimized for Node.js environments

  ### @storycap-testrun/internal
  - **Core utilities shared across packages**
    - Improved internal APIs for better maintainability
    - Optimized common functionality for browser and Node.js environments

  ## 💥 Breaking Changes
  - **Deprecated**: `storycap-testrun` package (migrate to `@storycap-testrun/node`)
  - **Dropped support for Storybook v7** (requires v8+)
  - **Changed `postCapture` hook signature** (simplified from `ScreenshotImage` to `filepath`)
  - **Removed `output.dry` option**

  ## 📚 Migration

  See [MIGRATION.md](https://github.com/reg-viz/storycap-testrun/blob/main/MIGRATION.md) for detailed migration instructions from v1 to v2.

### Patch Changes

- Updated dependencies [[`59f4147`](https://github.com/reg-viz/storycap-testrun/commit/59f414728cf656df66063160c25489b44b3768d2)]:
  - @storycap-testrun/internal@2.0.0

## 2.0.0-canary.0

### Major Changes

- [#155](https://github.com/reg-viz/storycap-testrun/pull/155) [`59f4147`](https://github.com/reg-viz/storycap-testrun/commit/59f414728cf656df66063160c25489b44b3768d2) Thanks [@wadackel](https://github.com/wadackel)! - # 🚀 storycap-testrun v2.0.0 - Major Release

  ## ✨ New Features

  ### @storycap-testrun/browser
  - **Added support for `@storybook/addon-vitest`**
    - New Vitest plugin available via `/vitest-plugin` export
    - Enables visual testing in browser-based Vitest environments
    - Maintains compatibility with existing test runners

  ## 📦 Package Restructuring

  ### @storycap-testrun/node
  - **Official successor to the deprecated `storycap-testrun` package**
    - Dedicated support for `@storybook/test-runner`
    - Optimized for Node.js environments

  ### @storycap-testrun/internal
  - **Core utilities shared across packages**
    - Improved internal APIs for better maintainability
    - Optimized common functionality for browser and Node.js environments

  ## 💥 Breaking Changes
  - **Deprecated**: `storycap-testrun` package (migrate to `@storycap-testrun/node`)
  - **Dropped support for Storybook v7** (requires v8+)
  - **Changed `postCapture` hook signature** (simplified from `ScreenshotImage` to `filepath`)
  - **Removed `output.dry` option**

  ## 📚 Migration

  See [MIGRATION.md](https://github.com/reg-viz/storycap-testrun/blob/main/MIGRATION.md) for detailed migration instructions from v1 to v2.

### Patch Changes

- Updated dependencies [[`59f4147`](https://github.com/reg-viz/storycap-testrun/commit/59f414728cf656df66063160c25489b44b3768d2)]:
  - @storycap-testrun/internal@2.0.0-canary.0
