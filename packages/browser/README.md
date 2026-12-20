<h1 align="center">@storycap-testrun/browser</h1>
<p align="center">
    <a href="https://github.com/reg-viz/storycap-testrun/actions/workflows/ci.yaml?query=branch%3Amain"><img alt="GitHub Actions Workflow Status" src="https://img.shields.io/github/actions/workflow/status/reg-viz/storycap-testrun/ci.yaml?branch=main&style=flat-square&logo=GitHub%20Actions&logoColor=white"></a>
    <a href="https://www.npmjs.com/package/@storycap-testrun/browser"><img alt="NPM Version" src="https://img.shields.io/npm/v/%40storycap-testrun%2Fbrowser?style=flat-square&logo=white"></a>
    <a href="https://github.com/reg-viz/storycap-testrun/blob/main/LICENSE"><img src="https://img.shields.io/github/license/reg-viz/storycap-testrun?label=license&style=flat-square" alt="MIT LICENSE" /></a>
</p>
<p align="center">Screenshot capture for Storybook addon-vitest - Provides stable visual testing functionality and Vitest plugin for Storybook stories running in browser environments.</p>

---

**@storycap-testrun/browser** brings reliable visual testing to [`@storybook/addon-vitest`][storybook-addon-vitest] with the same stability approach as [storycap][storycap], optimized for Vitest browser environments :camera:

## Why `@storycap-testrun/browser`?

[`@storybook/addon-vitest`][storybook-addon-vitest] enables running Storybook tests directly in the browser environment. While the underlying `@vitest/browser` provides basic screenshot functionality, it lacks the specialized features needed for reliable visual regression testing:

**Limited visual testing capabilities:**

- Basic screenshot API without stability detection
- No automatic waiting for rendering completion
- Fixed file paths with limited configuration options
- No built-in handling for dynamic content or animations
- Missing retry mechanisms for flaky captures

`@storycap-testrun/browser` enhances the basic functionality with production-ready features:

**Stability and reliability:**

- **Intelligent waiting**: Automatically detects when rendering is truly complete using CDP metrics and in-flight requests, and until a smooth scroll that a play function started has ended
- **Hash verification**: Ensures screenshot consistency through multiple capture comparison
- **Flaky prevention**: Built-in masking and removal for dynamic content

**Developer experience:**

- **Flexible file management**: Full control over screenshot paths and naming conventions
- **Story-level configuration**: Per-story parameters for skip, delay, mask, remove, and viewport
- **Vitest plugin**: Seamless integration with Vitest's configuration and lifecycle

**Performance optimizations:**

- **Metrics monitoring**: Uses Chrome DevTools Protocol for efficient stability detection (Chromium)
- **Smart retries**: Configurable retry logic that minimizes unnecessary captures
- **Browser-native execution**: Screenshots captured directly in the test environment without external automation

This makes it ideal for teams who need more than basic screenshots - providing the reliability and flexibility required for production visual regression testing workflows.

### Features

- High stability checks for rendering content
- Accurate waiting for Play Function
- Customization before and after screenshot capture using [Hooks](#hooks-and-customization)
- Masking of unstable elements
- Removal of unstable elements
- Skipping of unstable elements
- Easy setup with Vitest plugin
- Integration with Storybook addon-vitest

### Requirements

- Vitest browser mode with Playwright provider
- `@storybook/addon-vitest` setup
- `api.allowWrite` and `api.allowExec` set to `true` in the Vitest project config (`browser.api.allowWrite` and `browser.api.allowExec` on Vitest 4)
  - Storybook 9.1.21, 10.6.2, 11.0.0-alpha.6 and later turn both off by default ([GHSA-px85-f4q5-jh77](https://github.com/storybookjs/storybook/security/advisories/GHSA-px85-f4q5-jh77)), and Vitest refuses the CDP session that the stability metrics use without both. Without them every capture fails with `Cannot use CDP because browser API write or exec operations are disabled`.
  - With both on, anything that can connect to the Vitest browser server can write files and use CDP. Keep that server on localhost (do not point `api.host`, `browser.api.host` on Vitest 4, or Vite's `server.host` at a network address), and set the two flags only on the projects that use storycap, not in the root config. Setting them explicitly also overrides Vitest's own default, which turns both off when `api.host` (`browser.api.host` on Vitest 4) exposes the server to the network.

### Limitations

- **Metrics monitoring and the wait for in-flight requests limited to Chromium browsers**
  - Full stability checks work only with Chromium-based browsers (Chrome, Edge, etc.)
  - **Fallback**: Other browsers use hash verification only (still effective, but slower), together with the wait for `<img>` elements and web fonts still loading, which reads the page and runs in every browser
- **Browser environment constraints**
  - Limited to capabilities available in browser context.
- **Incompatible with `browser.ui`**
  - The Vitest UI keeps mutating the page, so the CDP metrics never settle and every capture ends in `MetricsTimeoutError`. `browser.ui` is already off whenever `headless: true` is set.
- **Incompatible with `sequence.concurrent`**
  - The stories of one file render into one shared page, so concurrent tests would all capture whichever story rendered last. `screenshot()` fails a test that runs concurrently instead. Leave `sequence.concurrent` off for the project that runs the stories (Vitest 4 reads it only from the root config) and do not pass `--sequence.concurrent`.
- **Firefox and WebKit are checked by image size only**
  - CI runs one example in Firefox and WebKit as well as Chromium, and checks that every test passes and that each image has the same dimensions as Chromium's. Pixels are not compared, since font rendering differs between browsers; the visual regression test of the examples uses Chromium only.

## Installation

Install via npm:

```bash
$ npm install --save-dev @storycap-testrun/browser
```

## Getting Started

Please set up [`@storybook/addon-vitest`][storybook-addon-vitest] beforehand.

### 1. Configure Vitest

Add the storycap plugin to your `vitest.config.js`:

```javascript
import path from 'node:path';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import storycap from '@storycap-testrun/browser/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig, defineProject } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      defineProject({
        plugins: [
          storybookTest({
            configDir: '.storybook',
            storybookScript: 'storybook --ci',
          }),
          storycap({
            viewport: {
              width: 1280,
              height: 720,
            },
          }),
        ],
        test: {
          name: 'storybook',
          // Required with Storybook 9.1.21, 10.6.2, 11.0.0-alpha.6 and later.
          // On Vitest 4, set it under `browser` instead (`browser.api`).
          // Keep `api.host` unset (localhost only), see Requirements.
          api: { allowWrite: true, allowExec: true },
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            instances: [{ browser: 'chromium' }],
          },
          setupFiles: ['./.storybook/vitest.setup.ts'],
        },
      }),
    ],
  },
});
```

### 2. Setup Screenshot Capture

Create `.storybook/vitest.setup.ts`:

```typescript
import { screenshot } from '@storycap-testrun/browser';
import { afterEach, beforeEach } from 'vitest';
import { page } from 'vitest/browser';

// Sizes the iframe while the test body runs. The captured image uses the
// storycap plugin's viewport option instead (see `storybookViewport`).
beforeEach(async () => {
  await page.viewport(1280, 720);
});

afterEach(async (context) => {
  await screenshot(page, context);
});
```

**Storybook 9 and 10.0 to 10.2**

These versions do not apply your project annotations (`.storybook/preview`) to the tests themselves, so add a `setProjectAnnotations` call to the setup file:

```typescript
import { setProjectAnnotations } from '@storybook/react-vite'; // Adjust for your framework
import * as projectAnnotations from './preview';

setProjectAnnotations([projectAnnotations]);
```

Leave it out on Storybook 10.3 and later: `@storybook/addon-vitest` applies the annotations itself, and on Storybook 11 the call fails every test file with `SB_ADDON_VITEST_0002`.

**`beforeEach` with `page.viewport()`**

`page.viewport()` sizes the Vitest iframe while your test body runs, so it is what play functions and interaction assertions see. It does not decide the screenshot dimensions: immediately before capturing, storycap lays the story out at the plugin's `viewport` size, and the image is taken at that size. To capture a story at the viewport Storybook sets for it instead, see [`storybookViewport`](#storybookviewport); with that option, the frame size at the end of the test body decides the image size of such a story.

Set it when a play function depends on the viewport. Otherwise the captured image size is controlled by the plugin's `viewport` option, or the Storybook viewport with `storybookViewport`, optionally overridden per story with the [`viewport` parameter](#viewport-1).

**`afterEach` with `screenshot()`**

- **Post-story state**: Captures the final state after all story rendering and play functions complete
- **Test isolation**: Each story gets its own screenshot without interference from previous tests
- **Automatic execution**: No need to manually call screenshot in every story file

Await `screenshot()`, or return its promise from the hook. Without either, the test ends before the capture does, the next story renders while it captures, and the image is missing or shows another story. `screenshot()` fails such a test with an error that says so.

`screenshot()` also needs the `storycap()` plugin from [step 1](#1-configure-vitest) in the same Vitest project, since the plugin provides the browser commands it calls. Without it, `screenshot()` fails with an error that says to add the plugin.

### 3. Run Tests

```bash
$ vitest run --project=storybook
```

By default, the screenshot images are saved in the `__screenshots__` directory.

When a capture starts, the image an earlier run left at its output path is removed. Each capture is then written to a temporary file in the same directory (`.storycap-<random>.tmp`) and moved to the output path only after it passes the retake check (see [`flakiness.retake.retries`](#flakinessretakeretries)). A story whose capture fails leaves no image at its output path: when its parameters are invalid or a [strict mode](#strict) check fails, its page does not settle within [`flakiness.timeout`](#flakinesstimeout) (`StabilityTimeoutError`), no two consecutive captures match (`RetakeExceededError`), a capture or a hook before it fails, or the Vitest hook calling `screenshot` times out. A visual regression tool such as reg-suit then reports the story as deleted rather than comparing an unverified or outdated image. A timeout that comes after the check passed, while the verified image is being moved, still leaves that image at the output path. A story that is not captured because its test already failed (see [`captureFailed`](#capturefailed)) leaves no image either, while a story skipped with [`skip`](#skip) keeps the image from an earlier run. A `postCapture` or `teardown` hook that throws fails the story after its verified image has been saved, and that image stays. A temporary file the page could not remove, such as after a timeout in the last story of a test file, stays until Vitest closes or its process exits.

### TypeScript Setup

By importing types and merging them for the framework you use, you can enable type checking for parameters specified in each Story.

```typescript
import type { ScreenshotParameters } from '@storycap-testrun/browser';

// Replace it with the framework you are using.
declare module '@storybook/react' {
  interface Parameters {
    screenshot?: ScreenshotParameters;
  }
}

// For other frameworks, replace with your framework's module name
```

## API

### `screenshot(page, context, options)`

- `page: BrowserPage`
  - The page instance from `vitest/browser`.
- `context: TestContext`
  - The test context from Vitest passed in setup hooks.
- `options: BrowserScreenshotOptions`
  - See [Options Section](#options).
- Returns: `Promise<void>`

## Vitest Plugin

### `storycap(options)`

The Vitest plugin that integrates screenshot functionality with Vitest's browser mode.

**What the plugin does:**

- **File output management**: Handles screenshot file naming and directory structure
- **Test context integration**: Provides story metadata to the screenshot function
- **Build-time configuration**: Sets up screenshot options during Vitest configuration
- **Vitest compatibility**: Ensures proper integration with Vitest's browser test lifecycle

**Why you need it:**
The plugin bridges Vitest's test execution with screenshot capture, providing the necessary context and configuration that the standalone `screenshot()` function needs to work properly in a Vitest environment.

#### Plugin Options

```typescript
type VitestStorycapPluginOptions = {
  diagnostics?: { dir?: string; failures?: boolean; records?: boolean };
  output?: ScreenshotOutputOptions<BrowserScreenshotContext>;
  viewport?: { width: number; height: number };
  storybookViewport?: boolean;
};
```

##### `viewport`

**Type:** `{ width: number; height: number }`
**Default:** Uses the Playwright context viewport (typically 1280x720)

Sets the viewport dimensions for screenshot capture. This ensures screenshots are captured at the specified dimensions regardless of Vitest's internal iframe scaling.

```javascript
storycap({
  viewport: { width: 1280, height: 720 },
});
```

While a screenshot is taken, the Playwright context is resized to this size, so hooks that run during the capture see the resized page. The resize is skipped when the context viewport already matches, which you can arrange through the provider:

```javascript
browser: {
  provider: playwright({
    contextOptions: { viewport: { width: 1280, height: 720 } },
  }),
  instances: [{ browser: 'chromium' }],
}
```

> [!NOTE]
> `page.viewport()` from `vitest/browser` does not change this size. It sizes the Vitest iframe during the test body only. With [`storybookViewport`](#storybookviewport), the frame size of a story that has a Storybook viewport is used instead.

> [!TIP]
> Individual stories can override these dimensions with the per-story [`viewport` parameter](#viewport-1).

> [!WARNING]
> When the Playwright context has no viewport of its own — `contextOptions: { viewport: null }` — the resize is one-way: Playwright cannot turn viewport emulation back off, so the page keeps this size for the rest of the run. Give the context a viewport as above to avoid it.

##### `storybookViewport`

**Type:** `boolean`  
**Default:** `false`

Captures a story at the viewport Storybook renders it in, for stories that set one. `@storybook/addon-vitest` sizes the frame to that viewport before the story runs, and without this option storycap resizes it to the plugin's `viewport` before the capture, so the image shows a layout at one size with values that the story read at another, such as `window.innerWidth`.

```javascript
storycap({
  viewport: { width: 1280, height: 720 },
  storybookViewport: true,
});
```

```javascript
// "Small mobile": captured at 320x568
export const Mobile = {
  globals: { viewport: { value: 'mobile1', isRotated: false } },
};
```

A story has a Storybook viewport when `@storybook/addon-vitest` applies one to it: the `viewport` global (`globals.viewport.value`), or else `parameters.viewport.defaultViewport` on Storybook 9 and 10, unless `parameters.viewport.disable` is set. The image takes the size of the frame addon-vitest set. A viewport that addon-vitest does not apply, such as a name it does not know, leaves the frame at its 1200x900 default, and the story is captured at the plugin's `viewport`; so is a story whose viewport is exactly 1200x900. The frame is read as `screenshot()` starts, so in a story that has a Storybook viewport, a `page.viewport()` call in its play function decides the image size too.

`@storybook/addon-vitest` does not apply `isRotated`: it sizes the frame from the width and height the viewport defines, so `globals: { viewport: { value: 'mobile1', isRotated: true } }` gives a 320x568 image, not 568x320. To capture it in landscape, set the width and height with the story's [`viewport` parameter](#viewport-1) (`parameters.screenshot.viewport`), which takes precedence; the story still runs in the portrait frame. To run the story in landscape too, define a landscape viewport in `parameters.viewport.options` and select it with the `viewport` global.

> [!WARNING]
> The same one-way caveat as the plugin's `viewport` option applies: when the Playwright context has no viewport of its own (`contextOptions: { viewport: null }`), the first story captured at a Storybook viewport turns on viewport emulation, and the page keeps that size for the rest of the run, so later stories without a viewport option of their own are captured at it. Set the plugin's `viewport`, or give the context a viewport, to avoid it.

The size is chosen in this order:

1. The story's [`viewport` parameter](#viewport-1). A dimension it leaves out comes from the next step.
2. The Storybook viewport.
3. The plugin's `viewport` option, then the Playwright context viewport.

A `defaultViewport` set in `.storybook/preview` applies to every story, so turning this option on changes the images of all of them.

##### `output.dir`

**Type:** `string`  
**Default:** `path.join(process.cwd(), '__screenshots__')`

Specifies the root directory for saving screenshot images.

The default follows the directory Vitest is run from, not the project root. When the two differ, for example with `vitest --root packages/web` or with a root config whose `projects` lists `packages/web/vitest.config.ts`, the run prints a warning once per project: every project run from that directory writes into the same `__screenshots__` folder, so their images can overwrite each other. Set `output.dir` to choose the folder, such as one next to the project's Vitest config; setting it also silences the warning.

##### `output.file`

**Type:** `string | ((context: BrowserScreenshotContext) => string)`  
**Default:** `path.join('[file]', '[name].png')`

Specifies the file name for the screenshot image of each Story.

The file's extension, in any case, selects the image format:

| Extension       | Format                                   |
| --------------- | ---------------------------------------- |
| `.png`          | PNG                                      |
| `.jpg`, `.jpeg` | JPEG                                     |
| `.webp`         | Lossless WebP (Playwright 1.62 or later) |

Any other extension, or none, still writes PNG data, and the run prints a warning naming the first such file.

> [!WARNING]
> With Playwright 1.61 or earlier, a `.webp` file name makes the screenshot fail with `type: expected one of (png|jpeg)`. Earlier releases of this package wrote PNG data under such a name, so upgrade Playwright or rename the files when you update.

When specifying a `string`, the following templates can be used:

- `[id]`: Story ID
- `[name]`: Story's export name (`Primary` for `export const Primary`). In the test of a CSF Next `.test()` child, the export name and the test name joined by `/` (`Primary/reaches state A` for `Primary.test('reaches state A', …)`), so the default writes each child to its own file in a folder named after the story, and `Primary.png` shows the story without any child's steps
- `[displayName]`: Story's display name, as Storybook names the test: the `name` the story sets as a string literal, otherwise the name Storybook derives from the export name (`My Story` for `export const MyStory`). `/`, `\`, `<`, `>`, `:`, `"`, `|`, `?`, `*` and control characters are replaced by `_`, so `name: 'Forms/Login'` becomes `Forms_Login`, and a name of `.` or `..` becomes `_` or `__`. A story with `.test()` children has the story's display name in every test, so a template that holds neither `[name]` nor `[testName]` writes all of them to one file
- `[testName]`: Name of the CSF Next `.test()` child the test runs, with the same characters replaced as in `[displayName]` (`reaches/state B` becomes `reaches_state B`). Empty for a story without children, and for the story's own test in a story with children
- `[file]`: Test file path, relative to the project root and with its full name, `.stories.*` included: the default writes the story `Primary` in `src/Button.stories.tsx` to `src/Button.stories.tsx/Primary.png`. To drop `.stories.tsx`, pass a function as in the example below

Any other name in square brackets, such as `[title]`, makes the story fail with an error that lists the placeholders above. Only the string you pass is checked: brackets inside a value, such as a story file under `app/[slug]/`, do not raise this error. To write brackets literally, pass a function.

The file name is joined to `output.dir`, so an absolute path, such as one a function returns, is nested under `output.dir` rather than used as it is: `/tmp/Primary.png` is written to `<output.dir>/tmp/Primary.png`. A file name that resolves outside `output.dir` makes the story fail with an error. A `..` segment in the template, or in a value, moves it out: a story file outside the project root gives `[file]` a leading `../`. A Windows path with a drive letter, such as `C:\tmp\Primary.png`, cannot be nested and fails the same way.

When specifying a function, you can access the context object, which has the same fields (`id`, `name`, `displayName`, `testName` and `file`):

```typescript
storycap({
  output: {
    file: (context) =>
      path.join(context.file.replace('.stories.js', ''), `${context.name}.png`),
  },
});
```

Stories that resolve to the same file overwrite each other's image, and their tests still pass. The run prints a warning when a story writes to the file of another story, or of the same story in another project or browser instance, from earlier in the run. A test that writes its own file again, as on a `--retry`, is not warned about.

For a flat layout, with every file in one folder, name the files by `[id]`, which is unique to each story: `file: '[id].png'`. A story's `.test()` children share its ID, so when stories have children, add `[testName]` for them as well:

```typescript
storycap({
  output: {
    file: (context) =>
      context.testName === ''
        ? `${context.id}.png`
        : `${context.id}--${context.testName}.png`,
  },
});
```

`output.file` has no placeholder for the project or the browser instance, so projects that capture the same stories need an `output.dir` each. The browser instances of one project share its storycap plugin and its `output.dir`: to capture the same stories in several instances, put each instance in a project of its own, with its own `output.dir`. Runs split across machines, as with `--shard`, are not compared with each other: a file that two machines write is not detected. Paths are compared as written, so two names that differ only in case, which are one file on a case-insensitive file system, are not detected either.

##### `diagnostics.dir`

**Type:** `string`  
**Default:** `path.resolve('__storycap_diagnostics__')`

The directory for what storycap writes besides screenshots, such as the [list of warnings](#for-coding-agents). A relative path is resolved against the current working directory. Keep it outside `output.dir`, since tools such as reg-suit compare every image in that directory.

##### `diagnostics.failures`

**Type:** `boolean`
**Default:** `true`

Records why a capture failed when its page does not settle or its retakes never match: storycap watches the page for one second after the failure, writes what it saw under `<diagnostics.dir>/failures/`, and adds a summary and the path to the error (see [When a capture fails](#when-a-capture-fails)). It also removes a story's report from an earlier run when `screenshot()` runs for the story. Set it to `false` to write nothing and fail with the error alone.

The watching comes after the failure, so a `StabilityTimeoutError` arrives up to about a second after the [`flakiness.timeout`](#flakinesstimeout) limit, plus the time to write the files. storycap fits it into what is left of `hookTimeout`, keeping half a second of it for the rest of the hook: with little time left it watches for less, and with under a second left it records nothing and says so after the error, which is otherwise unchanged. The default limit, 80% of `hookTimeout`, leaves room for the full second from a `hookTimeout` of about 10 s. If you set `flakiness.timeout` close to `hookTimeout`, leave about two seconds between them to get a report.

##### `diagnostics.records`

**Type:** `boolean`
**Default:** `false`

Writes a record of every story `screenshot()` runs for, passing or failing, to `<diagnostics.dir>/records/`, to compare two runs and find what differed: the story's text, the images, fonts and requests it loaded, the time spent in each wait and the number of screenshots taken (see [Comparing two runs](#comparing-two-runs)). With it off, nothing is written. The `STORYCAP_RECORDS` environment variable wins over this option: `STORYCAP_RECORDS=1` turns records on for a run without editing the config, and `0`, `false` or an empty value turns them off.

## Options

Options that can be specified as the third argument in the `screenshot` function.

### `captureFailed`

**Type:** `boolean`  
**Default:** `false`

By default, a story whose test already failed when `screenshot()` runs in `afterEach` is not captured: its play function threw, an assertion failed (`expect.soft` included), or the test timed out. The image would show a broken state, which should not become a baseline, and the failure already shows in the test result. Set it to `true` to capture such a story anyway, for example to see the broken state while debugging.

With `--retry`, `afterEach` runs after every attempt and sees only that attempt's result, so a story that passes on a retry is captured from the attempt that passed. With `captureFailed: true`, every attempt writes the same file, and the last attempt's image is kept.

A story that is not captured writes no file, and `screenshot()` removes the image an earlier run left at its path, so a visual regression tool reports it as deleted rather than comparing that image as this run's result. A story with `skip: true` keeps that image.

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

Requests are tracked from the start of each capture, after the story has rendered, so a request the story started before that is not seen. Images in the page that are still loading are waited for anyway, except `loading="lazy"` ones, and so are web fonts still loading; a CSS background image or a fetch that started before the capture is not. Before the screenshot (after [`delay`](#delay), before the preCapture hooks), images and web fonts still loading are waited for again, within what is left of the timeout and of [`flakiness.timeout`](#flakinesstimeout), so that an element that mounts after the wait has ended, like one shown by a timer, is not captured with its image missing or its text in the fallback font. Content that appears only after the screenshot is taken is not waited for; use the [`delay`](#delay) parameter for it.

The wait for requests works only in Chromium; in other browsers it is skipped without a warning. The check for `<img>` elements and web fonts still loading, before the screenshot, reads the page and runs in every browser: in Firefox and WebKit it is the only wait for them, and it holds the capture for at most [`flakiness.network.timeout`](#flakinessnetworktimeout).

### `flakiness.network.quietPeriod`

**Type:** `number`  
**Default:** `500`

Milliseconds without a request starting or finishing after which pending fetch and XHR requests no longer hold the capture.

### `flakiness.network.timeout`

**Type:** `number`  
**Default:** `10000`

The longest the capture waits for requests, in milliseconds. When it passes, the screenshot is taken anyway, and a warning lists the requests still in flight. Requests that never finish, like an image whose server never answers, make every capture of that story wait this long; turn the wait off for that story with the [`flakiness`](#flakiness) parameter. The images and fonts still loading at the capture are then listed in an `unloadedResource` warning; turn it off for that story with [`checks`](#checks) (`checks: { unloadedResource: false }`).

Keep it well below the test framework's timeout, since the capture also spends time on metrics monitoring, retakes and hooks: Vitest's browser-mode hook timeout defaults to 30 s. The whole wait, this one included, is also bounded by [`flakiness.timeout`](#flakinesstimeout): when it passes first, the story fails instead of being captured with a warning.

### `flakiness.network.minimumWait`

**Type:** `boolean`  
**Default:** `true`

Before the checks start, every capture waits until no request has finished for 500 ms, so it takes at least 500 ms. Set this to `false` to skip that wait when the wait for in-flight requests runs (Chromium with `flakiness.network.enabled`); elsewhere it is kept, because it is then the only wait for the network.

> [!WARNING]
> Skipping it makes captures faster but can change images that are correct today. Requests are tracked only from the start of the capture, so this wait is what covers the requests the story started while rendering. Without it, a story is captured before its content appears when that content waits for a fetch or a CSS background image the story started before the capture, or for a timer within those 500 ms. An `<img>` still loading (except `loading="lazy"` ones) and a web font still loading are waited for either way.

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
**Default:** 80% of Vitest's [`hookTimeout`](https://vitest.dev/config/hooktimeout) (24000 with the browser-mode default of 30000)

The time limit in milliseconds for the wait for the page to settle before the screenshot: the page load, the wait for in-flight requests ([`flakiness.network`](#flakinessnetworkenabled)), metrics monitoring, the wait for scrolling to end (up to 3 s, after which the capture goes on), and the check for images and fonts still loading before the preCapture hooks. The [`delay`](#delay) parameter and the retakes ([`flakiness.retake`](#flakinessretakeenabled)) come after it and do not count against it. A story that has not settled by then fails with a `StabilityTimeoutError` that names the story, the limit and where it was set, the images and fonts still loading, and the options that change it, rather than with Vitest's `Hook timed out` error, which names neither the story nor what to change.

The default is read from the `hookTimeout` of the Vitest project when the capture runs, and leaves the rest of the hook's time to `delay`, the retakes and the hooks. When `hookTimeout` is `0`, which runs hooks without a limit, the default is 24000. A timeout passed to `afterEach` itself (`afterEach(fn, 60_000)`) cannot be read, so set this option to match it.

Must be a number above `0`. Raise it, keeping it below the hook timeout, for a story that takes long to settle. The wait for in-flight requests ends by itself after `flakiness.network.timeout` with a warning, so a request that never finishes reaches this limit only when `flakiness.network.timeout` is not below it.

### `hooks`

**Type:** `BrowserScreenshotHook[]`  
**Default:** `[]`

Hooks for interrupting processes before and after screenshot capture. Please specify an object that implements the following interface.

```typescript
export type BrowserScreenshotHook = {
  setup?: (
    page: BrowserPage,
    context: BrowserScreenshotContext,
  ) => Promise<void>;
  preCapture?: (
    page: BrowserPage,
    context: BrowserScreenshotContext,
  ) => Promise<void>;
  postCapture?: (
    page: BrowserPage,
    context: BrowserScreenshotContext,
    filepath: string,
  ) => Promise<void>;
  teardown?: (
    page: BrowserPage,
    context: BrowserScreenshotContext,
  ) => Promise<void>;
};
```

Each is executed in the following lifecycle:

| Method        | Description                                                             |
| :------------ | :---------------------------------------------------------------------- |
| `setup`       | Immediately after the `screenshot` function is executed                 |
| `preCapture`  | After stability checks are completed                                    |
| `postCapture` | After the screenshot is saved to `filepath`                             |
| `teardown`    | At the end of every capture, whether it succeeded, failed, or timed out |

`setup`, `preCapture`, and `postCapture` run in the order of `hooks`. `postCapture` runs only when the screenshot was saved, so undo changes to the page in `teardown` instead: the page goes on to the next story, and a change left there after a failed capture would appear in that story's screenshot. `teardown` runs in the reverse order of `hooks`, after the built-in hooks have removed their mask boxes and animation style, and every hook's `teardown` runs even when another one throws. It also runs when the capture failed before the hook's other methods ran, so it must do nothing when there is nothing to undo. When the Vitest hook calling `screenshot` times out, `teardown` runs right away, without waiting for a `setup` or `preCapture` still in flight, so a change such a method makes after that is not undone. A full-page screenshot being taken is stopped first: `teardown` waits, for up to a second, until it has put the scrolled page and its fixed elements back.

```typescript
const highlight: BrowserScreenshotHook = {
  async setup() {
    document.body.classList.add('screenshot');
  },
  async teardown() {
    document.body.classList.remove('screenshot');
  },
};
```

If the capture failed, its error is the one `screenshot` throws, and an error from `teardown` is logged with `console.error`. Otherwise an error from `teardown` makes `screenshot` throw it.

An error thrown by a hook in any phase reaches you wrapped in an `Error` that names the hook, the phase, and the story, such as `` `hooks[1].setup` threw in story "Primary" (example-button--primary): ... ``. The original error is its `cause`.

The built-in functions like Masking and Removal are implemented using Hooks.

See [Hooks and customization](#hooks-and-customization) for the order in which the phases run, how a hook reads the story's parameters, and how it reads the saved image.

### `image.fullPage`

**Type:** `boolean`  
**Default:** `true`

See [Page | Playwright][playwright-screenshot].

The image options are nested under `image`:

```typescript
await screenshot(page, context, {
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

### `layout`

**Type:** `boolean`  
**Default:** `false`

> [!WARNING]
> Experimental. Its behavior may change in a minor release, and whether it becomes the default in a later major release is not decided.

Lays the story out by its [`layout` parameter](https://storybook.js.org/docs/configure/story-layout) while it is captured, as Storybook's preview does. `@storybook/addon-vitest` renders stories without it, so by default a `centered` story is captured in the top-left corner, and stories have none of the `1rem` padding that Storybook's default `padded` layout adds.

```typescript
await screenshot(page, context, {
  layout: true,
});
```

| `layout` parameter         | Captured as                                               |
| :------------------------- | :-------------------------------------------------------- |
| `'centered'`               | Centered in the viewport, with a `1rem` padding around it |
| `'padded'`, or not set     | With a `1rem` padding                                     |
| `'fullscreen'`             | Unchanged                                                 |
| `'none'`, or another value | Unchanged, without the `8px` body margin Storybook shows  |

While the story is captured, `body` gets the `sb-show-main` and `sb-main-<layout>` classes that Storybook's preview sets, which turn on the layout CSS that `@storybook/addon-vitest` already puts on the page. The element the story renders into has no `#storybook-root` id, so storycap adds the rule that centers `#storybook-root` for it instead. Both are removed when the capture ends, whether it succeeded or not, so the test body and play functions still run without them. Turning it on changes the images of `centered` and `padded` stories, and of stories that set no `layout`.

### `strict`

**Type:** `boolean`  
**Default:** `false`

Fails a story on what is otherwise a [warning](#for-coding-agents): a `mask` or `remove` selector that matches no element, or a misspelled parameter name (`unmatchedSelector` and `misspelledKey`). The story's error carries the warning's text. The warnings about a capture that looks wrong (`emptyRender`, `unloadedResource` and `flakyCapture`) never fail a story, in strict mode either: they depend on timing or on what the story means to show, so failing on them would make the run itself flaky.

The `STORYCAP_STRICT` environment variable wins over this option: `0`, `false` or an empty value turns strict mode off, and any other value, such as `1`, turns it on. It lets you make one run strict without editing the config:

```bash
STORYCAP_STRICT=1 npx vitest run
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

A capture that passes but looks wrong also produces a warning, which never fails the story: see [Acting on a warning](#acting-on-a-warning). Turn a warning off for one story with [`checks`](#checks).

### `skip`

**Type:** `boolean`  
**Default:** `false`

Skips the screenshot capture. Useful in cases where you want to conduct tests with addon-vitest but disable screenshot capture.

### `delay`

**Type:** `number`  
**Default:** None

The delay in milliseconds before capturing the screenshot, `0` or more. Waits after completing the basic stability checks.

### `mask`

**Type:** `string | { selector: string; color?: string } | null`  
**Default:** None

Masks elements corresponding to the CSS selector with a rectangle. Useful for hiding elements that inevitably differ in content with each render. `color` defaults to `#ff00ff`, and takes any value the CSS `background` property accepts, such as a color or a gradient; any other value fails the story.

A `mask` without a selector, such as `''` or `{ color: '#00ff00' }`, fails the capture with a `TypeError`. Storybook replaces a string `mask` from the meta with a story's `mask` object instead of merging them, so an object that changes only `color` still needs its `selector`. Write `selector` in every `mask` object, the meta's included: the `ScreenshotParameters` type requires it even where Storybook would merge it in from an object `mask` on the meta. Set `mask: null` to turn off a mask from the meta.

### `remove`

**Type:** `string`
**Default:** None

Removes elements corresponding to the CSS selector.

### `fullPage`

**Type:** `boolean`
**Default:** `true`

Captures the full scrollable content when `true`. When `false`, captures only the viewport area. Can be set per-story to override the global [`image.fullPage`](#imagefullpage) option.

```typescript
export const ViewportOnly = {
  parameters: {
    screenshot: {
      fullPage: false,
    },
  },
};
```

> [!NOTE]
> When `fullPage` is `true` and content exceeds the viewport height or width, screenshots are captured by scrolling through the content and stitching the results. Elements with `position: fixed` or `position: sticky` are drawn once, where the screen shows them when the capture starts, as in Playwright's own full-page screenshot: a `bottom: 0` footer or a full-screen overlay stays on that screen rather than moving to the bottom of the image. When the story scrolled the page before the capture (in a play function, with `scrollIntoView` or through autofocus), that is the scrolled screen, so a `mask` on such an element covers it, and the page is scrolled back there after the capture. This holds for elements inside an open shadow root and for fixed `::before`, `::after` and `::backdrop` pseudo-elements, such as the backdrop of a modal `<dialog>`, which tints that screen only. A sticky element that is a scroll-state container (`container-type: scroll-state`) keeps its stuck or unstuck style from that screen, unless it or an ancestor has a `transform`, `filter` or similar, where it is drawn without the stuck style. Elements inside a closed shadow root cannot be reached and are drawn in every chunk.
>
> A full-page capture scrolls through the page, which starts the loads of `loading="lazy"` images below the first screen, and of content that renders only once it is on the screen (an `IntersectionObserver` that adds an image). They are not waited for, as the wait for images and fonts ran before the scrolling started, and Playwright's own full-page screenshot, which does not scroll, leaves them unloaded as well. A chunk taken while an image or web font in the part of the page it shows is still loading is reported by the [`unloadedResource` check](#checks), listing what was loading; to have the image in the capture, load it before the capture (`loading="eager"`, or wait for it in the play function or a `setup` hook).
>
> The mouse is held over the point of the page it was over when the capture starts (for example after `userEvent.hover` in a play function), so only the hovered element and its ancestors show their `:hover` style, as in Playwright's own full-page screenshot, instead of whatever the window shows at that position in each chunk. A chunk that does not show that point holds the mouse over the nearest element of the hovered chain that it shows at a point of its own, or moves it off the page when there is none; `mouseleave` handlers run for that move. An ancestor that its children cover completely, or leave only a strip thinner than a 17 by 17 grid over its visible area samples, has no point of its own that is found, so it can lose its `:hover` in such a chunk, unlike in Playwright's screenshot. Only the real mouse is followed: the synthetic events of Testing Library's `userEvent` and `fireEvent` hover nothing and are ignored. The position is read from the last `mousemove` the story's window saw, which is followed from when `@storycap-testrun/browser` is imported, so import it from the Vitest setup file.
>
> The image has the size and the content of Playwright's own full-page screenshot. That size can count content the window cannot scroll to, such as with `zoom` below 1 or a `transform` on `<html>`, a negative top margin, or a `<body>` that scrolls itself; that part of the image is drawn in the page's background color, as Playwright draws it. A right-to-left page is captured from its left edge. While the capture scrolls the window, `scroll` and `scrollend` events are stopped at the window before they reach the page's listeners (a capture-phase listener on `window` added before the capture still gets them) and the document's scroll snapping is turned off, so a page that snaps or scrolls itself back is captured as it is laid out, and a page that changes in a `scroll` listener (a header that shrinks once scrolled) is captured in its state before the capture scrolled it. Content that only a `scroll` listener draws, such as the rows of a list virtualized on the window or elements revealed once scrolled to, stays undrawn below the first screen, as in Playwright's own full-page screenshot. Changes made in other ways while the capture scrolls, such as by an `IntersectionObserver`, still happen and can show in the chunks taken after them. When such a change makes the page smaller (an observer that removes a header once the page is scrolled), the page is measured and captured again as it is then, in up to three captures in all, so the image shows the page after its reaction (without that header) and no warning reports it; if it gets smaller during each of them (the header comes back at the top), the screenshot fails with an error that says so.

### `omitBackground`

**Type:** `boolean`
**Default:** `false`

Hides the default white background and allows capturing screenshots with transparency. Can be set per-story to override the global default.

### `scale`

**Type:** `'css' | 'device'`
**Default:** `'device'`

The screenshot resolution scale. `'css'` produces screenshots at CSS pixel dimensions, while `'device'` produces screenshots at device pixel dimensions (which may be larger on high-DPI displays). Can be set per-story to override the global default.

### `viewport`

**Type:** `{ width?: number; height?: number }`
**Default:** None

Overrides the viewport the screenshot is captured at, for this story only. Both dimensions are optional — an omitted dimension falls back to the story's Storybook viewport with the [`storybookViewport`](#storybookviewport) plugin option, otherwise to the plugin's `viewport` option (or the Playwright context viewport when the plugin option is not set). Useful for stories such as dialogs that do not fit into the globally configured viewport.

Each dimension you set must be an integer from 1 to 10000000. Any other value fails that story with an error naming the story and the parameter. Later stories are not affected.

```typescript
export const TallDialog = {
  parameters: {
    screenshot: {
      // Keep the configured width, capture at 800px height
      viewport: { height: 800 },
    },
  },
};
```

The Playwright context is resized to the resolved viewport for the duration of the capture and restored afterwards, so other stories are not affected.

> [!WARNING]
> The same one-way caveat as the plugin's `viewport` option applies: when the Playwright context has no viewport of its own (`contextOptions: { viewport: null }`), enabling viewport emulation cannot be undone and the page keeps the overridden size for the rest of the run. Give the context a viewport to avoid it.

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

## Waiting for content before a capture

`screenshot()` captures a story once the page has settled: in Chromium, once rendering stops changing and the requests in flight finish (see [Order of a capture](#order-of-a-capture)). Content that a story shows later on its own schedule, such as the result of a slow fetch the story started while rendering or an update that a timer delays, can appear after the page has settled, and the story is then captured in its loading state. storycap has no parameter that waits for a condition (the [`delay`](#delay) parameter waits a fixed time): wait for the content in one of the places below, and the capture starts after the wait.

### One story: the play function

The play function runs in the test body, and the setup file's `afterEach` calls `screenshot()` only after the test body completes. A play function that waits for the content therefore holds the capture until the content appears:

```javascript
// UserList.stories.js
import { expect, waitFor, within } from 'storybook/test';

export const Loaded = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getByText('Alice')).toBeVisible(), {
      timeout: 5000,
    });
  },
};
```

`waitFor` gives up after 1000 ms by default, so pass a longer `timeout` for content that takes longer. When it gives up, the play function throws and the test fails, and the story is not captured unless [`captureFailed`](#capturefailed) is set.

### Every story: the setup file or a hook

To wait the same way in every story, wait in the setup file's `afterEach` before calling `screenshot()`. This one waits until no element on the page has `aria-busy="true"`:

```typescript
// .storybook/vitest.setup.ts
import { screenshot } from '@storycap-testrun/browser';
import { afterEach, vi } from 'vitest';
import { page } from 'vitest/browser';

afterEach(async (context) => {
  await vi.waitUntil(
    () => document.querySelector('[aria-busy="true"]') == null,
    { timeout: 5000 },
  );
  await screenshot(page, context);
});
```

`vi.waitUntil` throws when the timeout passes (1000 ms by default), which fails the test before `screenshot()` runs. The wait runs for every story, those with the [`skip`](#skip) parameter included, so a story that shows its loading state on purpose fails after the timeout. Leave such stories out by reading `context.story.parameters`, as in [Reading story parameters in a hook](#reading-story-parameters-in-a-hook).

The same wait also works in the `preCapture` or `setup` of a [hook](#hooks) passed to `screenshot()`. Nothing waits for the page after `preCapture`, so an image inside content that appears during a wait there can be captured still loading; a wait in `setup` is followed by the wait for the page to settle. See [Hooks and customization](#hooks-and-customization) for when each phase runs.

### Images and fonts

Images in the page (except `loading="lazy"` ones) and web fonts that are still loading are waited for by default in every browser, so they need no wait of your own. In Chromium they are checked before the [`delay`](#delay) parameter and once more after it, right before the `preCapture` hooks; in other browsers, besides the wait for the page to load, only after it (see [`flakiness.network.enabled`](#flakinessnetworkenabled)). An image that a timer adds to the page after that last check is not waited for: set `delay` long enough for the timer to add it, so that the last check sees the image and waits for it, or wait for the image to load in the play function, the setup file's `afterEach`, or a `setup` hook.

## Hooks and customization

[Hooks](#hooks) change the page around a capture. This section covers when each phase runs, how a hook gets at the story, and what `postCapture` can do with the saved image.

### Order of a capture

`screenshot()` captures a story in these steps:

1. Resizes the page to the plugin's [`viewport`](#viewport) option, to the story's Storybook viewport with [`storybookViewport`](#storybookviewport), or to the story's [`viewport` parameter](#viewport-1). With the [`layout`](#layout) option, also lays the story out by its `layout` parameter.
2. `setup`: the built-in hooks end CSS animations and remove the elements matching the `remove` parameter, then your hooks run in the order of `hooks`.
3. Waits for the page to load and settle. In Chromium, it waits until the rendering metrics stop changing ([`flakiness.metrics`](#flakinessmetricsenabled)) and the requests in flight finish ([`flakiness.network`](#flakinessnetworkenabled)), both at the same time. In every browser, it then waits until no scroll event (of the page or of a scroll container in it, not one inside a shadow root or an iframe) has come for 150 ms, at most 3 s, so that a smooth scroll started by the play function has ended. Then it waits for the [`delay`](#delay) parameter, and then, with `flakiness.network.enabled` (in every browser), for the `<img>` elements and web fonts still loading, within what is left of [`flakiness.network.timeout`](#flakinessnetworktimeout). The story fails if the page has not settled within [`flakiness.timeout`](#flakinesstimeout).
4. `preCapture`: the built-in hook removes the `remove` elements again, your hooks run, and then the built-in hook places the [`mask`](#mask) boxes. Then the page is read, without changing it, for the [`emptyRender` and `unloadedResource` checks](#checks), for up to 1 s.
5. Takes the screenshot, and takes it again until two consecutive images match ([`flakiness.retake`](#flakinessretakeenabled)). A full-page take also reads what is still loading in the part of the page each chunk shows, for the `unloadedResource` check. When it took a retake, two images that differed are compared in the page for the [`flakyCapture` check](#checks), for up to about 1.5 s and only within the time left before the test's timeout.
6. `postCapture`: the built-in hooks take the mask boxes and the animation style off the page, then your hooks run with the path of the saved image.
7. `teardown`: the built-in hooks, then your hooks in the reverse order of `hooks`. This step runs even when an earlier one failed.
8. Reports the [warnings](#for-coding-agents) of the `emptyRender`, `unloadedResource` and `flakyCapture` checks, only when every step before passed.

A story whose test already failed is not captured at all, unless [`captureFailed`](#capturefailed) is set, and neither is a story with the [`skip`](#skip) parameter: no hook runs for them.

### `setup` or `preCapture`

Make a change in `setup` when the page needs time to show it. The wait in step 3 follows `setup`, so the re-render, image loads, and font loads that the change starts are waited for, and the mask boxes are placed where the elements end up. An update that a timer delays is in the image for certain only when the hook awaits it.

`preCapture` runs right before the screenshot, and nothing waits for the page after it (the read for the checks only reads it). A change that is not complete when the hook's promise resolves, such as a state update that a component applies a few hundred milliseconds later, can be missing from the image: when the images that the retake compares are all taken before the update, they match and the capture ends. A `preCapture` that changes the page has to await the result itself. The mask boxes are placed after your `preCapture` hooks, so they cover an element that your hook moved, at its new position. The `remove` parameter is applied before your hooks, so it does not remove an element that your `preCapture` adds.

### Reading story parameters in a hook

A hook receives the [`BrowserScreenshotContext`](#outputfile) (`id`, `name`, `displayName`, `testName` and `file`), not the story's parameters. Read them in `afterEach`, where `@storybook/addon-vitest` has put the story on the test context as `context.story`, and pass what the hook needs when you create it:

```typescript
// .storybook/vitest.setup.ts
import { screenshot } from '@storycap-testrun/browser';
import type { BrowserScreenshotHook } from '@storycap-testrun/browser';
import { afterEach } from 'vitest';
import type { TestContext } from 'vitest';
import { page } from 'vitest/browser';

// @storybook/addon-vitest sets `context.story`, but does not declare it.
type StoryTestContext = TestContext & {
  story: { parameters: Record<string, unknown> };
};

const theme = (name: unknown): BrowserScreenshotHook => {
  const { dataset } = document.documentElement;
  let previous: string | undefined;
  let applied = false;
  return {
    async setup() {
      if (typeof name === 'string') {
        previous = dataset['theme'];
        dataset['theme'] = name;
        applied = true;
      }
    },
    async teardown() {
      if (!applied) {
        return;
      }
      if (previous === undefined) {
        delete dataset['theme'];
      } else {
        dataset['theme'] = previous;
      }
    },
  };
};

afterEach(async (context) => {
  const { parameters } = (context as StoryTestContext).story;
  await screenshot(page, context, {
    hooks: [theme(parameters['theme'])],
  });
});
```

```typescript
// Button.stories.tsx
export const Dark = {
  parameters: {
    theme: 'dark',
  },
};
```

`context.story.parameters` holds the parameters after Storybook merged the project's, the meta's, and the story's. The hook changes the page in `setup`, so the capture waits for the restyled page. `teardown` runs even when the capture fails, and puts back the attribute the hook replaced, so the next story is not captured in the dark theme. It does nothing for a story without `theme`, where `setup` changed nothing.

### Storybook's `beforeEach` and `afterEach`

A story's own `afterEach` (in CSF) runs inside the test, before the `afterEach` of your setup file calls `screenshot()`, so the image shows the page that the story's `afterEach` left. The cleanup function that a story's `beforeEach` returns runs when the next story is rendered, after the capture, so the image still shows what the `beforeEach` set up.

### Reading the saved image

The path that `postCapture` receives is a file path on the machine that runs Vitest, not a URL the page can fetch. With a relative `output.dir`, the path is relative too: storycap resolves it from the directory Vitest runs in, while these commands resolve it from the project root, so set `output.dir` to an absolute path when the two differ. Read and write that file with `commands.readFile` and `commands.writeFile` from `vitest/browser`. This hook writes the size of each image to a JSON file next to it:

```typescript
import type { BrowserScreenshotHook } from '@storycap-testrun/browser';
import { commands } from 'vitest/browser';

const recordSize: BrowserScreenshotHook = {
  async postCapture(_page, context, filepath) {
    const base64 = await commands.readFile(filepath, 'base64');
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes]));
    await commands.writeFile(
      `${filepath}.json`,
      JSON.stringify({
        id: context.id,
        width: image.width,
        height: image.height,
      }),
    );
  },
};
```

Both commands reach only files that Vite may serve, which by default are the files under the workspace root. With an `output.dir` outside it, the hook fails with `Access denied`. Add the directory to [`server.fs.allow`](https://vite.dev/config/server-options#server-fs-allow) in your Vitest config, together with `searchForWorkspaceRoot(process.cwd())` from `vite` to keep the default. `commands.writeFile` also needs the `allowWrite` setting that storycap already [requires](#requirements).

## For coding agents

This section is for coding agents (and people) who write or change stories and need to tell from the test output whether the screenshots are right.

### From a failed CI run

storycap writes what it found to the [diagnostics directory](#where-storycap-reports), so the CI workflow has to keep that directory as an artifact. In GitHub Actions, upload it after the tests, also when they failed, next to the screenshots that reg-suit compares:

```yaml
- run: npx playwright install --with-deps chromium
- run: npx vitest run --project storybook
  env:
    # A record of every story, to compare two runs (see "Comparing two runs").
    # Leave it out to keep only the warnings and the failure reports.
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

The diagnostics directory sits outside `__screenshots__`, so reg-suit compares only the screenshots. A run that writes no diagnostics (no warnings, no failed capture, records off) uploads no artifact.

Given a failed run:

1. Read the log of the failed job: `gh run view <run-id> --log-failed`. Each failed story's error names the story, as in `"Timer" (example-feed--timer)`, what failed, and what to change. [Acting on a failed capture](#acting-on-a-failed-capture) lists the errors and their usual fixes. A story whose capture fails usually leaves no image at its output path, so reg-suit reports it as deleted rather than comparing an outdated image; that subsection names the exceptions. When the page did not settle or the retakes never matched, the error ends with the path of a report on the CI machine; in the artifact, the same file is at the part of the path after `__storycap_diagnostics__/`.
2. Download the artifact: `gh run download <run-id> --name storycap-diagnostics-1 --dir storycap-diagnostics`, with the run attempt in place of `1`. It holds the reports of failed captures under `failures/` and the warnings of the run in `warnings.json`, which also lists the warnings of a run that passed (see [Where storycap reports](#where-storycap-reports)).
3. Run the story locally, with the story's file and `-t` with its name: `npx vitest run --project storybook src/Feed.stories.tsx -t "Timer"`. If it fails, fix it and run the command again until it passes. If it passes locally but failed in CI, or its image differs between runs, [capture it repeatedly](#repeating-a-capture-to-find-a-flake), or [compare the records](#comparing-two-runs) of the failed run and a re-run of it.

### Where storycap reports

- **Errors** fail the story's test. The message names the story and the parameter or option at fault, so it can be acted on without opening the image ([Acting on a failed capture](#acting-on-a-failed-capture) lists the errors).
- **Warnings** are for captures that passed but may be wrong. They do not fail the test, except in [strict mode](#strict), where those of `unmatchedSelector` and `misspelledKey` do. Vitest hides the output of passing tests, so storycap collects the warnings of the run and prints them as one summary after Vitest's own summary, also under the `agent` and `minimal` reporters that Vitest picks when it detects a coding agent. A run without warnings prints no summary. The summary and the list cover the checks in the table below. Other warnings, such as an unsupported image extension, the default `output.dir` outside the project root, two stories writing the same file, or a capture taken with requests still in flight, are printed on their own while the run goes, are not listed, and do not fail in strict mode.
- **The diagnostics directory** (`__storycap_diagnostics__` by default, see [`diagnostics.dir`](#diagnosticsdir)) holds `warnings.json`, the same warnings as a JSON array of `{ check, message, story: { id, name, displayName, testName, file } }`, where `story` is the context the [`output.file`](#outputfile) function receives (`displayName` with characters unsafe in a file name replaced by `_`). A run without warnings removes the file. For a capture that failed, it also holds a report under `failures/` (see [When a capture fails](#when-a-capture-fails)); for a story captured repeatedly, its captures under `repeat/` (see [Repeating a capture to find a flake](#repeating-a-capture-to-find-a-flake)); and with records on, a record of every capture under `records/` (see [Comparing two runs](#comparing-two-runs)). In CI, keep this directory as an artifact to read the list and the reports after the run (see [From a failed CI run](#from-a-failed-ci-run)).

```
[storycap-testrun] 1 warning, also listed in /path/to/project/__storycap_diagnostics__/warnings.json:
- The `screenshot.skipp` parameter in story "Primary" (example-button--primary) is not one storycap reads, so it was ignored. Did you mean `skip`? If this is intended, set `screenshot.checks.misspelledKey` to `false` in the story's parameters.
Set STORYCAP_STRICT=1 to fail the stories that have them.
```

### Acting on a warning

| Check               | Usual fix                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unmatchedSelector` | Update the `mask` or `remove` selector to the current markup. If the element is absent on purpose in this story, set `checks.unmatchedSelector` to `false`.                                                                                                                                                                                                                                                                                        |
| `misspelledKey`     | Rename the key to the parameter the warning names, or `parameters.screenShot` to `parameters.screenshot`. If a custom hook reads the key, set `checks.misspelledKey` to `false`.                                                                                                                                                                                                                                                                   |
| `emptyRender`       | Find why the story shows nothing: data it is still waiting for (mock it, or wait for it in the play function), an error it caught, or content placed outside the page. If the story is empty on purpose, set `checks.emptyRender` to `false`.                                                                                                                                                                                                      |
| `unloadedResource`  | Fix the URL the warning names, serve a response for it, or mock the request in the story. For an image or font that loads, only slowly, raise [`flakiness.network.timeout`](#flakinessnetworktimeout). For a lazy image or one rendered on scroll in a full-page capture, load it before the capture (`loading="eager"`, or wait for it in the play function or a `setup` hook). If it is meant to fail, set `checks.unloadedResource` to `false`. |
| `flakyCapture`      | Look at the region the warning names, and make what is shown there the same in every capture (fixed data, a fixed date, no random values, no animation), wait for its final state in the play function, or hide it with [`mask`](#mask).                                                                                                                                                                                                           |

To confirm a fix of an `unmatchedSelector` or `misspelledKey` warning, run the story again with `STORYCAP_STRICT=1`: any such warning left fails its test with the warning's text as the error. The other three never fail a story; confirm their fix by the warning no longer appearing.

What the checks of a capture that looks wrong look at, all read right before the first take (`unloadedResource` also at each chunk of a full-page take) and reported only once the capture has passed:

- `emptyRender` reads the DOM: nothing is visible when every element and text has no size, is hidden (`display: none`, `visibility: hidden`, `opacity: 0`, clipped by an ancestor without width or height, or outside the page to the top or left), or paints nothing (no text, image, `svg`, `canvas`, form control, background, border, outline, shadow or `::before`/`::after` content). Content in a portal counts, and so does a custom element or a shadow host with a size, since a closed shadow root cannot be read. The warning names the element the story renders into and how many elements it holds.
- `unloadedResource` lists the `<img>` elements that failed to load and the web fonts that failed, and the images and fonts still loading: those left after [`flakiness.network.timeout`](#flakinessnetworktimeout), or, with [`flakiness.network.enabled`](#flakinessnetworkenabled) off, those loading at the capture. A URL is shortened as in a capture record: on the page's own origin it is shown as its path, and its query keeps the names of its parameters but not their values (`/photo.png?token=…`). A CSS background image is not checked. A full-page capture is checked at each chunk too: the images and fonts still loading in the part of the page a chunk shows, which the scrolling started and no wait covers, are listed in the same warning (from the last take, the image that is kept).
- `flakyCapture` compares the two captures that differed on a canvas in the page, as for a [failed capture](#when-a-capture-fails), and lists the regions where they differ, in CSS pixels from the top left of the capture, with the element there. The comparison is left out when too little of the test runner's timeout is left for it.

### Acting on a failed capture

A story whose capture fails leaves no image at its output path, and the image an earlier run left there is removed (a story with `skip: true` keeps it). The verified image stays when a `postCapture` or `teardown` hook throws after it was saved, or when the Vitest hook times out while it is being moved. The errors `the storycap Vitest plugin is not registered` and `its test runs concurrently` below are raised before the capture starts, and leave the output path as it was. Read the error, not the image.

These are the usual errors that fail a story, and the usual fix for each. Each message names the story and what to change.

| Error                                                                         | Usual fix                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ``Invalid `screenshot.<name>` parameter in story …: expected …, got …``       | Set the parameter, or the option when the message says ``Invalid `<name>` option``, to a value of the kind after "expected". It is a `TypeError` or a `RangeError`.                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `StabilityTimeoutError`                                                       | The page did not settle within [`flakiness.timeout`](#flakinesstimeout) (80% of Vitest's `hookTimeout` by default). Fix the URL of an image or font the message lists as still loading, or serve a response for it. If the story takes long to settle, raise `flakiness.timeout`, keeping it below `hookTimeout`. If it never settles, as with an endless animation or timer, stop that in the story, or set [`flakiness.metrics.enabled`](#flakinessmetricsenabled) to `false` to rely on the retakes alone. The report names what kept changing (see [When a capture fails](#when-a-capture-fails)). |
| `MetricsTimeoutError`                                                         | The page metrics kept changing for [`flakiness.metrics.retries`](#flakinessmetricsretries) readings. Stop what the report names, raise the count for a story that settles slowly, or set `flakiness.metrics.enabled` to `false` for one that never does.                                                                                                                                                                                                                                                                                                                                               |
| `RetakeExceededError`                                                         | No two consecutive captures matched in [`flakiness.retake.retries`](#flakinessretakeretries) captures. Compare the two frames of the report and make the regions where they differ the same in every capture, or hide them with [`mask`](#mask).                                                                                                                                                                                                                                                                                                                                                       |
| `ScreenshotCheckError`                                                        | A warning that [strict mode](#strict) turned into a failure. Fix it as in [Acting on a warning](#acting-on-a-warning).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `RepeatCaptureError`                                                          | The captures of a [repeated capture](#repeating-a-capture-to-find-a-flake) differ, or not all of the captures asked for fit in `hookTimeout`. Make the regions it names the same in every capture, or ask for fewer captures.                                                                                                                                                                                                                                                                                                                                                                          |
| ``Cannot capture …: `screenshot()` was still running when the test finished`` | The hook that calls `screenshot()` neither awaits it nor returns its promise, so the test ends before the capture does. Await it: `afterEach(async (context) => { await screenshot(page, context); })` (see [step 2](#2-setup-screenshot-capture)).                                                                                                                                                                                                                                                                                                                                                    |
| `Cannot capture …: the storycap Vitest plugin is not registered`              | Add `storycap()` from `@storycap-testrun/browser/vitest-plugin` to the `plugins` of the Vitest project that runs the stories (see [step 1](#1-configure-vitest)).                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `Cannot capture …: its test runs concurrently`                                | Run the Storybook tests in sequence: do not pass `--sequence.concurrent`, and set `sequence.concurrent` to `false`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `Cannot use CDP because browser API write or exec operations are disabled`    | Set `api.allowWrite` and `api.allowExec` (`browser.api.allowWrite` and `browser.api.allowExec` on Vitest 4) to `true` in the Vitest project that runs the stories (see [Requirements](#requirements)).                                                                                                                                                                                                                                                                                                                                                                                                 |

When the error is `MetricsTimeoutError`, `StabilityTimeoutError` or `RetakeExceededError`, it also ends with a summary of what kept the page from settling and the path of a report. [When a capture fails](#when-a-capture-fails) gives the fix for each finding.

### When a capture fails

When a story fails because its page does not settle (`MetricsTimeoutError`, or `StabilityTimeoutError` from [`flakiness.timeout`](#flakinesstimeout)) or no two consecutive captures match (`RetakeExceededError`), storycap watches the page for one more second and records what kept it from settling. The error then ends with a one-line summary and the path of the full report:

```
MetricsTimeoutError: Page metrics of story "Timer" (example-feed--timer) did not settle in 1000 readings, ...
Diagnostics from watching the page for 1000 ms after the failure: 20 DOM changes: 20 × `li.feed-item` added to `#feed`; page metrics kept changing: Nodes +80, RecalcStyleCount +20, LayoutCount +20. Full report: "/path/to/project/__storycap_diagnostics__/failures/storybook (chromium)/example-feed--timer/report.md"
```

The report is in `<diagnostics.dir>/failures/<project>/<story id>/`, where `<project>` is the Vitest project name with the browser, as in `storybook (chromium)`, and a `.test()` child adds `--<testName>` to the story id. It holds:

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

When `screenshot()` runs for a story, the report an earlier run wrote for it is removed, so a story that captures, fails in its play function, is skipped, or fails parameter validation leaves none. A report stays only for a story whose capture failed in the latest run, or that did not reach `screenshot()` in it: one that was deleted, renamed or filtered out of the run. A story that captures is not watched and spends no extra time. Page metrics and requests are read only in Chromium. Set [`diagnostics.failures`](#diagnosticsfailures) to `false` to fail as before, without watching the page.

### Repeating a capture to find a flake

A story whose image differs between CI runs (a flake in visual regression testing) can be captured many times in one local run. Set `STORYCAP_REPEAT` to the number of captures and pick the story with Vitest's own filters, the file and `-t` with the story's name:

```sh
STORYCAP_REPEAT=10 npx vitest run --project storybook src/Clock.stories.tsx -t "Default"
```

Before each capture after the first, `screenshot()` renders the story again with `context.story.run()`, which mounts it anew and runs its play function again, then captures it the usual way (the wait for the page to settle, the retakes, `mask` and `remove`). If two or more distinct images come out, the test fails with `RepeatCaptureError`, which names how many there were, the regions where they differ from the first, the element at each region, and the text that changed between captures:

```
RepeatCaptureError: Repeated capture of story "Default" (example-clock--default) found 4 distinct images in 4 captures (no CPU slowdown); image 1 in capture 1, image 2 in capture 2, image 3 in capture 3 and 1 more; images 2, 3, 4 differ from image 1 in 2 regions: 120×48 at (16, 128) on `div[data-testid="swatch"]`, 48×16 at (64, 96) on `#clock`; text that differs between captures: `#clock` "18:27:12.960" in capture 1, "18:27:13.819" in capture 2, "18:27:14.606" in capture 3 and 1 more. Captures and the full report: "/path/to/project/__storycap_diagnostics__/repeat/storybook (chromium)/example-clock--default/report.md"
```

If every capture is identical, the test passes and storycap prints the result, so a fix such as a mocked clock can be confirmed by running the same command again:

```
[storycap-testrun] Repeated capture of story "Default" (example-clock--default): all 10 captures are identical (no CPU slowdown). Captures and report: "/path/to/project/__storycap_diagnostics__/repeat/storybook (chromium)/example-clock--default/report.md"
```

The captures and the report go to `<diagnostics.dir>/repeat/<project>/<story id>/`, with the project and the story id as in [When a capture fails](#when-a-capture-fails): `capture-01.png` and so on, in the format of the story's screenshot, `report.md` with each capture, how each distinct image differs from the first and the text that changed, and `report.json` with the same data as `{ story, requested, cpuSlowdown, captures, images, texts, stopped, errors }`. The screenshot output directory is not touched: a repeated capture is an investigation, not a baseline. Each run removes what the previous repeated capture of the story left.

| Variable                | Values                                                                                                                                                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `STORYCAP_REPEAT`       | A whole number from 2 to 100, or `true` for 10 captures. Unset, empty, `0` or `false` captures once as usual. Any other value fails the story.                                                                                                   |
| `STORYCAP_CPU_SLOWDOWN` | A factor from 1 to 100 by which Chromium slows the CPU while the story is captured repeatedly, through CDP (`Emulation.setCPUThrottlingRate`), such as `4` for the "4x slowdown" of Chrome DevTools. It has no effect without `STORYCAP_REPEAT`. |

A slow CI machine runs timers, animations and data loading at another pace than a fast laptop, so a flake that depends on timing may show only under a slowdown:

```sh
STORYCAP_REPEAT=10 STORYCAP_CPU_SLOWDOWN=4 npx vitest run --project storybook src/Clock.stories.tsx -t "Default"
```

Under a slowdown the story is rendered again before the first capture too, so every capture comes from a render at that speed. The result states the slowdown it ran with, and the CPU runs at full speed again before the next story.

Limits:

- Every capture after the first runs with the story's images and fonts already in the browser cache, so a flake that comes only from a slow first load (a web font or an image that arrives late on CI) does not reproduce here.
- All the captures run in the one `afterEach` hook that calls `screenshot()`, within Vitest's `hookTimeout` (30 s by default in browser mode). Before a capture that would not fit, the repeat stops and fails with how many captures it took. The time left is counted from the call to `screenshot()`, so call it first in the hook. Ask for fewer captures, or raise `hookTimeout` in the test config of the Vitest project that runs the stories. In a config with `test.projects`, a `--hookTimeout` flag on the command line did not reach the project in Vitest 4.1.
- Each Vitest project that runs the story repeats it, so pick one with `--project`.
- A capture that fails on its own, such as with `RetakeExceededError`, fails the story with that error and the number of the capture.

### Comparing two runs

Some flakes appear only in CI, and only sometimes: a web font arrives late on one run, a request answers slowly, data comes back in another order. Capturing the story again locally does not reproduce a first load, and the run that produced the odd image is gone by the time someone looks at it. With [`diagnostics.records`](#diagnosticsrecords) on, or `STORYCAP_RECORDS=1` set for the run, storycap writes a record of every story it runs for, passing or failing, to `<diagnostics.dir>/records/<project>/<story id>.json` (`<project>` and a `.test()` child's `--<testName>` as for [failure reports](#when-a-capture-fails)). The record of the odd run can then be compared with that of a normal run.

To investigate a CI flake after the fact, keep records on in CI and upload the diagnostics directory as an artifact on every run, passing or failing, as in the [workflow above](#from-a-failed-ci-run): only a run that kept its records can be compared. Records are not written next to the screenshots, since reg-suit copies only the image files of its actual directory to its storage.

A record holds, in this order:

- `story`: the story, as in `warnings.json`.
- `status`: `captured`; `failed`, with `error` naming the error, such as `StabilityTimeoutError`; `skipped`, for the [`skip`](#skip) parameter; or `testFailed`, for a story whose test failed before the capture and was not captured (see [`captureFailed`](#capturefailed)).
- `captures`: the screenshots taken. A page that matches at the first retake takes 2; each retake that does not match adds one.
- `page`: the page right after the capture, or after the failure for a story that failed; `null` for a skipped story, when Vitest gave up on the capture, or when the page did not answer within a second or before the last 500 ms of Vitest's `hookTimeout`, which are kept so that the timeout does not replace the story's error. `images` lists the `<img>` elements as `loaded`, `loading` or `broken` with their natural size; `fonts`, the web fonts of the document with their status (`loaded`, `loading`, `error`, or `unloaded` for one no text uses); `requests`, the requests other than scripts that the page finished since the previous story's record, with their HTTP status (0 when the browser does not expose it), and those still in flight when the wait for the page to settle ended (`inFlight`); `requestsCut`, whether the browser dropped some of them (see below); `text`, the visible text, one line per entry with whitespace collapsed (the first 1000 lines, each cut at 500 characters), and `textLineCount`, the number of lines before the cut.
- `run`: what differs between two runs of the same code: `startedAt`, `duration`, the milliseconds spent in each wait (`stable` for the page to settle, `delay`, `loadingResources` for the images and fonts still loading after the delay, `captures` from the first screenshot to the last), when each finished request started relative to the call of `screenshot()` (negative while the story rendered) and how long it took, and the error message.

Everything outside `run` stays the same between two runs that rendered the story the same way. URLs of the page's own origin are written without it, so a different port does not show as a difference, and every URL keeps the names of its query parameters but not their values (`/api/items?page=…&token=…`), which may be keys or cache busters, nor a user name and password in it; a query part without a value becomes `…`, and the error message under `run` gets the same treatment for the URLs it quotes. A record still holds the visible text of the story, so give the artifact no wider access than the screenshots. A record replaces the one an earlier run wrote for the story, and a story that no longer runs keeps its old record, so compare the directories of two runs rather than one directory over time.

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
diff <(jq 'del(.run)' "flaky/records/storybook (chromium)/example-page--logged-in.json") \
  <(jq 'del(.run)' "rerun/records/storybook (chromium)/example-page--logged-in.json")
```

A web font that failed to load in one of the runs shows as:

```diff
         "family": "Inter",
         "style": "normal",
         "weight": "400",
-        "status": "loaded"
+        "status": "error"
```

Records cost each story a few milliseconds to read the page after its capture, and one file. With [`STORYCAP_REPEAT`](#repeating-a-capture-to-find-a-flake), each capture rewrites the story's record, which then describes the last one; a story whose repeated capture fails, or that `STORYCAP_CPU_SLOWDOWN` leaves uncaptured because its test failed or it is skipped, has no record. So does a story whose test runs concurrently, which fails before its capture. The exception is a repeated capture that Vitest's `hookTimeout` stops in the last test of a test file or of the run: Vitest may close the page before the record is removed, and the `failed` record of that capture, written in this run, may stay. The stories of a test file render into one page, so a resource that an earlier story of the file already loaded may come from the browser's cache and not be listed again. With records on, importing `@storycap-testrun/browser` raises the page's Resource Timing buffer from 250 to 10000 entries, so that a story loading hundreds of images lists all of them; a record whose requests filled even that has `requestsCut: true`, and its list of requests may differ between runs. So does the first record of a test file when the page had already loaded 250 resources or more, its modules included, before the setup file imported `@storycap-testrun/browser`.

## CHANGELOG

See [CHANGELOG.md](./CHANGELOG.md).

## License

[MIT © reg-viz](../../LICENSE)

![reg-viz](https://raw.githubusercontent.com/reg-viz/artwork/master/repository/footer.png)

[storycap]: https://github.com/reg-viz/storycap
[storybook-addon-vitest]: https://storybook.js.org/docs/writing-tests/integrations/vitest-addon
[vitest]: https://vitest.dev
[playwright]: https://playwright.dev
[cdp]: https://chromedevtools.github.io/devtools-protocol/
[playwright-screenshot]: https://playwright.dev/docs/api/class-page#page-screenshot
