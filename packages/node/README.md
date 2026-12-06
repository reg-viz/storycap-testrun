<h1 align="center">@storycap-testrun/node</h1>
<p align="center">
    <a href="https://github.com/reg-viz/storycap-testrun/actions/workflows/ci.yaml?query=branch%3Amain"><img alt="GitHub Actions Workflow Status" src="https://img.shields.io/github/actions/workflow/status/reg-viz/storycap-testrun/ci.yaml?branch=main&style=flat-square&logo=GitHub%20Actions&logoColor=white"></a>
    <a href="https://www.npmjs.com/package/@storycap-testrun/node"><img alt="NPM Version" src="https://img.shields.io/npm/v/%40storycap-testrun%2Fnode?style=flat-square&logo=white"></a>
    <a href="https://github.com/reg-viz/storycap-testrun/blob/main/LICENSE"><img src="https://img.shields.io/github/license/reg-viz/storycap-testrun?label=license&style=flat-square" alt="MIT LICENSE" /></a>
</p>
<p align="center">Node.js screenshot capture for Storybook Test Runner - Provides stable screenshot functionality using Playwright for visual regression testing.</p>

---

`@storycap-testrun/node` implements stable screenshot capture for [`@storybook/test-runner`][storybook-test-runner] using the same reliability approach as [storycap][storycap] :camera:

## Why `@storycap-testrun/node`?

Standard `waitForPageReady` in [`@storybook/test-runner`][storybook-test-runner] provides only basic stability checks, often resulting in flaky visual tests.

`@storycap-testrun/node` solves this by implementing [storycap][storycap]'s proven stability detection:

- **Metrics monitoring** via [CDP][cdp] (Chrome DevTools Protocol) for rendering completion
- **Waiting for in-flight requests** via CDP, so that images and web fonts still loading are not captured missing
- **Hash verification** across multiple screenshot captures for content consistency
- **Flaky test prevention** with masking and element removal capabilities

This ensures reliable visual regression testing without the common issues of timing-based approaches.

### Features

- High stability checks for rendering content
- Accurate waiting for Play Function
- Customization before and after screenshot capture using Hooks
- Masking of unstable elements
- Removal of unstable elements
- Skipping of unstable elements
- Integration with @storybook/test-runner
- CDP-based metrics monitoring

### Limitations

- **Not usable with Storybook 11**
  - Official support for [@storybook/test-runner][storybook-test-runner] ended with Storybook 11, and from `11.0.0-alpha.2` on it fails at startup with `previewConfig.getFieldValue is not a function`. On Storybook 11, use [`@storycap-testrun/browser`](https://github.com/reg-viz/storycap-testrun/tree/main/packages/browser) with `@storybook/addon-vitest`.
- **Single viewport per test run**
  - A limitation of [@storybook/test-runner](storybook-test-runner). It can be addressed by running tests in multiple Viewports as needed. A story can still be captured at another size with the [`viewport`](#viewport) parameter
- **No pseudo-state variants** (`:hover`, `:focus`, etc.)
  - Intentionally excluded to avoid conflicts with other `postVisit` hooks
  - **Workaround**: Use Story play functions to set desired states before screenshot capture

## Installation

Install via npm:

```bash
$ npm install --save-dev @storycap-testrun/node
```

## Getting Started

Please set up [`@storybook/test-runner`][storybook-test-runner] beforehand.

You can start using it immediately by calling the `screenshot` function in `postVisit`.

```typescript
// .storybook/test-runner.ts
import type { TestRunnerConfig } from '@storybook/test-runner';
import { screenshot } from '@storycap-testrun/node';

const config: TestRunnerConfig = {
  async postVisit(page, context) {
    await screenshot(page, context, {
      // options...
    });
  },
};

export default config;
```

> [!IMPORTANT]
> Since the `screenshot` function automatically performs stability checks internally, waiting functions like `waitForPageReady` are unnecessary.

Await `screenshot()` in `postVisit`. Without `await`, the test-runner moves on and closes the page while the capture still runs: the run fails with `page.evaluate: Target page, context or browser has been closed`, which does not name the cause, and images are missing.

```bash
$ test-storybook
```

Then, run [`@storybook/test-runner`][storybook-test-runner].

By default, the screenshot images are saved in the `__screenshots__` directory.

When a capture starts, the image an earlier run left at its output path is removed, and when the capture fails, the image its takes wrote there is removed too. A story whose capture fails leaves no image at its output path: when its parameters are invalid or a [strict mode](#strict) check fails, its page does not settle within [`flakiness.timeout`](#flakinesstimeout) (`StabilityTimeoutError`), no two consecutive captures match (`RetakeExceededError`), or a capture or a hook before it fails. A visual regression tool such as reg-suit then reports the story as deleted rather than comparing an unverified or outdated image. A story that is not captured because its play function threw (see [`captureFailed`](#capturefailed)) leaves no image either, while a story skipped with [`skip`](#skip) keeps the image from an earlier run. A `postCapture` or `teardown` hook that throws fails the story after its verified image has been saved, and that image stays.

The stability checks wait for the page to settle, not for content that a story shows later, such as the result of a slow fetch or an update that a timer delays. The play function runs to completion before `postVisit`, so a story can wait for such content in its play function, for example with `await waitFor(() => expect(...))`, and the capture shows it.

### TypeScript Setup

Enable type checking for screenshot parameters by extending your Storybook framework's module declaration.

Add this to a `.d.ts` file in your project (e.g., `types/storybook.d.ts`):

```typescript
import type { ScreenshotParameters } from '@storycap-testrun/node';

// Replace it with the framework you are using.
declare module '@storybook/react' {
  interface Parameters {
    screenshot?: ScreenshotParameters;
  }
}

// For other frameworks, replace with your framework's module name
```

This enables IntelliSense and type checking when defining screenshot parameters in your stories.

## API

### `screenshot(page, context, options)`

- `page: Page`
  - The Playwright page instance passed in `postVisit`.
- `context: TestContext`
  - The test context from [`@storybook/test-runner`][storybook-test-runner] passed in `postVisit`.
- `options: NodeScreenshotOptions`
  - See [Options Section](#options).
- Returns: `Promise<void>`

## Options

Options that can be specified as the third argument in the `screenshot` function.

### `captureFailed`

**Type:** `boolean`  
**Default:** `false`

By default, a story whose play function threw is not captured: `@storybook/test-runner` still calls `postVisit`, and passes `hasFailure: true` in the context. The image would show a broken state, which should not become a baseline, and the failure already shows in the test result. Set it to `true` to capture such a story anyway, for example to see the broken state while debugging.

`hasFailure` is passed by `@storybook/test-runner` 0.21.0 and later. With an earlier version, every story is captured as before.

A story that is not captured writes no file, and `screenshot()` removes the image an earlier run left at its path, so a visual regression tool reports it as deleted rather than comparing that image as this run's result. A story with `skip: true` keeps that image.

### `output.dir`

**Type:** `string`  
**Default:** `path.join(process.cwd(), '__screenshots__')`

Specifies the root directory for saving screenshot images.

### `output.file`

**Type:** `string | ((context: NodeScreenshotContext) => string)`  
**Default:** `path.join('[title]', '[name].png')`

Specifies the file name for the screenshot image of each Story.

The file's extension, in any case, selects the image format:

| Extension       | Format                                   |
| --------------- | ---------------------------------------- |
| `.png`          | PNG                                      |
| `.jpg`, `.jpeg` | JPEG                                     |
| `.webp`         | Lossless WebP (Playwright 1.62 or later) |

Any other extension, or none, still writes PNG data, and a warning names the first such file in each story file.

> [!WARNING]
> With Playwright 1.61 or earlier, a `.webp` file name makes the screenshot fail with `type: expected one of (png|jpeg)`. Earlier releases of this package wrote PNG data under such a name, so upgrade Playwright or rename the files when you update.

When specifying a `string`, the following templates can be used:

- `[id]`: Story ID
- `[title]`: Story's title
- `[name]`: Story's name

Any other name in square brackets, such as `[file]`, makes the story fail with an error that lists the placeholders above. Only the string you pass is checked: brackets inside a value, such as the title `Forms/[Beta]`, do not raise this error. To write brackets literally, pass a function.

The file name is joined to `output.dir`, so an absolute path, such as one a function returns, is nested under `output.dir` rather than used as it is: `/tmp/Primary.png` is written to `<output.dir>/tmp/Primary.png`. A file name that resolves outside `output.dir` makes the story fail with an error. A `..` segment in the template, or in a value, moves it out: the title `Explore/../../Esc/Title` with the default `output.file` would be written one level above `output.dir`. A Windows path with a drive letter, such as `C:\tmp\Primary.png`, cannot be nested and fails the same way.

When specifying a function, you can access the context object:

```typescript
screenshot(page, context, {
  output: {
    file: (context) => path.join(context.title, `${context.name}.png`),
  },
});
```

### `diagnostics.dir`

**Type:** `string`  
**Default:** `path.resolve('__storycap_diagnostics__')`

The directory for what storycap writes besides screenshots: the reports of [failed captures](#when-a-capture-fails) and the [capture records](#comparing-two-runs). A relative path is resolved against the current working directory. Keep it outside `output.dir`, since tools such as reg-suit compare every image in that directory.

### `diagnostics.failures`

**Type:** `boolean`
**Default:** `true`

Records why a capture failed when its page does not settle or its retakes never match: storycap watches the page for one second after the failure, writes what it saw under `<diagnostics.dir>/failures/`, and adds a summary and the path to the error (see [When a capture fails](#when-a-capture-fails)). It also removes a story's report from an earlier run when `screenshot()` runs for the story. Set it to `false` to write nothing and fail with the error alone.

The second of watching comes after the failure, so a `StabilityTimeoutError` arrives about a second after the [`flakiness.timeout`](#flakinesstimeout) limit, plus the time to write the files. The default limit of 12 s leaves 3 s of the test-runner's 15 s for rendering the story and for it. If you raise `flakiness.timeout`, raise the test timeout with it and keep about two seconds between them, or Jest's timeout ends the story first and no report is written.

### `diagnostics.records`

**Type:** `boolean`
**Default:** `false`

Writes a record of every story `screenshot()` runs for, passing or failing, to `<diagnostics.dir>/records/`, to compare two runs and find what differed: the story's text, the images, fonts and requests it loaded, the time spent in each wait and the number of screenshots taken (see [Comparing two runs](#comparing-two-runs)). With it off, nothing is written. The `STORYCAP_RECORDS` environment variable wins over this option: `STORYCAP_RECORDS=1` turns records on for a run without editing the config, and `0`, `false` or an empty value turns them off.

### `flakiness.metrics.enabled`

**Type:** `boolean`  
**Default:** `true`

When set to `true`, it monitors several metrics related to the rendering of the Story and performs stability checks.

> [!WARNING]
> As this process depends on [CDP][cdp], it works only in Chromium browsers. If enabled in browsers other than Chromium, a warning will be displayed.

### `flakiness.metrics.retries`

**Type:** `number`  
**Default:** `1000`

The number of retries during metrics monitoring. It continues monitoring for the specified number of frames (1 frame = 16ms) and ensures that the metrics stabilize.

Must be `10` or more, because even a page that never changes needs 10 readings to be confirmed stable. When metrics monitoring runs (Chromium only), a smaller value is rejected with an error. To skip metrics monitoring, set `flakiness.metrics.enabled` to `false`.

### `flakiness.network.enabled`

**Type:** `boolean`  
**Default:** `true`

When set to `true`, the capture waits for requests that are still in flight, seen through the [CDP][cdp] `Network` domain, so that an image or a web font that is still loading is not captured missing. The wait runs together with metrics monitoring, and the two repeat until both settle at the same time, since a response often renders something that starts another request.

- Scripts, stylesheets, images and fonts hold the capture until they finish, or until [`flakiness.network.timeout`](#flakinessnetworktimeout).
- Fetch and XHR requests hold it until no request has started or finished for [`flakiness.network.quietPeriod`](#flakinessnetworkquietperiod), because a story showing a loading state may leave one pending on purpose.
- EventSource, WebSocket and media requests stay open, so they are not waited for.

Requests are tracked on each page from the first capture that waits for them, so the requests a later story starts while it renders are seen too. The requests of the story rendered before that are covered only by the test-runner's page-ready wait, whose `networkidle` step waits once after the page loads. A request still in flight when the wait of a capture ends is forgotten, so that it does not hold the next story. A request a story starts after that (during `delay`, hooks or retakes), or that a skipped story or one whose play function fails leaves pending, can hold the next story on the page until it finishes or the timeout passes. Before the screenshot (after [`delay`](#delay), before the preCapture hooks), images and web fonts still loading are waited for again, within what is left of the timeout and of [`flakiness.timeout`](#flakinesstimeout), so that an element that mounts after the wait has ended is not captured with its image missing or its text in the fallback font. Content that appears only after the screenshot is taken is not waited for; use the [`delay`](#delay) parameter for it.

Works only in Chromium. In other browsers it is skipped without a warning.

### `flakiness.network.quietPeriod`

**Type:** `number`  
**Default:** `500`

Milliseconds without a request starting or finishing after which pending fetch and XHR requests no longer hold the capture.

### `flakiness.network.timeout`

**Type:** `number`  
**Default:** `10000`

The longest the capture waits for requests, in milliseconds. When it passes, the screenshot is taken anyway, and a warning lists the requests still in flight. Requests that never finish, like an image whose server never answers, make every capture of that story wait this long; turn the wait off for that story with the [`flakiness`](#flakiness) parameter. The images and fonts still loading at the capture are then listed in an `unloadedResource` warning; turn it off for that story with [`checks`](#checks) (`checks: { unloadedResource: false }`).

Keep it well below the test framework's timeout, since the capture also spends time on metrics monitoring, retakes and hooks: the test-runner's test timeout defaults to 15 s, so a story that waits the full 10 s and takes several seconds more to render can fail with a timeout before the warning. The whole wait, this one included, is also bounded by [`flakiness.timeout`](#flakinesstimeout): when it passes first, the story fails instead of being captured with a warning.

### `flakiness.network.minimumWait`

**Type:** `boolean`  
**Default:** `true`

Has no effect in `@storycap-testrun/node`; it is shared with `@storycap-testrun/browser`, where every capture waits at least 500 ms. Here the only fixed wait is the `networkidle` step of the test-runner's page-ready wait, which waits for 500 ms without requests after a page load, so only the first story on a page pays it. That story renders before requests are tracked on the page, so the step is kept as the only wait for its requests.

### `flakiness.retake.enabled`

**Type:** `boolean`  
**Default:** `true`

This option calculates the hash value of the screenshot image and checks the stability of the rendering content by ensuring that there are no changes in the image.

> [!TIP]
> In the case of Chromium, `flakiness.metrics.enabled` alone is often sufficient. Enabling this option means capturing screenshots at least twice, so it's recommended to disable it if it leads to performance degradation.

### `flakiness.retake.interval`

**Type:** `number`  
**Default:** `100`

The interval in milliseconds before attempting to capture the screenshot again. The second capture is performed immediately for hash checking.

### `flakiness.retake.retries`

**Type:** `number`  
**Default:** `10`

The number of times to repeat capturing the screenshot until the hash values of the images are identical. A value of 3 or more is recommended to achieve the effect of retries.

Must be `2` or more, because each capture is compared with the one before it. A smaller value is rejected with an error. To capture only once without comparing, set `flakiness.retake.enabled` to `false`.

### `flakiness.timeout`

**Type:** `number`  
**Default:** `12000`

The time limit in milliseconds for the wait for the page to settle before the screenshot: the page load, the wait for in-flight requests ([`flakiness.network`](#flakinessnetworkenabled)), metrics monitoring, and the check for images and fonts still loading before the preCapture hooks. The [`delay`](#delay) parameter and the retakes ([`flakiness.retake`](#flakinessretakeenabled)) come after it and do not count against it. A story that has not settled by then fails with a `StabilityTimeoutError` that names the story, the limit and where it was set, the images and fonts still loading, and the options that change it, rather than with Jest's `Exceeded timeout of 15000 ms for a test`, which names neither the story nor what to change.

The default is 80% of the test-runner's default test timeout of 15 s, which also covers rendering the story, its play function, the retakes and the hooks. The test-runner does not let the test read its timeout, so if you raise it with `--testTimeout` or `testTimeout` in `test-runner-jest.config.js`, raise this option too.

Must be a number above `0`. Raise it, keeping it below the test timeout, for a story that takes long to settle. The wait for in-flight requests ends by itself after `flakiness.network.timeout` with a warning, so a request that never finishes reaches this limit only when `flakiness.network.timeout` is not below it.

### `hooks`

**Type:** `NodeScreenshotHook[]`  
**Default:** `[]`

Hooks for interrupting processes before and after screenshot capture. Please specify an object that implements the following interface.

```typescript
export type NodeScreenshotHook = {
  setup?: (page: Page, context: NodeScreenshotContext) => Promise<void>;
  preCapture?: (page: Page, context: NodeScreenshotContext) => Promise<void>;
  postCapture?: (
    page: Page,
    context: NodeScreenshotContext,
    filepath: string,
  ) => Promise<void>;
  teardown?: (page: Page, context: NodeScreenshotContext) => Promise<void>;
};
```

Each is executed in the following lifecycle:

| Method        | Description                                                 |
| :------------ | :---------------------------------------------------------- |
| `setup`       | Immediately after the `screenshot` function is executed     |
| `preCapture`  | After `waitForPageReady` is executed                        |
| `postCapture` | After the screenshot is saved to `filepath`                 |
| `teardown`    | At the end of every capture, whether it succeeded or failed |

`setup`, `preCapture`, and `postCapture` run in the order of `hooks`. `postCapture` runs only when the screenshot was saved, so undo changes to the page in `teardown` instead: test-runner reuses the page for the next story, and a change left there after a failed capture would appear in that story's screenshot. `teardown` runs in the reverse order of `hooks`, after the built-in hooks have removed their mask boxes and animation style, and every hook's `teardown` runs even when another one throws. It also runs when the capture failed before the hook's other methods ran, so it must do nothing when there is nothing to undo.

```typescript
const highlight: NodeScreenshotHook = {
  async setup(page) {
    await page.evaluate(() => document.body.classList.add('screenshot'));
  },
  async teardown(page) {
    await page.evaluate(() => document.body.classList.remove('screenshot'));
  },
};
```

If the capture failed, its error is the one `screenshot` throws, and an error from `teardown` is logged with `console.error`. Otherwise an error from `teardown` makes `screenshot` throw it.

An error thrown by a hook in any phase reaches you wrapped in an `Error` that names the hook, the phase, and the story, such as `` `hooks[1].setup` threw in story "Primary" (example-button--primary): ... ``. The original error is its `cause`.

The built-in functions like Masking and Removal are implemented using Hooks.

### `image.fullPage`

**Type:** `boolean`  
**Default:** `true`

See [Page | Playwright][playwright-screenshot].

The image options are nested under `image`:

```typescript
screenshot(page, context, {
  image: {
    fullPage: false,
  },
});
```

### `image.omitBackground`

**Type:** `boolean`  
**Default:** `false`

See [Page | Playwright][playwright-screenshot].

### `image.scale`

**Type:** `'css' | 'device'`  
**Default:** `'device'`

See [Page | Playwright][playwright-screenshot].

### `strict`

**Type:** `boolean`  
**Default:** `false`

Fails a story on what is otherwise a [warning](#for-coding-agents): a `mask` or `remove` selector that matches no element, or a misspelled parameter name (`unmatchedSelector` and `misspelledKey`). The story's error carries the warning's text. The warnings about a capture that looks wrong (`emptyRender`, `unloadedResource` and `flakyCapture`) never fail a story, in strict mode either: they depend on timing or on what the story means to show, so failing on them would make the run itself flaky.

The `STORYCAP_STRICT` environment variable wins over this option: `0`, `false` or an empty value turns strict mode off, and any other value, such as `1`, turns it on. It lets you make one run strict without editing the config:

```bash
STORYCAP_STRICT=1 npx test-storybook
```

## Parameters

These are parameters that can be specified for each Story.

```typescript
// Button.stories.tsx
const meta: Meta<typeof Button> = {
  component: Button,
  parameters: {
    screenshot: {/* parameters... */},
  },
};

export default meta;
```

storycap checks these parameters when it captures a story, after Storybook merged the meta's parameters with the story's. A value of the wrong type or an invalid value, such as `skip: 'false'` or `scale: 'retina'`, fails that story with a `TypeError` naming the story and the parameter. A skipped story is checked only for `skip`.

Two more cases produce a [warning](#for-coding-agents) instead, which fails the story only in [strict mode](#strict):

- A `mask` or `remove` selector that matches no element, since some stories render an element only under some conditions.
- A key close to the name of a parameter, such as `skipp` or `fullpage`. Other keys storycap does not know are not checked, because custom hooks may read their own keys from `parameters.screenshot`.
- A key of the story's `parameters` that differs from `screenshot` only in case or by one character, such as `screenShot` or `screenshots`, since storycap never reads the settings under it.

A capture that passes but looks wrong also produces a warning, which never fails the story: see [For coding agents](#for-coding-agents). Turn a warning off for one story with [`checks`](#checks).

### `skip`

**Type:** `boolean`  
**Default:** `false`

Skips the screenshot capture. Useful in cases where you want to conduct tests with [`@storybook/test-runner`][storybook-test-runner] but disable screenshot capture.

### `delay`

**Type:** `number`  
**Default:** None

The delay in milliseconds before capturing the screenshot, `0` or more. Waits after completing the basic stability checks.

### `mask`

**Type:** `string | { selector: string; color?: string } | null`  
**Default:** None

Masks elements corresponding to the CSS selector with a rectangle. Useful for hiding elements that inevitably differ in content with each render. `color` defaults to `#ff00ff`.

A `mask` without a selector, such as `''` or `{ color: '#00ff00' }`, fails the capture with a `TypeError`. Storybook replaces a string `mask` from the meta with a story's `mask` object instead of merging them, so an object that changes only `color` still needs its `selector`. Write `selector` in every `mask` object, the meta's included: the `ScreenshotParameters` type requires it even where Storybook would merge it in from an object `mask` on the meta. Set `mask: null` to turn off a mask from the meta.

### `remove`

**Type:** `string`  
**Default:** None

Removes elements corresponding to the CSS selector.

### `viewport`

**Type:** `{ width?: number; height?: number } | null`  
**Default:** None

Overrides the viewport the screenshot is captured at, for this story only. Both dimensions are optional: an omitted dimension keeps the page's current size. Useful for stories such as dialogs that do not fit into the viewport the test-runner opens pages with. Each dimension you set must be an integer from 1 to 10000000.

```typescript
export const Dialog = {
  parameters: {
    screenshot: {
      viewport: { height: 1000 },
    },
  },
};
```

The page is resized with Playwright's `page.setViewportSize()` before the `setup` hooks run, so every hook sees the resized page, and the previous size is restored after the `teardown` hooks, so later stories are not affected. Set `viewport: null` to turn off a viewport from the meta.

> [!WARNING]
> When the page has no viewport of its own (a browser context created with `viewport: null`), the resize is one-way: Playwright cannot turn viewport emulation back off, so the page keeps this size for the stories that follow on it.

### `flakiness`

**Type:** `{ metrics?: { enabled?: boolean; retries?: number }; network?: { enabled?: boolean; quietPeriod?: number; timeout?: number; minimumWait?: boolean }; retake?: { enabled?: boolean; interval?: number; retries?: number }; timeout?: number }`  
**Default:** None

Overrides the [`flakiness`](#flakinessmetricsenabled) option passed to `screenshot()`, for this story only. Each key you set replaces the same key of the option, and the others keep the option's value. Set a key to `null` to use the option's value again, for example to undo a value from the meta.

The same rules as for the option apply to the merged value: `retake.retries` must be `2` or more while retake is enabled, `metrics.retries` must be `10` or more while metrics monitoring runs, `network.quietPeriod` and `network.timeout` must be `0` or more while `network.enabled` is `true`, and `timeout` must be above `0`.

```typescript
export const LoopingVideo = {
  parameters: {
    screenshot: {
      // The video never stops changing, so skip both checks and mask it.
      flakiness: { metrics: { enabled: false }, retake: { enabled: false } },
      mask: 'video',
    },
  },
};
```

### `checks`

**Type:** `{ unmatchedSelector?: boolean; misspelledKey?: boolean; emptyRender?: boolean; unloadedResource?: boolean; flakyCapture?: boolean }`  
**Default:** every check on

Turns [warnings](#for-coding-agents) off for this story, in strict mode too. Set a check to `false` when what it reports is intended:

```typescript
export const LoggedOut = {
  parameters: {
    screenshot: {
      // The avatar renders only for a signed-in user.
      mask: '.avatar',
      checks: { unmatchedSelector: false },
    },
  },
};
```

| Check               | Warns when                                                                                                     | Fails in strict mode |
| ------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------- |
| `unmatchedSelector` | A `mask` or `remove` selector matches no element                                                               | Yes                  |
| `misspelledKey`     | A key of `parameters.screenshot` is close to a parameter name, or a key of `parameters` misspells `screenshot` | Yes                  |
| `emptyRender`       | Nothing in the page was visible when the story was captured                                                    | No                   |
| `unloadedResource`  | An image or web font had failed to load, or was still loading, when the story was captured                     | No                   |
| `flakyCapture`      | The capture passed only after a retake: two consecutive captures differed before two matched                   | No                   |

## For coding agents

This section is for coding agents (and people) who write or change stories and need to tell from the test output whether the screenshots are right.

### From a failed CI run

storycap writes the reports of failed captures, and the capture records when they are on, to the [diagnostics directory](#where-storycap-reports), so the CI workflow has to keep that directory as an artifact. In GitHub Actions, upload it after the tests, also when they failed, next to the screenshots that reg-suit compares:

```yaml
- run: npx playwright install --with-deps chromium
- run: npx storybook build --quiet --test
- run: |
    npx concurrently -k -s first -n "SB,TEST" \
      "npx http-server storybook-static --port 6006 --silent" \
      "npx wait-on tcp:127.0.0.1:6006 && npx test-storybook"
  env:
    # A record of every story, to compare two runs (see "Comparing two runs").
    # Leave it out to keep only the failure reports.
    STORYCAP_RECORDS: 1
- uses: actions/upload-artifact@v7
  if: ${{ !cancelled() }}
  with:
    name: screenshots
    path: __screenshots__/
- uses: actions/upload-artifact@v7
  if: ${{ !cancelled() }}
  with:
    # The attempt number lets each attempt's artifact be downloaded by its own name.
    name: storycap-diagnostics-${{ github.run_attempt }}
    path: __storycap_diagnostics__/
    if-no-files-found: ignore
```

The diagnostics directory sits outside `__screenshots__`, so reg-suit compares only the screenshots. A run that writes no diagnostics (no failed capture, records off) uploads no artifact.

Given a failed run:

1. Read the log of the failed job: `gh run view <run-id> --log-failed`. Each failed story's error names the story, as in `"Timer" (example-feed--timer)`, what failed, and what to change. [When a capture fails](#when-a-capture-fails) lists the errors and their usual fixes. The warnings of the run are in the log too, each prefixed with `[storycap-testrun]`. When the page did not settle or the retakes never matched, the error ends with the path of a report on the CI machine; in the artifact, the same file is at the part of the path after `__storycap_diagnostics__/`.
2. Download the artifact: `gh run download <run-id> --name storycap-diagnostics-1 --dir storycap-diagnostics`, with the run attempt in place of `1`. The reports of failed captures are under `failures/`.
3. Run the story's file locally against a running Storybook: `npx test-storybook src/Feed.stories.tsx`, with `--url` when Storybook is not at `http://127.0.0.1:6006`. The test-runner takes the paths of story files but has no option to pick one story of a file by name. If a story fails, fix it and run the command again until it passes; with a static build of Storybook, build it again first. If it passes locally but failed in CI, [compare the records](#comparing-two-runs) of the failed run and a re-run of it. Capturing a story repeatedly to find a flake is available only in `@storycap-testrun/browser`.

### Where storycap reports

- **Errors** fail the story's test. The message names the story and the parameter or option at fault. When the page does not settle or the retakes never match, it also summarizes what kept changing and points to a report (see [When a capture fails](#when-a-capture-fails)).
- **Warnings** are for captures that passed but may be wrong. They do not fail the test, except in [strict mode](#strict), where those of `unmatchedSelector` and `misspelledKey` do. Each warning is written to stderr while its story is captured, prefixed with `[storycap-testrun]`, once per story file. There is no end-of-run summary or list file for this package. Other warnings, such as an unsupported image extension or a capture taken with requests still in flight, do not fail in strict mode.
- **The diagnostics directory** (`__storycap_diagnostics__` by default, see [`diagnostics.dir`](#diagnosticsdir)) holds a report under `failures/` for a capture that failed (see [When a capture fails](#when-a-capture-fails)), and with records on, a record of every capture under `records/` (see [Comparing two runs](#comparing-two-runs)).

### Acting on a warning

| Check               | Usual fix                                                                                                                                                                                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `unmatchedSelector` | Update the `mask` or `remove` selector to the current markup. If the element is absent on purpose in this story, set `checks.unmatchedSelector` to `false`.                                                                                                              |
| `misspelledKey`     | Rename the key to the parameter the warning names, or `parameters.screenShot` to `parameters.screenshot`. If a custom hook reads the key, set `checks.misspelledKey` to `false`.                                                                                         |
| `emptyRender`       | Find why the story shows nothing: data it is still waiting for (mock it, or wait for it in the play function), an error it caught, or content placed outside the page. If the story is empty on purpose, set `checks.emptyRender` to `false`.                            |
| `unloadedResource`  | Fix the URL the warning names, serve a response for it, or mock the request in the story. For an image or font that loads, only slowly, raise [`flakiness.network.timeout`](#flakinessnetworktimeout). If it is meant to fail, set `checks.unloadedResource` to `false`. |
| `flakyCapture`      | Look at the region the warning names, and make what is shown there the same in every capture (fixed data, a fixed date, no random values, no animation), wait for its final state in the play function, or hide it with [`mask`](#mask).                                 |

To confirm a fix of an `unmatchedSelector` or `misspelledKey` warning, run the story again with `STORYCAP_STRICT=1`: any such warning left fails its test with the warning's text as the error. The other three never fail a story; confirm their fix by the warning no longer appearing.

What the checks of a capture that looks wrong look at, all read right before the first take and reported only once the capture has passed:

- `emptyRender` reads the DOM: nothing is visible when every element and text has no size, is hidden (`display: none`, `visibility: hidden`, `opacity: 0`, clipped by an ancestor without width or height, or outside the page to the top or left), or paints nothing (no text, image, `svg`, `canvas`, form control, background, border, outline, shadow or `::before`/`::after` content). Content in a portal counts, and so does a custom element or a shadow host with a size, since a closed shadow root cannot be read. The warning names the element the story renders into and how many elements it holds.
- `unloadedResource` lists the `<img>` elements that failed to load and the web fonts that failed, in any browser, and the images and fonts still loading, in Chromium only: those left after [`flakiness.network.timeout`](#flakinessnetworktimeout), or, with [`flakiness.network.enabled`](#flakinessnetworkenabled) off, those loading at the capture. A URL is shortened as in a capture record: on the page's own origin it is shown as its path, and its query keeps the names of its parameters but not their values (`/photo.png?token=…`). A CSS background image is not checked.
- `flakyCapture` compares the two captures that differed on a canvas in the page, as for a [failed capture](#when-a-capture-fails), and lists the regions where they differ, in CSS pixels from the top left of the capture, with the element there. The comparison runs also with [`diagnostics.failures`](#diagnosticsfailures) set to `false`, and writes nothing.

### Acting on a failed capture

A story whose capture fails leaves no image at its output path, and the image an earlier run left there is removed (a story with `skip: true` keeps it). Read the error, not the image.

| Error                   | Usual fix                                                                                                                                                                                                                                                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `StabilityTimeoutError` | Fix the image or font the error lists as still loading. If the story takes a while to settle, raise [`flakiness.timeout`](#flakinesstimeout), keeping it below the test runner's timeout. If it never settles (an endless animation or timer), set [`flakiness.metrics.enabled`](#flakinessmetricsenabled) to `false`. |

When the error is `MetricsTimeoutError`, `StabilityTimeoutError` or `RetakeExceededError`, it also ends with a summary of what kept the page from settling and the path of a report. [When a capture fails](#when-a-capture-fails) gives the fix for each finding.

### When a capture fails

These are the usual errors that fail a story, and the usual fix for each. Each message names the story and what to change.

| Error                                                                                                                       | Usual fix                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ``Invalid `screenshot.<name>` parameter in story …: expected …, got …``                                                     | Set the parameter, or the option when the message says ``Invalid `<name>` option``, to a value of the kind after "expected". It is a `TypeError` or a `RangeError`.                                                                                                                                                                                                                                                                                                                                                                                                                |
| `StabilityTimeoutError`                                                                                                     | The page did not settle within [`flakiness.timeout`](#flakinesstimeout) (12 s by default). Fix the URL of an image or font the message lists as still loading, or serve a response for it. If the story takes long to settle, raise `flakiness.timeout` and the test-runner's `--testTimeout` with it, keeping the limit below the timeout. If it never settles, as with an endless animation or timer, stop that in the story, or set [`flakiness.metrics.enabled`](#flakinessmetricsenabled) to `false` to rely on the retakes alone. The report below names what kept changing. |
| `MetricsTimeoutError`                                                                                                       | The page metrics kept changing for [`flakiness.metrics.retries`](#flakinessmetricsretries) readings. Stop what the report names, raise the count for a story that settles slowly, or set `flakiness.metrics.enabled` to `false` for one that never does.                                                                                                                                                                                                                                                                                                                           |
| `RetakeExceededError`                                                                                                       | No two consecutive captures matched in [`flakiness.retake.retries`](#flakinessretakeretries) captures. Compare the two frames of the report and make the regions where they differ the same in every capture, or hide them with [`mask`](#mask).                                                                                                                                                                                                                                                                                                                                   |
| `ScreenshotCheckError`                                                                                                      | A warning that [strict mode](#strict) turned into a failure. Fix it as in [Acting on a warning](#acting-on-a-warning).                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `page.evaluate: Target page, context or browser has been closed`, with `Jest worker encountered … child process exceptions` | Check that `postVisit` awaits `screenshot()` (see [Getting Started](#getting-started)). Without `await`, the capture still runs when the test-runner moves on and closes the page.                                                                                                                                                                                                                                                                                                                                                                                                 |

When a story fails because its page does not settle (`MetricsTimeoutError`, or `StabilityTimeoutError` from [`flakiness.timeout`](#flakinesstimeout)) or no two consecutive captures match (`RetakeExceededError`), storycap watches the page for one more second and records what kept it from settling. The error then ends with a one-line summary and the path of the full report:

```
MetricsTimeoutError: Page metrics of story "Timer" (example-feed--timer) did not settle in 1000 readings, ...
Diagnostics from watching the page for 1000 ms after the failure: 20 DOM changes: 20 × `li.feed-item` added to `#feed`; page metrics kept changing: Nodes +80, RecalcStyleCount +20, LayoutCount +20. Full report: "/path/to/project/__storycap_diagnostics__/failures/example-feed--timer/report.md"
```

The report is in `<diagnostics.dir>/failures/<story id>/`. It holds:

- `report.md`: the error, then what storycap saw, and what to try for each finding.
- `report.json`: the same data as `{ story, error: { name, message }, observation, retake }`. `observation` holds `duration`; `answered`, whether the page answered when the observation started (when it did not, it was not watched and the other fields are empty); `metrics`, the `Nodes`, `RecalcStyleCount` and `LayoutCount` page metrics at the start and the end of the observation; `mutations`, the elements added, removed or changed, grouped by element with a count; `animations`, the animations still running with their targets; `loading`, the images and web fonts still loading; `requests`, the requests in flight when the wait for the page to settle ended; and `errors`, what could not be observed. Elements are named by a CSS selector built from their id, `data-testid`, classes and position, with the start of their text.
- `frame-1.png` and `frame-2.png`, for a `RetakeExceededError`: the last two captures, which differ. `retake.comparison.regions` lists where they differ, in CSS pixels from the top left of the capture, with the elements there. The extension follows the screenshot's format.

| Finding                                | Usual fix                                                                                                                                                                                                                                                 |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Running animations                     | Stop the animation in the story, or hide its target with [`mask`](#mask) or [`remove`](#remove). The ones listed survived the built-in hook that ends CSS animations: Web Animations, animations in a shadow root, or an inline `!important` declaration. |
| DOM changes                            | Find what keeps changing the element (a timer, a clock, polling) and stop it in the story: mock it, or wait for its final state in the play function. Or hide the element with `mask`.                                                                    |
| Images, fonts and requests             | Serve a response for the URL, fix it, or mock the request in the story.                                                                                                                                                                                   |
| Regions where the last captures differ | Make what the elements there show the same in every capture (fixed data, a fixed date, no random values), or hide them with `mask`.                                                                                                                       |
| Page metrics changed, nothing else     | Something changes style or layout without changing the DOM or running an animation, such as a script that edits style sheet rules. Look for timers and `requestAnimationFrame` loops in the story.                                                        |

When `screenshot()` runs for a story, the report an earlier run wrote for it is removed, so a story that captures, fails in its play function, is skipped, or fails parameter validation leaves none. A report stays only for a story whose capture failed in the latest run, or that did not reach `screenshot()` in it: one that was deleted, renamed or filtered out of the run. A story that captures is not watched and spends no extra time. Page metrics and requests are read only in Chromium. Set [`diagnostics.failures`](#diagnosticsfailures) to `false` to fail as before, without watching the page. In CI, keep the diagnostics directory as an artifact to read the reports after the run (see [From a failed CI run](#from-a-failed-ci-run)).

### Comparing two runs

Some flakes appear only in CI, and only sometimes: a web font arrives late on one run, a request answers slowly, data comes back in another order. Capturing the story again locally does not reproduce a first load, and the run that produced the odd image is gone by the time someone looks at it. With [`diagnostics.records`](#diagnosticsrecords) on, or `STORYCAP_RECORDS=1` set for the run, storycap writes a record of every story it runs for, passing or failing, to `<diagnostics.dir>/records/<story id>.json`. The record of the odd run can then be compared with that of a normal run.

To investigate a CI flake after the fact, keep records on in CI and upload the diagnostics directory as an artifact on every run, passing or failing, as in the [workflow above](#from-a-failed-ci-run): only a run that kept its records can be compared. Records are not written next to the screenshots, since reg-suit copies only the image files of its actual directory to its storage.

A record holds, in this order:

- `story`: the story's `id`, `title` and `name`.
- `status`: `captured`; `failed`, with `error` naming the error, such as `StabilityTimeoutError`; `skipped`, for the [`skip`](#skip) parameter; or `testFailed`, for a story whose play function failed before the capture and was not captured (see [`captureFailed`](#capturefailed)).
- `captures`: the screenshots taken. A page that matches at the first retake takes 2; each retake that does not match adds one.
- `page`: the page right after the capture, or after the failure for a story that failed; `null` for a skipped story, or when the page did not answer within a second. `images` lists the `<img>` elements as `loaded`, `loading` or `broken` with their natural size; `fonts`, the web fonts of the document with their status (`loaded`, `loading`, `error`, or `unloaded` for one no text uses); `requests`, the requests other than scripts that the page finished since the previous story's record, with their HTTP status (0 when the browser does not expose it), and those still in flight when the wait for the page to settle ended (`inFlight`); `requestsCut`, whether the browser dropped some of them (see below); `text`, the visible text, one line per entry with whitespace collapsed (the first 1000 lines, each cut at 500 characters), and `textLineCount`, the number of lines before the cut.
- `run`: what differs between two runs of the same code: `startedAt`, `duration`, the milliseconds spent in each wait (`stable` for the page to settle, `delay`, `loadingResources` for the images and fonts still loading after the delay, `captures` from the first screenshot to the last), when each finished request started relative to the call of `screenshot()` (negative while the story rendered) and how long it took, and the error message.

Everything outside `run` stays the same between two runs that rendered the story the same way. URLs of the page's own origin are written without it, so a different port does not show as a difference, and every URL keeps the names of its query parameters but not their values (`/api/items?page=…&token=…`), which may be keys or cache busters, nor a user name and password in it; a query part without a value becomes `…`, and the error message under `run` gets the same treatment for the URLs it quotes. A record still holds the visible text of the story, so give the artifact no wider access than the screenshots. `screenshot()` removes the story's record from an earlier run when it starts for the story. A story that `screenshot()` is not called for, such as one that no longer runs, keeps its old record. Compare the directories of two runs rather than one directory over time.

Compare two runs of the same commit, such as the flaky run and a re-run of the same job: the code is the same, so every difference in the records is non-determinism. Comparing with the run that produced reg-suit's expected image also works, as long as that run's artifact still exists. With the diagnostics directory of each run downloaded into `flaky/` and `rerun/`, here the artifacts that the [workflow above](#from-a-failed-ci-run) kept for the first attempt of a run and for its re-run. Download the flaky attempt's artifact before re-running the job, since a re-run can delete the artifacts of the earlier attempt.

```bash
# Before re-running the failed job
gh run download <run-id> --name storycap-diagnostics-1 --dir flaky
# After the re-run
gh run download <run-id> --name storycap-diagnostics-2 --dir rerun

# The stories that rendered differently
cd flaky/records && find . -name '*.json' | while read -r file; do
  cmp -s <(jq 'del(.run)' "$file") <(jq 'del(.run)' "../../rerun/records/$file") || echo "$file"
done

# What differed for one of them; a plain `diff` of the two files adds the times at the end
diff <(jq 'del(.run)' flaky/records/example-page--logged-in.json) \
  <(jq 'del(.run)' rerun/records/example-page--logged-in.json)
```

A web font that failed to load in one of the runs shows as:

```diff
         "family": "Inter",
         "style": "normal",
         "weight": "400",
-        "status": "loaded"
+        "status": "error"
```

Records cost each story a few milliseconds to read the page after its capture, and one file. The test-runner renders the stories of a test file into one page, so a resource that an earlier story of the file already loaded may come from the browser's cache and not be listed again. The first record of a page raises its Resource Timing buffer from 250 to 10000 entries. The first story renders before that, so when the page loaded 250 resources or more by then, scripts included, its record has `requestsCut: true` and its list of requests may differ between runs; so does a later record whose requests filled even the larger buffer. A record reads the page for up to a second after a failure, which counts toward the test-runner's `--testTimeout`.

## CHANGELOG

See [CHANGELOG.md](./CHANGELOG.md).

## License

[MIT © reg-viz](../../LICENSE)

![reg-viz](https://raw.githubusercontent.com/reg-viz/artwork/master/repository/footer.png)

[storycap]: https://github.com/reg-viz/storycap
[storybook-test-runner]: https://github.com/storybookjs/test-runner
[cdp]: https://chromedevtools.github.io/devtools-protocol/
[playwright-screenshot]: https://playwright.dev/docs/api/class-page#page-screenshot
