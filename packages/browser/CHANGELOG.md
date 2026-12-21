# @storycap-testrun/browser

## 3.2.1

### Patch Changes

- [#533](https://github.com/reg-viz/storycap-testrun/pull/533) [`dc82d11`](https://github.com/reg-viz/storycap-testrun/commit/dc82d11cfa4086985dabf14ee27229672d5362f2) Thanks [@wadackel](https://github.com/wadackel)! - Place the last chunk of a stitched full-page capture on a device pixel when the device pixel ratio is not a whole number (issue [#504](https://github.com/reg-viz/storycap-testrun/issues/504)). At `deviceScaleFactor: 1.5` a page 1333 px tall is captured in two chunks, and the second sits 107 px, 160.5 device px, below the top of the window; the screenshot rounded that clip up, so everything after the last seam came out one device pixel higher than in Playwright's own full-page screenshot, and the last row of the image was blank. The clip now starts and ends where the browser paints the scrolled page. Images of full-page captures at a device pixel ratio such as 1.5 or 1.25 whose height or width is odd change; at a ratio of 1, 2 or 3 they do not.

- [#525](https://github.com/reg-viz/storycap-testrun/pull/525) [`2868f58`](https://github.com/reg-viz/storycap-testrun/commit/2868f58b1b520ebca9461abf44de887b0aaa2dec) Thanks [@wadackel](https://github.com/wadackel)! - Correct the README's limitations: CI now runs one example in Firefox and WebKit too (issue [#294](https://github.com/reg-viz/storycap-testrun/issues/294)), checking that every test passes and that each image has the same dimensions as Chromium's. Pixels are not compared between browsers.

- [#298](https://github.com/reg-viz/storycap-testrun/pull/298) [`aee074d`](https://github.com/reg-viz/storycap-testrun/commit/aee074df9fe545aee70a46c5d09f92120180dfe5) Thanks [@Dexmaster](https://github.com/Dexmaster)! - Draw sticky and fixed elements once in a stitched full-page capture, where the screen shows them when the capture starts, instead of repeating them in every chunk (issue [#297](https://github.com/reg-viz/storycap-testrun/issues/297)). This is where Playwright's own full-page screenshot, which `@storycap-testrun/node` takes, paints them: a `bottom: 0` footer or a full-screen overlay stays on that screen, and a sticky header stays where it is. Images of stories larger than the viewport that have such elements change.

- [#526](https://github.com/reg-viz/storycap-testrun/pull/526) [`db43650`](https://github.com/reg-viz/storycap-testrun/commit/db43650377b89fe9015c5dc381d65d98f9535f67) Thanks [@wadackel](https://github.com/wadackel)! - Draw sticky and fixed elements in a stitched full-page capture where they are at the scroll position the story left, and scroll the page back there after the capture (issues [#498](https://github.com/reg-viz/storycap-testrun/issues/498) and [#507](https://github.com/reg-viz/storycap-testrun/issues/507)). When a play function, `scrollIntoView` or autofocus had scrolled the page, they were drawn where they are at the top of the page and the page was left scrolled to the top, unlike Playwright's own full-page screenshot, which `@storycap-testrun/node` takes. A `mask` on a sticky or fixed element also missed it: the mask box was drawn at the scrolled position and the element, unmasked, at the top. Images of stories that scroll before a full-page capture and have such elements change; stories that leave the page at the top are not affected.

- [#536](https://github.com/reg-viz/storycap-testrun/pull/536) [`efb6390`](https://github.com/reg-viz/storycap-testrun/commit/efb6390a671c0729505bc4d8cd04806b912c2f3c) Thanks [@wadackel](https://github.com/wadackel)! - Capture a full page that gets smaller while the capture scrolls through it (issue [#496](https://github.com/reg-viz/storycap-testrun/issues/496)). When the page reacted to being scrolled in a way that made it shorter or narrower, such as an `IntersectionObserver` that sets `display: none` on a sticky header once the page is scrolled, the screenshot failed with "The page did not scroll to x,y for a chunk of the full-page screenshot". The page is now measured and captured again as it is then, so the image shows it in that state with its chunks lined up, without the removed header, and no warning reports it. A page that gets smaller during each of three captures, such as a header that comes back when the page is scrolled to the top, fails with an error that says the page got smaller while it was captured. The README now says that content only a `scroll` listener draws, such as the rows of a list virtualized on the window, stays undrawn below the first screen, as in Playwright's own full-page screenshot. Images of other pages do not change.

- [#528](https://github.com/reg-viz/storycap-testrun/pull/528) [`17b58e1`](https://github.com/reg-viz/storycap-testrun/commit/17b58e110d37fc4f7b8f39347a531d374f51ed2a) Thanks [@wadackel](https://github.com/wadackel)! - Capture full pages that the window cannot scroll all the way through (issues [#494](https://github.com/reg-viz/storycap-testrun/issues/494), [#503](https://github.com/reg-viz/storycap-testrun/issues/503) and [#497](https://github.com/reg-viz/storycap-testrun/issues/497)). A stitched full-page capture failed with `Clipped area is either empty or outside the resulting image` when the page's size counted content the window cannot scroll to (`zoom` below 1 or a `transform` on `<html>`, a negative top margin, a `<body>` that scrolls itself) or when the page scrolled from its right edge (`dir="rtl"`). It drew a wrong image when the document snapped its scrolling or scrolled itself back on scroll, and cut off the end of a page whose `bottom: 0` sticky bar has content overflowing it at the end. The image now has the size and the content of Playwright's own full-page screenshot, which `@storycap-testrun/node` takes: what the window cannot scroll to is drawn in the page's background color. While the capture scrolls, `scroll` and `scrollend` events are stopped at the window before the page's listeners get them, and the document's scroll snapping is off. A page that changes in a `scroll` listener (a header that shrinks once scrolled, a back-to-top button that appears) is now captured in its state before the capture scrolled it, as in Playwright's screenshot, so its image changes. Fixed elements under `zoom` below 1 are no longer drawn again in later chunks. Images of other pages do not change.

- [#532](https://github.com/reg-viz/storycap-testrun/pull/532) [`2f5f874`](https://github.com/reg-viz/storycap-testrun/commit/2f5f87497958390a9a064b683d2dd0d28ac35d4f) Thanks [@wadackel](https://github.com/wadackel)! - Keep the hover a play function set up on the element it hovered in a stitched full-page capture (issue [#501](https://github.com/reg-viz/storycap-testrun/issues/501)). The mouse stayed at one position in the window while the capture scrolled, so each chunk hovered whatever the window showed there: with `userEvent.hover` on one row of a long list, every chunk had a different row highlighted, and `mouseenter` handlers and tooltips fired along the way. The capture now keeps the mouse over the point of the page it was over, as Playwright's own full-page screenshot, which `@storycap-testrun/node` takes, does. A chunk that does not show that point holds the mouse over the nearest element it was over that the chunk shows at a point of its own, and off the page when there is none, so a hovered element taller than the window stays hovered. The mouse is put back where it was when the capture ends. The package follows the mouse from when it is imported, so import it from the setup file. Images of stories that hover an element and are larger than the viewport change.

- [#535](https://github.com/reg-viz/storycap-testrun/pull/535) [`4cff34f`](https://github.com/reg-viz/storycap-testrun/commit/4cff34fff924baafd2e7734e4572ad92367cbeb4) Thanks [@wadackel](https://github.com/wadackel)! - Draw a sticky element that is a scroll-state container (`container-type: scroll-state`) in the style it has when it is stuck on the first screen in a full-page capture (issue [#495](https://github.com/reg-viz/storycap-testrun/issues/495)). Such an element was turned into `position: relative`, which no `@container scroll-state(stuck: …)` query matches, so a `bottom: 0` bar that adds a shadow once stuck was drawn without it. It now stays sticky and its insets move with each chunk, so it is stuck in every chunk exactly when it is stuck on that screen, as in Playwright's own full-page screenshot, which `@storycap-testrun/node` takes. A scroll-state container under an ancestor with `transform`, `filter` or similar, or with its own `transform`, is still drawn without its stuck style. Images of pages without a scroll-state container do not change.

- [#531](https://github.com/reg-viz/storycap-testrun/pull/531) [`1657e42`](https://github.com/reg-viz/storycap-testrun/commit/1657e42b816c989cb550862af5a0aeea844037a9) Thanks [@wadackel](https://github.com/wadackel)! - Leave the inline style of sticky and fixed elements as the story's own code last rendered it after a full-page capture (issue [#500](https://github.com/reg-viz/storycap-testrun/issues/500)). The capture put the whole `style` attribute back from before it started, so a style the story wrote during the capture (from an `IntersectionObserver`, a timer or an animation frame; `scroll` listeners are stopped during the capture) was lost: a button the story had made opaque was translucent again and an element it had hidden was visible again, and the retake loop's next take drew that page. The capture now puts back only the properties it wrote (`position`, `top`, `right`, `bottom`, `left`), and leaves one the story has written since without `!important`.

- [#523](https://github.com/reg-viz/storycap-testrun/pull/523) [`985b2d9`](https://github.com/reg-viz/storycap-testrun/commit/985b2d980cff7d197aa6c0e136079003f7e879f8) Thanks [@wadackel](https://github.com/wadackel)! - Draw fixed and sticky elements inside an open shadow root once in a stitched full-page capture, and fixed `::before`, `::after` and `::backdrop` pseudo-elements too (issues [#492](https://github.com/reg-viz/storycap-testrun/issues/492) and [#493](https://github.com/reg-viz/storycap-testrun/issues/493)). They were repeated in every chunk, where Playwright's own full-page screenshot paints them once, on the screen shown when the capture starts, so the backdrop of a modal `<dialog>` tinted the whole image instead of that screen. Images of stories larger than the viewport that have such elements change. Elements inside a closed shadow root cannot be reached and are still repeated.

- [#530](https://github.com/reg-viz/storycap-testrun/pull/530) [`a865286`](https://github.com/reg-viz/storycap-testrun/commit/a865286b3f50c9080b8a4e4a7a0de02562f11c9f) Thanks [@wadackel](https://github.com/wadackel)! - Draw sticky elements where the first screen shows them in a full-page capture when an ancestor has CSS `zoom` or `transform: scale()`, or the element itself has `zoom` (issue [#499](https://github.com/reg-viz/storycap-testrun/issues/499)). The distance from an element's place in the flow to where it is stuck is measured in the viewport's pixels, but `top` and `left` are in the element's own, so under `zoom` or `scale()` the offset was scaled twice: a `top` sticky header was drawn too low or too high and a `bottom: 0` bar could disappear from the image. The scale between the two is now read from the element, so the image matches Playwright's own full-page screenshot, which `@storycap-testrun/node` takes. Images of pages without `zoom` or `scale()` do not change.

- [#518](https://github.com/reg-viz/storycap-testrun/pull/518) [`e4b40dc`](https://github.com/reg-viz/storycap-testrun/commit/e4b40dc295ff453f6e724625c4a66f575b494ffe) Thanks [@wadackel](https://github.com/wadackel)! - Stop a full-page capture that Vitest's `hookTimeout` cut off (issue [#505](https://github.com/reg-viz/storycap-testrun/issues/505)). It used to go on scrolling the iframe after the next story had rendered, so that story was captured scrolled, and its fixed elements kept the insets set for the current chunk. The capture now stops after the chunk in flight and restores the page, and the story's `teardown` hooks wait (up to a second) for that, so they see the page as the story left it. A capture that is cut off can no longer move or restore the elements of a later story either.

- [#510](https://github.com/reg-viz/storycap-testrun/pull/510) [`03d4885`](https://github.com/reg-viz/storycap-testrun/commit/03d488566230fb4a3ed75c87314e76da3e03b3e6) Thanks [@wadackel](https://github.com/wadackel)! - Wait for `<img>` elements and web fonts that are still loading in Firefox and WebKit too (issue [#509](https://github.com/reg-viz/storycap-testrun/issues/509)). The check reads the page, so only the wait for in-flight requests and metrics monitoring stay Chromium-only. In Firefox and WebKit, a slow image or font is no longer captured missing or in the fallback font, and an `unloadedResource` warning now lists the images and fonts still loading there as well. Chromium output does not change.

- [#512](https://github.com/reg-viz/storycap-testrun/pull/512) [`97eaf48`](https://github.com/reg-viz/storycap-testrun/commit/97eaf48c3851c59eb86c019480a33c61810a2860) Thanks [@wadackel](https://github.com/wadackel)! - Wait until scroll events stop before the capture (issue [#293](https://github.com/reg-viz/storycap-testrun/issues/293)). A story whose play function starts a smooth scroll (`window.scrollTo({ behavior: 'smooth' })`, or `scrollTo` under `scroll-behavior: smooth`) was captured partway through it with `flakiness.retake.enabled: false`, and with a retake it passed only after one and warned about a flaky capture. The wait listens for `scroll` events of the page and of the scroll containers in it (not those inside a shadow root or an iframe), usually ends together with the other waits, and gives up after 3 s, which counts against `flakiness.timeout`.

- [#537](https://github.com/reg-viz/storycap-testrun/pull/537) [`c7af025`](https://github.com/reg-viz/storycap-testrun/commit/c7af025264d8039832c38b4f2edb5fd9f0e19a3c) Thanks [@wadackel](https://github.com/wadackel)! - Report the images and web fonts still loading where a full-page chunk was taken, in the `unloadedResource` warning (issue [#506](https://github.com/reg-viz/storycap-testrun/issues/506)). A stitched full-page capture scrolls through the page, which starts the loads of `loading="lazy"` images below the first screen and of images an `IntersectionObserver` adds on scroll, and each chunk was taken without waiting for them. The images were missing from the screenshot, a different set on each run, and the one check that looks at images ran before the scrolling, so it reported nothing when both takes were equally incomplete. Each chunk now lists what is still loading in the part of the page it shows, and the warning names those from the last take. The images are still not waited for, as in Playwright's own full-page screenshot, so no image changes; the README now says that lazy content below the first screen is not waited for, and how to load it before the capture. The new optional `ScreenshotAdapter.readLoadingDuringTake` carries the list to the check; a custom adapter without it behaves as before.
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

- [#459](https://github.com/reg-viz/storycap-testrun/pull/459) [`0e683c2`](https://github.com/reg-viz/storycap-testrun/commit/0e683c24a7fe191cd125faaa1d3b7dbfdf2124c9) Thanks [@wadackel](https://github.com/wadackel)! - Capture each CSF Next `.test()` child of a story to its own file

  Every test of a story with `.test()` children was written to the story's file,
  so the last child overwrote the image and the story's own image showed that
  child's final state. Now each child test is written to its own file: `[name]`
  in `output.file`, and `name` in the context passed to an `output.file`
  function, become the export name and the test name joined by `/`. With the
  default `[file]/[name].png`, `Primary.test('reaches state A', …)` in
  `Button.stories.tsx` is written to
  `Button.stories.tsx/Primary/reaches state A.png`, and
  `Button.stories.tsx/Primary.png` shows the story without any child's steps.
  Stories without children keep their paths.

  The new `[testName]` placeholder, and the `testName` field of the context, hold
  the child's test name, with path separators and other characters that are
  unsafe in a file name replaced by `_` as in `[displayName]`. It is empty for a
  story without children and for the story's own test.

  Placeholders are still substituted one key after another, and `[testName]`
  comes last, so the text `[testName]` inside another value is now replaced by
  the test name: a story file under `stories/[testName]/` loses that folder
  name, and a story or test name holding `[testName]` has it replaced. A test
  name holding `[displayName]` has it replaced by the display name. No other
  path moves.

  `screenshot()` also accepts a test context that is a plain object. It used to
  fail with "The test context is not an object" unless the context was a
  function, as Vitest's own context is.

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

- [#468](https://github.com/reg-viz/storycap-testrun/pull/468) [`b737f27`](https://github.com/reg-viz/storycap-testrun/commit/b737f27b8695d0f0694e2cd4b48b2657b8bf6ed6) Thanks [@wadackel](https://github.com/wadackel)! - Add an experimental `layout` option that applies the story's `layout` parameter

  `@storybook/addon-vitest` renders a story without the body classes that
  Storybook's preview sets from the `layout` parameter, so a `centered` story
  was captured in the top-left corner and every story missed the `1rem` padding
  of Storybook's default `padded` layout. With `layout: true`, `screenshot()`
  adds those classes to `body` while it captures the story, together with the
  centering rule Storybook gives `#storybook-root`, and removes both when the
  capture ends, whether or not it succeeded. Off by default, so existing images
  do not change.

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

- [#472](https://github.com/reg-viz/storycap-testrun/pull/472) [`7bdc331`](https://github.com/reg-viz/storycap-testrun/commit/7bdc331f0a5a646b0c8381106fd9c6bba9e4131d) Thanks [@wadackel](https://github.com/wadackel)! - Capture one story many times in a local run to find a flake and confirm its fix

  Set `STORYCAP_REPEAT` to a number of captures (2 to 100, or `true` for 10) and
  pick the story with Vitest's filters, such as
  `STORYCAP_REPEAT=10 npx vitest run src/Clock.stories.tsx -t "Default"`.
  `screenshot()` then renders the story again with `context.story.run()` before
  each capture after the first and captures it the usual way. Two or more
  distinct images fail the test with `RepeatCaptureError`, which names how many
  there were, the regions where they differ, the elements there, and the text
  that changed between captures. Identical captures pass, and the result is
  printed. The captures, `report.md` and `report.json` go to
  `<diagnostics.dir>/repeat/<project>/<story id>/`; the screenshot output
  directory is not touched.

  `STORYCAP_CPU_SLOWDOWN=4` slows the CPU by that factor through CDP while a
  story is captured repeatedly (Chromium only), so a flake that depends on timing
  shows up on a fast machine. The result states the slowdown used.

  All the captures run within Vitest's `hookTimeout`; the repeat stops and fails
  before a capture that would not fit. Captures after the first run with images
  and fonts already cached, so flakes from a slow first load do not reproduce.
  Without `STORYCAP_REPEAT`, captures are unchanged; `screenshot()` makes one
  more browser command call per story to read the variables.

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

- [#466](https://github.com/reg-viz/storycap-testrun/pull/466) [`c5eeedc`](https://github.com/reg-viz/storycap-testrun/commit/c5eeedc0c74faf44c5af0785fc924f4bdd71822e) Thanks [@wadackel](https://github.com/wadackel)! - Add a `storybookViewport` plugin option to capture a story at the viewport Storybook sets for it

  `@storybook/addon-vitest` renders a story with
  `globals: { viewport: { value: 'mobile1' } }` in a 320x568 frame, and storycap
  then resized the frame to the plugin's `viewport` before the capture. The
  image showed a 1280x720 layout with values the story had read at 320 px, such
  as `window.innerWidth`.

  With `storybookViewport: true`, a story that sets a Storybook viewport is
  captured at the size of the frame addon-vitest rendered it in:

  ```js
  storycap({
    viewport: { width: 1280, height: 720 },
    storybookViewport: true,
  });
  ```

  A story has one when addon-vitest applies it: the `viewport` global, or else
  `parameters.viewport.defaultViewport` on Storybook 9 and 10, unless
  `parameters.viewport.disable` is set. The story's
  `parameters.screenshot.viewport` still wins, and a dimension it leaves out
  comes from the Storybook viewport. Stories without a Storybook viewport, and
  stories whose viewport addon-vitest does not apply (it keeps its 1200x900
  default frame), are captured at the plugin's `viewport` as before.

  The option is off by default, so no image changes until you turn it on. When
  `.storybook/preview` sets `parameters.viewport.defaultViewport`, turning it on
  changes the images of every story.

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

- [#465](https://github.com/reg-viz/storycap-testrun/pull/465) [`ac8b96b`](https://github.com/reg-viz/storycap-testrun/commit/ac8b96b19c2e11926e97e756807102a2c9a870ba) Thanks [@wadackel](https://github.com/wadackel)! - Name the fix when the storycap plugin is missing or `screenshot()` is not awaited

  Without `storycap()` in the Vitest project's plugins, every story failed with
  `TypeError: i.__storycap_resetPointer is not a function`, which names a
  minified internal command rather than the plugin. `screenshot()` now fails
  with an error that names the story, the missing commands, and says to add
  `storycap()` from `@storycap-testrun/browser/vitest-plugin` to the project's
  `plugins`.

  When the hook calling `screenshot()` neither awaited nor returned it, every
  test passed and no image was written, so a visual regression step saw nothing
  to compare. `screenshot()` now fails a test that finishes while its capture is
  still running, with an error that names the story and shows the awaited call.
  A hook that times out keeps Vitest's own timeout error. Setups that await or
  return `screenshot()` are unchanged.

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

- [#425](https://github.com/reg-viz/storycap-testrun/pull/425) [`aef953e`](https://github.com/reg-viz/storycap-testrun/commit/aef953ec6dbb4c23e6ac9604bc8e450c39554f34) Thanks [@wadackel](https://github.com/wadackel)! - Keep an invalid per-story `viewport` override from failing every later story in the file

  A story whose `parameters.screenshot.viewport` could not be applied, such as
  `{ width: -100 }` or `{ width: 400.5 }`, made every later story in the same test
  file fail too, with the same `page.setViewportSize` protocol error. Playwright
  records the requested size before the browser rejects it, so the next capture
  read the rejected size back as the page's viewport and tried to restore to it.

  The override is now checked before the resize: each dimension must be an integer
  from 1 to 10000000, and the error names the story and the parameter. If a resize
  still fails while the page has an emulated viewport, that viewport is set again,
  so the failure stays with the story that caused it.

- [#478](https://github.com/reg-viz/storycap-testrun/pull/478) [`131bd48`](https://github.com/reg-viz/storycap-testrun/commit/131bd480b385d2ba35750c9cd048c2a26e1967fb) Thanks [@wadackel](https://github.com/wadackel)! - Write screenshots only next to the paths the Vitest plugin resolved

  Any code running on the story page, including the npm packages a story
  imports, can call the plugin's browser commands. The take command wrote an
  image to whatever path it was given and created the directories on the way,
  so such code could write a file anywhere the Vitest process could write. The
  move command also moved a taken image onto any file name in its directory.

  The take command now writes only a temporary file (`.storycap-<random>.tmp`)
  in the directory of a path that `resolveScreenshotFilepath` or the repeat
  capture returned, and the move command moves it only onto that path. Any
  other path fails the call with `Cannot take a screenshot to "<path>"` or
  `Cannot move "<from>" to "<to>"`, and nothing is written. The remove command
  now also accepts a repeat capture path, as it already did an output path.
  Captures through `screenshot()` are unchanged.

- [#423](https://github.com/reg-viz/storycap-testrun/pull/423) [`7eade82`](https://github.com/reg-viz/storycap-testrun/commit/7eade820f79d0ae59463f83fc171873de0f238dd) Thanks [@wadackel](https://github.com/wadackel)! - Place the built-in mask after user `preCapture` hooks have run

  The `mask` parameter's overlays were positioned before user hooks ran their
  `preCapture`. When a user `preCapture` changed the layout (for example by
  inserting a banner above the masked element), the overlay stayed where the
  element used to be and the element was captured unmasked.

  The masking hook's `preCapture` now runs after all user `preCapture` hooks, so
  the overlays are placed from the final layout right before the capture. The
  overlays are still removed before user `postCapture` hooks run. Stories without
  user hooks capture exactly as before.

- [#429](https://github.com/reg-viz/storycap-testrun/pull/429) [`18a3831`](https://github.com/reg-viz/storycap-testrun/commit/18a3831c491baa18b46b5e4976fa0bfeece42fda) Thanks [@wadackel](https://github.com/wadackel)! - Cover masked elements on a scrolled page, in a modal dialog or popover, and inside scroll containers

  `mask` placed its box at the element's viewport position as if it were a
  position in the page, and always inside `<body>`. Three cases left the element
  uncovered, with no error:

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

- [#463](https://github.com/reg-viz/storycap-testrun/pull/463) [`2836aea`](https://github.com/reg-viz/storycap-testrun/commit/2836aea4c7feaae3bae69fef4f7e0982a5836ec4) Thanks [@wadackel](https://github.com/wadackel)! - Fail a story whose test runs concurrently instead of capturing the wrong image

  With Vitest's `sequence.concurrent` (the config option or
  `--sequence.concurrent`), the stories of one file render into one shared page at
  the same time, so every story was captured with the image of whichever story
  rendered last, and all tests passed. `screenshot()` now fails a test that runs
  concurrently, or that sits in a concurrent suite, with an error that names the
  story and says to turn `sequence.concurrent` off. No image is written for it.
  Sequential runs are unchanged.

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

- [#432](https://github.com/reg-viz/storycap-testrun/pull/432) [`9cb2ca5`](https://github.com/reg-viz/storycap-testrun/commit/9cb2ca5640d006b13ef59f07122f6751868173fd) Thanks [@wadackel](https://github.com/wadackel)! - Keep a hover from one story out of the next story's screenshot

  Vitest keeps the real mouse where the last story left it, so a story that ran
  `userEvent.hover()` in its play function made the next story in the same file
  render under the pointer and be captured with its hover styles. The same story
  gave a different image depending on which story ran before it.

  `screenshot()` now moves the mouse off the page after each capture, and also when
  the story is skipped or the capture fails. A hover that a story sets up for
  itself still shows in that story's own screenshot.

  A story that came right after a hovering story in the same file, and whose
  element sat under the pointer, is now captured without the hover style, so its
  existing baseline image changes once. Other images are unchanged.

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

- [#431](https://github.com/reg-viz/storycap-testrun/pull/431) [`0eaf666`](https://github.com/reg-viz/storycap-testrun/commit/0eaf666aaecaab1ae0176bdef02cde563b33313b) Thanks [@wadackel](https://github.com/wadackel)! - Stop `screenshot()` when the Vitest hook calling it times out

  When the `afterEach` hook that calls `screenshot()` timed out, the call kept
  running while Vitest rendered the next story. It then captured the next story
  and wrote it under the timed-out story's name, and its viewport restore ran in
  the middle of the next story's capture, which failed with
  `page.screenshot: Clipped area is either empty or outside the resulting image`.

  `screenshot()` now stops when Vitest aborts the test context's `signal`: it
  starts no further step, hook or capture, removes the animation style and mask
  boxes it added, and restores the viewport right away. The timed-out story
  writes no image, and the next story is captured normally.

  A signal that is already aborted when `screenshot()` is called, such as after
  the test itself timed out, is ignored. Such a story failed, so it is captured
  only with the `captureFailed` option (see the change that skips failed stories).
  Vitest cannot abort that signal a second time, so a story whose test and
  `afterEach` hook both time out is not stopped by this change.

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

- [#461](https://github.com/reg-viz/storycap-testrun/pull/461) [`19f3f1c`](https://github.com/reg-viz/storycap-testrun/commit/19f3f1c9cb9f208b18fc587cef2388b459c4e080) Thanks [@wadackel](https://github.com/wadackel)! - Warn when two stories write their screenshots to the same file

  Stories whose `output.file` resolves to the same path overwrote each other's
  image while their tests passed. The run now prints a warning that names both
  stories and the file when a story writes to the path of another story from
  earlier in the run, across test files, projects and browser instances. The base
  test of a story and its CSF Next `.test()` children count as different stories,
  so `[id].png` warns for them; the same test writing again, as on a `--retry`,
  does not. Images are still written as before.

  The README now recommends `[id]` for a flat layout, with `[testName]` for
  stories that have `.test()` children, and notes that runs split across
  machines are not compared.

- [#455](https://github.com/reg-viz/storycap-testrun/pull/455) [`b54116d`](https://github.com/reg-viz/storycap-testrun/commit/b54116d64c80c72de5e3a3aba264ba5f298dd415) Thanks [@wadackel](https://github.com/wadackel)! - Keep the image of a failed capture out of the output path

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

- Updated dependencies [[`9eaa8f1`](https://github.com/reg-viz/storycap-testrun/commit/9eaa8f155210339b5426e94749748f9cf0220538), [`c465079`](https://github.com/reg-viz/storycap-testrun/commit/c4650797068a2b07007f3855362e883643233e9c), [`21d38aa`](https://github.com/reg-viz/storycap-testrun/commit/21d38aa7f3ea948ddfb1985f89bfb45e6f88b09c), [`7eade82`](https://github.com/reg-viz/storycap-testrun/commit/7eade820f79d0ae59463f83fc171873de0f238dd), [`10baa15`](https://github.com/reg-viz/storycap-testrun/commit/10baa1537a84674274fece29d25357ee2d75137f), [`41c1685`](https://github.com/reg-viz/storycap-testrun/commit/41c168592638930f3c14dfdb50d9ab2a387e22fa), [`673e11b`](https://github.com/reg-viz/storycap-testrun/commit/673e11b6773b070bc3f74491df140a30ff36f362), [`ada7277`](https://github.com/reg-viz/storycap-testrun/commit/ada7277c2864f2924320bbc22183d5d9adfba6cf), [`52503e3`](https://github.com/reg-viz/storycap-testrun/commit/52503e3d35108e799113b8791ba7aef56f6426f1), [`7bdc331`](https://github.com/reg-viz/storycap-testrun/commit/7bdc331f0a5a646b0c8381106fd9c6bba9e4131d), [`96b83da`](https://github.com/reg-viz/storycap-testrun/commit/96b83da8fc530f96184834c15a09ec50134b4a40), [`bcc55b0`](https://github.com/reg-viz/storycap-testrun/commit/bcc55b05194c67b749efe6ecfe45ab963af0cfb7), [`fa391c4`](https://github.com/reg-viz/storycap-testrun/commit/fa391c4035caa43d52750d8d8d10c895e5ccbad2), [`88da08f`](https://github.com/reg-viz/storycap-testrun/commit/88da08f33ea74c48df4d96d204ed631806cff57e), [`0eaf666`](https://github.com/reg-viz/storycap-testrun/commit/0eaf666aaecaab1ae0176bdef02cde563b33313b), [`459db49`](https://github.com/reg-viz/storycap-testrun/commit/459db49f1001335c8d0baa7b2fb8ddcd700f463f), [`c080aad`](https://github.com/reg-viz/storycap-testrun/commit/c080aad621ea8d0227134a90302f54708b437534), [`ce439ce`](https://github.com/reg-viz/storycap-testrun/commit/ce439ce71336f0bf52016cdd285a335a76b7d467), [`60220a1`](https://github.com/reg-viz/storycap-testrun/commit/60220a152af8e54addce7ed79486b14caff5c25a), [`90141d6`](https://github.com/reg-viz/storycap-testrun/commit/90141d6e8d99e0541608e7aec8b45a7901e83fee), [`4db70e1`](https://github.com/reg-viz/storycap-testrun/commit/4db70e13dbb52db2d9a7bb9d659ddf3c91a1ac77), [`b54116d`](https://github.com/reg-viz/storycap-testrun/commit/b54116d64c80c72de5e3a3aba264ba5f298dd415)]:
  - @storycap-testrun/internal@3.2.0

## 3.1.3

### Patch Changes

- [#351](https://github.com/reg-viz/storycap-testrun/pull/351) [`b07db94`](https://github.com/reg-viz/storycap-testrun/commit/b07db947042aebe2d030032af2175dbb8dfacc65) Thanks [@re-taro](https://github.com/re-taro)! - Only rewrite the tester iframe's inline style when its size has to change

  3.1.2 started sizing the tester iframe itself for every capture so that per-story
  `viewport` overrides apply under Vitest 5. Rewriting the iframe's inline style,
  even to the size it already has, makes Chromium re-rasterize the frame and
  changes how images are resampled in the capture: photos and raster icons came
  out with pixel-level noise compared to 3.1.1 and failed visual regression
  comparisons for every story that contains one.

  The wrapper is still sized as before, and the iframe is now only touched when
  its rendered size still differs from the capture size afterwards, i.e. for
  stories with a viewport override under Vitest 5. Stories without an override
  capture exactly as they did with 3.1.1 again.

- Updated dependencies []:
  - @storycap-testrun/internal@3.1.3

## 3.1.2

### Patch Changes

- [#344](https://github.com/reg-viz/storycap-testrun/pull/344) [`960bfdc`](https://github.com/reg-viz/storycap-testrun/commit/960bfdc219e9402c7fc2a2521a4c0cc40180850b) Thanks [@re-taro](https://github.com/re-taro)! - Size the tester iframe itself so viewport overrides apply under Vitest 5

  `prepareCapture` resized the Playwright context and the iframe's wrapper
  element to the capture viewport. Vitest 4 sized the tester iframe through that
  wrapper, but Vitest 5 sets `width` / `height` on the iframe directly from the
  `--viewport-width` / `--viewport-height` CSS variables on `body`, so the
  wrapper no longer controls the iframe size. Under Vitest 5 a per-story
  `viewport` override (and a plugin `viewport` larger than the Playwright
  context) grew the context but left the iframe at the configured
  `browser.viewport` size, cropping the capture to it.

  Both the iframe and its wrapper are now sized for the capture and restored
  afterwards. Captures taken with Vitest 4 are unchanged.

- Updated dependencies []:
  - @storycap-testrun/internal@3.1.2

## 3.1.1

### Patch Changes

- [#323](https://github.com/reg-viz/storycap-testrun/pull/323) [`e4430e3`](https://github.com/reg-viz/storycap-testrun/commit/e4430e3c747c638bb7253b53172e624f8d475d7e) Thanks [@re-taro](https://github.com/re-taro)! - Stop forwarding a `null` viewport override to the Vitest browser command

  Since 3.1.0, `prepareCapture` passed the resolved `viewport` parameter to the
  `__storycap_prepareViewport` browser command as-is. Stories without
  `parameters.screenshot.viewport` resolve it to `null`, and Vitest 5 probes the
  first argument of a browser command for a Locator with
  `typeof args[0] === 'object' && 'selector' in args[0]`, which throws
  `TypeError: Cannot use 'in' operator to search for 'selector' in null`. Every
  story without an explicit viewport override failed to capture under Vitest 5.

  The command is now called without arguments when there is no override, as it
  was in 3.0.1. Stories that do set a viewport override are unaffected.

- Updated dependencies []:
  - @storycap-testrun/internal@3.1.1

## 3.1.0

### Minor Changes

- [#304](https://github.com/reg-viz/storycap-testrun/pull/304) [`9c86255`](https://github.com/reg-viz/storycap-testrun/commit/9c86255fefe60422f8e1ee0e71a82b5a993f3e06) Thanks [@re-taro](https://github.com/re-taro)! - Add a per-story `viewport` parameter to override the capture viewport

  Stories that do not fit into the globally configured viewport — dialogs and
  other fixed-position overlays are the typical case — can now request their own
  capture size:

  ```typescript
  export const TallDialog = {
    parameters: {
      screenshot: {
        viewport: { height: 800 },
      },
    },
  };
  ```

  Both dimensions are optional. An omitted dimension falls back to the plugin's
  `viewport` option (or the Playwright context viewport when the plugin option is
  not set), so a story can override only the height it needs while multiple runs
  with different widths keep their own width.

  The Playwright context is resized for the duration of the capture and restored
  afterwards. The `@storycap-testrun/node` package is unchanged: with
  `@storybook/test-runner`, the same result is achievable in userland via
  `page.setViewportSize()` in a `preVisit` hook.

  For adapter implementors: `ScreenshotAdapter.prepareCapture` gains a third
  `viewport` argument and `takeScreenshot` options gain a `viewport` field,
  carrying the per-story override.

### Patch Changes

- Updated dependencies [[`9c86255`](https://github.com/reg-viz/storycap-testrun/commit/9c86255fefe60422f8e1ee0e71a82b5a993f3e06)]:
  - @storycap-testrun/internal@3.1.0

## 3.0.1

### Patch Changes

- [#300](https://github.com/reg-viz/storycap-testrun/pull/300) [`42fafdb`](https://github.com/reg-viz/storycap-testrun/commit/42fafdb4e4942e6c7f5be07e7663af4818143a04) Thanks [@re-taro](https://github.com/re-taro)! - Capture content wider than the viewport in full-page screenshots

  `fullPage: true` only stitched vertically, so content wider than the viewport — horizontally scrollable tables, lists, and similar layouts — was silently cropped to the viewport width. Full-page capture now tiles both axes: it scrolls horizontally as well, and stitches the chunks row by row, producing images sized to the content's full `scrollWidth` x `scrollHeight`. Vertical-only content produces byte-identical output to the previous behavior, and `deviceScaleFactor` other than 1 keeps working.

- Updated dependencies []:
  - @storycap-testrun/internal@3.0.1

## 3.0.0

### Major Changes

- [#288](https://github.com/reg-viz/storycap-testrun/pull/288) [`d2769c0`](https://github.com/reg-viz/storycap-testrun/commit/d2769c05e6aecc779959f0a51a4b45dbc84cfe06) Thanks [@wadackel](https://github.com/wadackel)! - Drop support for Node.js 20

  Node.js 20 reached end-of-life on 2026-04-30. All three packages now declare
  `engines.node: ">=22"` and CI runs against Node.js 22 and 24 only.

### Patch Changes

- [#292](https://github.com/reg-viz/storycap-testrun/pull/292) [`2b6b929`](https://github.com/reg-viz/storycap-testrun/commit/2b6b929d70bcf0d53ca1e8b27759136e42069f4d) Thanks [@wadackel](https://github.com/wadackel)! - Capture the full image in configurations that were silently cropped

  Three cases produced a damaged screenshot without raising anything:

  - A `viewport` option larger than the Playwright context viewport. `fullPage: false` was truncated to the context size, and the stitched full-page image gained black bands.
  - A `deviceScaleFactor` other than 1. The stitched full-page image came back at CSS-pixel dimensions with its right and bottom cropped away, while every other capture path was scaled correctly.
  - Content whose height is not a whole multiple of the viewport height. The last stitched chunk repeated the previous one and the real bottom of the page never appeared.

  If you use a `viewport` that differs from the Playwright context viewport, or a `deviceScaleFactor` other than 1, your screenshots change with this release and need a new baseline.

  Capturing now resizes the Playwright context and restores it afterwards. A context configured with `viewport: null` is the exception: Playwright cannot turn emulation back off, so the page keeps the configured size for the rest of the run.

- [#291](https://github.com/reg-viz/storycap-testrun/pull/291) [`e7a84b9`](https://github.com/reg-viz/storycap-testrun/commit/e7a84b9c0206d4f9847dabe8db07480ce4916897) Thanks [@wadackel](https://github.com/wadackel)! - Stop inlining Vitest's type surface into the published declarations

  `dist/index.d.mts` and `dist/index.d.cts` shrink from about 1.1 MB to 2.5 kB; the
  types are now imported from `vitest` and `vitest/browser` instead of being copied
  in. The exported API is unchanged.

- Updated dependencies [[`d2769c0`](https://github.com/reg-viz/storycap-testrun/commit/d2769c05e6aecc779959f0a51a4b45dbc84cfe06), [`2b6b929`](https://github.com/reg-viz/storycap-testrun/commit/2b6b929d70bcf0d53ca1e8b27759136e42069f4d)]:
  - @storycap-testrun/internal@3.0.0

## 2.1.1

### Patch Changes

- [#267](https://github.com/reg-viz/storycap-testrun/pull/267) [`819f60e`](https://github.com/reg-viz/storycap-testrun/commit/819f60ec181c85dcfd8d7d29d723f2d1226a07eb) Thanks [@wadackel](https://github.com/wadackel)! - Fix bundled `.d.mts` / `.d.cts` emitting `vitestStorycapPluginOptions` (the default export of `@storycap-testrun/browser/vitest-plugin`) as a type-only export, which caused `TS1362: cannot be used as a value because it was exported using 'export type'` in TypeScript consumers using `import storycap from "@storycap-testrun/browser/vitest-plugin"` from a `vitest.config.ts` (issue [#266](https://github.com/reg-viz/storycap-testrun/issues/266)).

  The browser package build is now split into per-entry tsdown configurations (`tsdown.config.ts` with `defineConfig` array) so the upstream `rolldown-plugin-dts` shared-chunk re-export bug — which incorrectly tagged runtime values with the `type` modifier in the shared `index-XXXX.d.mts` chunk — is avoided. Runtime output is unchanged.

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
