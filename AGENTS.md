# AGENTS.md

This file provides guidance to coding agents when working with code in this repository.

## Commands

```bash
# Initial setup (build required before lint — packages depend on each other's dist)
pnpm install
pnpm build

# Build all packages
pnpm build

# Lint and type check (oxfmt + oxlint with --type-check)
pnpm lint                    # Check only
pnpm format                  # Auto-fix

# Unit tests (Vitest)
pnpm test:unit               # Run all
pnpm vitest run packages/internal  # Single package
pnpm vitest run packages/internal/src/hook.test.ts  # Single file

# E2E tests (runs examples sequentially, captures screenshots)
pnpm test:e2e
pnpm test:e2e v9-react-vite  # Single example

# Per-package commands (from package dir)
pnpm build / pnpm test
```

## Architecture

Monorepo with three packages providing stable screenshot capture for Storybook visual regression testing. Stability is achieved via CDP metrics monitoring, waiting for in-flight requests (CDP Network) and hash-based retake verification.

### Package Dependency

```
@storycap-testrun/browser ──┐
                            ├── @storycap-testrun/internal
@storycap-testrun/node ─────┘
```

- **internal** (`packages/internal`): Shared core logic — `ScreenshotAdapter` interface, hook processor, parameter resolution, CDP metrics-based `waitForStableMetrics()`, CDP Network request tracking (`trackRequests()`, `waitForStableRequestsAndMetrics()`). Zero external dependencies.
- **browser** (`packages/browser`): For `@storybook/addon-vitest`. Implements browser-side adapter using Vitest browser commands. Exports a Vitest plugin (`@storycap-testrun/browser/vitest-plugin`) that registers the `resolveScreenshotFilepath` browser command.
- **node** (`packages/node`): For `@storybook/test-runner`. Implements Node-side adapter using Playwright's CDP session and file I/O.

### Core Pattern: ScreenshotAdapter

Both browser and node packages implement `ScreenshotAdapter` (defined in `packages/internal/src/screenshot.ts`). The adapter plugs into `createScreenshotFunction()` which orchestrates the full capture flow: context creation → parameter resolution → hook setup → stability wait → retake loop → post-capture hooks → teardown hooks (always, also on failure) → `cleanupCapture`.

### Hook Lifecycle

Four phases defined in `packages/internal/src/hook.ts`:

1. **setup** — Before metrics monitoring (e.g., end CSS animations at once and disable transitions)
2. **preCapture** — Immediately before screenshot (e.g., mask/remove elements)
3. **postCapture** — After screenshot saved (e.g., custom file processing). Skipped when the capture fails
4. **teardown** — After every capture, also when it failed or was aborted; runs user hooks in reverse order after the built-in ones, ignores the abort signal, and runs every hook even if one throws. Undo page changes here, not in postCapture (e.g., remove the animation style and mask boxes)

Built-in hooks: animation ending, element removal, element masking. Custom hooks via `ScreenshotHook<Page, Context>`.

### Stability Detection (packages/internal/src/wait-for-stable.ts)

Multi-layer approach:

1. **CDP Metrics**: Monitors `Nodes`, `RecalcStyleCount`, `LayoutCount` — stable when all three are unchanged across 3 consecutive readings
2. **CDP Network**: Waits for in-flight script/stylesheet/image/font requests (fetch/XHR only until a quiet period), repeated with the metrics check until both settle; bounded by a timeout. browser tracks per capture (Vitest crashes on CDP events after a test file ends) and also waits for loading `<img>` and web fonts; node tracks per page. After `delay` and before preCapture, `ScreenshotAdapter.waitForLoadingResources` waits again for loading `<img>` and web fonts (DOM check) within the rest of the timeout
3. **Hash Retake**: Takes two consecutive screenshots, compares hashes. Retries up to 10 times if they differ
4. **DOM Readiness** (browser-specific): DOMContentLoaded + load + network idle (the fixed 500 ms wait, skipped by `flakiness.network.minimumWait: false`) + font loading
5. **Scroll end** (browser, every browser): after the waits above, `waitForStable` waits until no `scroll` event (capture-phase listener on `document`, so nested scroll containers count) has come for 150 ms, at most 3 s, then goes on. The wait counts against `flakiness.timeout`, so a page that scrolls without end still fails with `StabilityTimeoutError` when the limit is below what the waits and these 3 s add up to. A smooth scroll that a play function started is in flight before the setup hook runs, and neither the CDP metrics nor `scroll-behavior` overrides see it

`flakiness.timeout` bounds the whole wait before the capture (`waitForStable` plus the `waitForLoadingResources` check, not `delay`) and fails the story with `StabilityTimeoutError`. Its default comes from `ScreenshotAdapter.getDefaultStabilityTimeout`, kept below the runner's own timeout: 80% of Vitest's `hookTimeout` in browser, 12 s (80% of the test-runner's 15 s) in node.

### Failure Diagnostics (packages/internal/src/failure-diagnostics.ts, inspect-page.ts)

When a capture fails with `MetricsTimeoutError`, `StabilityTimeoutError` or `RetakeExceededError`, `createScreenshotFunction` watches the page for up to 1 s through `ScreenshotAdapter.diagnostics` (fitted into the runner timeout given as `DefaultStabilityTimeout.runnerTimeout`, so the runner's timeout does not replace the error unless writing the files and restoring the page (teardown hooks, `cleanupCapture`) take longer than the 500 ms kept before it), appends a summary to the error, and writes `report.md`, `report.json` and (retake) the last two frames under `<diagnostics.dir>/failures/`. `inspectPage` runs in the page and must not use anything outside its own body, since the node package passes it to `page.evaluate`. A story's earlier report is removed as soon as `screenshot()` runs for it, before its parameters are read and also when it failed in its test and is not captured.

### Repeat Capture (packages/browser/src/repeat.ts, packages/internal/src/repeat-capture.ts)

Browser only. With `STORYCAP_REPEAT` set, `screenshot()` runs `createScreenshotFunction` once per capture with an adapter whose `resolveFilepath` points into `<diagnostics.dir>/repeat/`, rendering the story again with `context.story.run()` in between. A postCapture hook hashes each image and compares a new one with the first through `inspectPage` (`compare`, and `text` for the DOM text). `STORYCAP_CPU_SLOWDOWN` sets `Emulation.setCPUThrottlingRate` for the repeat and resets it to 1 afterwards. The captures share Vitest's `hookTimeout`, so each capture's default time limit is fitted to what is left of it.

### Capture Records (packages/internal/src/capture-record.ts)

Opt-in (`diagnostics.records` or `STORYCAP_RECORDS`): `createScreenshotFunction` writes one JSON record per story to `<diagnostics.dir>/records/` through `ScreenshotAdapter.records`, passing or failing, for comparing two runs with `diff`/`jq`. A `CaptureRecorder` times the waits and counts the takes; the page is read by `inspectCapturePage` (in-page like `inspectPage`, so self-contained) right after the verified take, or after `capture` returns for a failure, never after an abort; the read waits at most 1 s and never into the 500 ms kept before `DefaultStabilityTimeout.runnerTimeout`, after which the page is left out (`page: null`). Everything that varies between runs of the same code goes under the last key, `run`; the rest is sorted or in document order so that two deterministic runs give identical records outside `run`. Requests come from the page's Resource Timing (cleared after each read; the buffer is raised by `extendResourceTimingBuffer`, in browser at import and only with records on (the plugin passes the flag through Vitest `provide`, read with `inject`, since no command answers that early), and in node before each read, and `requestsCut` marks a record whose entries overflowed it) plus the CDP tracker's in-flight list (`getPendingRequests`, shared with failure diagnostics). `records.prepare` removes the story's earlier record, and browser `screenshot()` calls it as well on the paths that end a story outside `createScreenshotFunction` (the concurrency check, invalid repeat settings, a repeat that ends early or fails), so no older record passes for this run's.

### Checks (packages/internal/src/validate.ts, inspect-capture.ts)

`createScreenshotFunction` reports each warning through `report(check, message)`, which skips a check the story turned off in `parameters.screenshot.checks` and sends the rest to `ScreenshotAdapter.reportWarning`. Only the checks in `STRICT_SCREENSHOT_CHECK_NAMES` (configuration: `unmatchedSelector`, `misspelledKey`) throw `ScreenshotCheckError` in strict mode; the suspicious-result checks (`emptyRender`, `unloadedResource`, `flakyCapture`) only warn. `inspectCapture` runs in the page after preCapture and before the first take (same `page.evaluate` rule as `inspectPage`); its result, the images and fonts still loading from `waitForLoadingResources`, and a comparison of the two takes that differed (through `diagnostics.inspectPage`, made before postCapture) are reported only after the capture and its postCapture and teardown hooks passed.

## Code Conventions

- **ESM**: `"type": "module"` throughout. Dual ESM+CJS output via tsdown
- **TypeScript**: Strict mode via `@tsconfig/strictest`, `isolatedDeclarations: true`
- **Linter**: oxlint (not ESLint) with type-aware checking through the tsrs backend; `pnpm lint` also type-checks (`--type-check`). Config in `.oxlintrc.json`. `examples/` is not linted, since its dependencies are not installed from the root
- **Formatter**: oxfmt (config in `.oxfmtrc.json`)
- **Build**: tsdown per package — minified, no sourcemaps, `.d.ts` with declaration maps
- **Tests co-located**: `*.test.ts` alongside source files
- **Test environment**: happy-dom for browser package, Node for others
- **Vitest globals**: `globals: true` — `describe`, `test`, `expect`, `vi` etc. are available without import
- **Type imports**: Use `import type` for type-only imports (`consistent-type-imports` enforced)
- **Import order**: Sorted by oxfmt `sortImports` — builtin, external, internal, then relative imports, alphabetical, no blank lines between groups (`pnpm format` fixes it)
- **Pre-commit hooks**: lefthook runs oxfmt and oxlint on staged files automatically

## Examples

Four example projects in `examples/` (each with own `pnpm-lock.yaml`, independent of monorepo workspace).
Each example has its own dependencies — run `pnpm install` inside the example dir before testing individually.

- `v8-react` — test-runner + `@storycap-testrun/node`
- `v9-react-vite` — addon-vitest + `@storycap-testrun/browser`
- `v10-react-vite` — addon-vitest + `@storycap-testrun/browser`
- `v11-react-vite` — addon-vitest + `@storycap-testrun/browser` (Storybook 11 prerelease, CSF Next)

## Release

Versioning and publishing via [changesets](https://github.com/changesets/changesets). Use `pnpm changelog` to create a changeset.
