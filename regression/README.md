# Regression suite

A test-only Storybook whose stories are captured by `@storycap-testrun/browser` in real Chromium. The test fails when an image does not match what its story expects. Use it to commit the reproduction of a capture bug. It is not documented for users, and its images are not part of the visual regression test.

It runs Storybook 10.5 with `@storybook/html-vite` and Vitest 4, the newest stable versions the examples use.

## Run

```sh
pnpm build                   # the suite captures with packages/browser/dist
pnpm test:regression         # every story
pnpm test:regression stories/Masks.stories.ts                      # one file
pnpm test:regression stories/Masks.stories.ts -t "In Modal Dialog" # one story
```

`pnpm test` and CI run it after the unit tests. Images go to `regression/__screenshots__/<project>/<story id>.png`.

## What a story checks

After a story renders, `.storybook/vitest.setup.ts` captures it with `screenshot()` and checks the image against `parameters.regression` (`RegressionExpectations` in `src/expectations.ts`):

| Key             | The test fails when                                                                                                                                                                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `size`          | the image is not this size in CSS px, times the device pixel ratio                                                                                                                                                                                                                                                              |
| `regions`       | a pixel in one of these rectangles (CSS px) is not its `#rrggbb` color. The message names the region, counts the wrong pixels and gives the first one                                                                                                                                                                           |
| `native: true`  | the image is not pixel for pixel Playwright's own `page.screenshot({ fullPage: true })` of the story's `iframe.html`, in a Storybook built for the run at the same viewport and device pixel ratio. The native image and a diff with the differing pixels in red are written to `native/` and `diff/` next to it                |
| `scroll`        | the window is not scrolled to this `{ x, y }` once `screenshot()` resolved. For a story that scrolls the page before its capture                                                                                                                                                                                                |
| `deterministic` | (on by default) rendering the story again and capturing it again gives other bytes. Turn it off only for a story whose capture fails on purpose                                                                                                                                                                                 |
| `captureError`  | `screenshot()` does not reject with an error whose name or message contains this text. No image is checked                                                                                                                                                                                                                      |
| `abortCapture`  | `screenshot()` does not reject when the test aborts its own signal once the capture has scrolled the page, the way a Vitest `hookTimeout` does. A real timeout fails the run, so this is how a story checks what a cut-off capture leaves behind for the story after it (`stories/HookTimeout.stories.ts`). No image is checked |
| `fails`         | the story passes. Set it to the reason and the issue for a bug that is not fixed yet: the test passes while the bug is there, and fails once a fix lands, so the fix removes the mark. A rejected `screenshot()` counts as the bug; an error in the checks themselves still fails the test                                      |

The run also fails when a capture of a story in a file listed in `WARNING_FREE_FILES` (`src/warnings.ts`) reports a warning, which `src/global-setup.ts` reads from `__storycap_diagnostics__/warnings.json` when the tests end. A warning such as "passed only after a retake" means the story rendered differently between two takes, a flake that the image checks pass anyway (`stories/PinnedAnchor.stories.ts`). Add a file to the list once its stories have run without a warning many times; the other stories warn now and then. A story whose capture must report a warning is listed in `EXPECTED_WARNINGS` (same file) by story file, story id and check, and the run fails when that warning is missing: a story cannot read the warnings, which the plugin writes when the tests end (`stories/LazyImages.stories.ts`). It is checked only for a story that was captured in the run, so a run of one file stays valid.

`hover` is a setup rather than a check: it puts the real mouse over the first element its selector matches, in a `setup` hook of each capture, as a play function's `userEvent.hover` does. A play function that imports `vitest/browser` cannot be built for the `native` screenshot, so a hover case states its expectation with `regions` (`stories/Hover.stories.ts`).

Stories in one file render one after another in one page, so a story can check what the one before it left behind (`stories/Cleanup.stories.ts`). `stories/Checks.stories.ts` breaks each check on purpose, so that a check that stops catching anything fails the run.

## Add a case

1. Add a story to the file for its area under `stories/`, or a new `*.stories.ts` file. Render plain HTML with inline styles, at fixed positions, and put the issue number in a comment:

   ```ts
   // #123: fixed elements inside a shadow root repeat in every chunk
   export const ShadowRootFixed: Fixture = {
     render: () => '<div style="height:1480px"><div class="host"></div></div>',
     play: ({ canvasElement }) => {
       find(canvasElement, '.host').attachShadow({ mode: 'open' }).innerHTML =
         '<div style="position:fixed;top:100px;left:40px;width:200px;height:80px;background:#c0392b"></div>';
     },
     parameters: {
       regression: { size: { width: 1280, height: 1480 }, native: true },
     },
   };
   ```

   For a full-page capture, `native: true` is usually the whole expectation. Otherwise give the regions that show the bug: the color where a mask, an element or the page background must be.

2. Run the story on the code before the fix and check that it fails for the reason in the issue. A story that passes on the broken code tests nothing.
3. If the fix is not in the same change, add `fails: '#123: ...'` and remove it with the fix.

## Add a project

Stories run in the `chromium` project: 1280x720 (`VIEWPORT` in `src/expectations.ts`), device pixel ratio 1, and Vitest's default `hookTimeout`. A case that needs another setting gets a project of its own in `vitest.config.ts`, and its stories are picked by a Storybook tag:

```ts
projects: [
  project({ name: 'chromium', tags: { exclude: ['dpr-1.5', 'short-hook-timeout'] } }),
  // Device pixel ratio 1.5. The native screenshot takes the ratio from the page.
  project({ name: 'dpr-1.5', tags: { include: ['dpr-1.5'] }, deviceScaleFactor: 1.5 }),
  // A hookTimeout short enough to cut a capture off. storycap fits its own
  // time limit to 80% of it.
  project({ name: 'short-hook-timeout', tags: { include: ['short-hook-timeout'] }, hookTimeout: 3000 }),
],
```

Add the tag to the story (`tags: ['dpr-1.5']`) and to the `exclude` of the `chromium` project, so that the story runs only in its own project. The determinism check captures a story twice within one `afterEach`, so in a project with a short `hookTimeout` give a story that must pass `deterministic: false`. Each project writes to its own `__screenshots__/<name>/`. The global setup builds the Storybook once for all of them.
