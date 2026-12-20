import { rmSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  CPU_SLOWDOWN_ENVIRONMENT_VARIABLE,
  DEFAULT_DIAGNOSTICS_DIR,
  describeStory,
  getScreenshotImageType,
  isFailureDiagnosticsFilename,
  isTemporaryScreenshotFilepath,
  MAX_REPEAT_COUNT,
  REPEAT_DIAGNOSTICS_DIRNAME,
  REPEAT_ENVIRONMENT_VARIABLE,
  resolveDiagnosticsSubdir,
  parseEnvironmentFlag,
  RECORDS_ENVIRONMENT_VARIABLE,
  resolveCaptureRecordPath,
  resolveFailureDiagnosticsDir,
  resolveScreenshotFilepath,
  STRICT_ENVIRONMENT_VARIABLE,
  STRICT_SCREENSHOT_CHECK_NAMES,
  type FailureDiagnosticsFile,
  type ScreenshotDiagnosticsOptions,
  type ScreenshotImageType,
  type ScreenshotOutputOptions,
  type ScreenshotViewportConfig,
  type ScreenshotWarning,
} from '@storycap-testrun/internal';
import type { Plugin } from 'vitest/config';
import type {
  BrowserCommand,
  BrowserCommandContext,
  Reporter,
  TestProject,
  Vitest,
} from 'vitest/node';
import type { BrowserScreenshotContext } from '../context';
import type { Pointer } from '../pointer';
import { alignClipToDevicePixels } from './clip';
import { readLoadingInView } from './loading';
import {
  applyPinnedInsets,
  computeChunkInsets,
  restorePinnedElements,
  type ScrollRange,
  setupPinnedElements,
} from './pinned';
import {
  findHoveredPoint,
  forgetHoveredElements,
  noteHoveredElements,
  pointerInChunk,
} from './pointer';
import { prepareScroll, restoreScroll } from './scroll';

// Module scope, so a story captured by several projects (one plugin instance
// each) or in several test files warns once.
const warned = new Set<string>();

/**
 * Warns once per project per run when the default `output.dir`, which follows
 * the current working directory, is not in the project root. Projects run from
 * one directory then share one folder and can overwrite each other's images.
 */
const warnIfDefaultDirOutsideProjectRoot = (
  dir: string,
  cwd: string,
  project: TestProject,
): void => {
  const root = project.config.root;
  // `path.relative` rather than `!==`: Vitest writes the root with `/` on
  // Windows, where `process.cwd()` uses `\`.
  if (path.relative(cwd, root) === '') {
    return;
  }
  const name =
    project.name === ''
      ? 'the project'
      : `project ${JSON.stringify(project.name)}`;
  const message = `[storycap-testrun] Screenshots of ${name} are saved under ${JSON.stringify(dir)}: the default \`output.dir\` is in the current working directory ${JSON.stringify(cwd)}, not in the project root ${JSON.stringify(root)}. Projects run from the same directory share this folder, so their images can overwrite each other. Set \`output.dir\` in the storycap plugin options to choose the folder, which also silences this warning.`;
  if (!warned.has(message)) {
    warned.add(message);
    console.warn(message);
  }
};

type PathOwner = {
  context: BrowserScreenshotContext;
  project: string;
};

// Module scope like `warned`, so that a path written by another project or
// browser instance, which may have a plugin instance of its own, is seen too.
const owners = new Map<string, PathOwner>();

const describeOwner = ({ context, project }: PathOwner): string =>
  project === ''
    ? describeStory(context)
    : `${describeStory(context)} in project ${JSON.stringify(project)}`;

/**
 * Warns when a story writes its screenshot to a path that another story
 * already resolved to in this run, which would replace that image without a
 * word. The same test writing again, as on a `--retry`, is not warned about.
 * Vitest refuses two projects of one name, so the name tells instances apart.
 */
const warnIfPathTaken = (filepath: string, owner: PathOwner): void => {
  // A relative `output.dir` in one project and an absolute one in another
  // can name the same file.
  const key = path.resolve(filepath);
  const previous = owners.get(key);
  if (previous == null) {
    owners.set(key, owner);
    return;
  }
  const sameTest =
    previous.context.id === owner.context.id &&
    previous.context.testName === owner.context.testName;
  if (sameTest && previous.project === owner.project) {
    return;
  }
  const hint = sameTest
    ? 'Give each project its own `output.dir` in the storycap plugin options, since `output.file` has no placeholder for the project. The browser instances of one project share its plugin, so move each instance into a project of its own.'
    : 'Put `[id]` in `output.file`, and `[testName]` too when a story has `.test()` children, so that each story gets its own file.';
  const message = `[storycap-testrun] ${describeOwner(owner)} writes its screenshot to ${JSON.stringify(filepath)}, the file of ${describeOwner(previous)} earlier in this run, so one image replaces the other. ${hint}`;
  if (!warned.has(message)) {
    warned.add(message);
    console.warn(message);
  }
};

// The paths a capture may end at, resolved: those `resolveScreenshotFilepath`
// and `prepareRepeat` returned. Any code on the page can call a command, so
// the take command writes only a temporary file beside one of them, the move
// command moves only onto one and the remove command deletes only one. Any
// code can ask for a path too, but only one inside `output.dir` or the repeat
// directory. Unlike `owners`, it is not cleared on a rerun, which may start
// while a capture of the previous run is still going.
const resolvedScreenshots = new Set<string>();
// The same paths by directory, for the take command to find the ones a
// temporary file may be beside.
const resolvedScreenshotsByDir = new Map<string, Set<string>>();

const registerScreenshotPath = (filepath: string): void => {
  const resolved = path.resolve(filepath);
  resolvedScreenshots.add(resolved);
  const dir = path.dirname(resolved);
  const siblings = resolvedScreenshotsByDir.get(dir) ?? new Set<string>();
  siblings.add(resolved);
  resolvedScreenshotsByDir.set(dir, siblings);
};

export type ResolveScreenshotFilepathParams = [
  context: BrowserScreenshotContext,
];
export type ResolveScreenshotFilepathResult = Promise<string>;
const createResolveScreenshotFilepath =
  (
    output: Required<ScreenshotOutputOptions<BrowserScreenshotContext>>,
    defaultDirCwd: string | null,
  ): BrowserCommand<ResolveScreenshotFilepathParams> =>
  async ({ project }, context): ResolveScreenshotFilepathResult => {
    if (defaultDirCwd != null) {
      warnIfDefaultDirOutsideProjectRoot(output.dir, defaultDirCwd, project);
    }
    const filepath = resolveScreenshotFilepath(output, context, path);
    warnIfPathTaken(filepath, { context, project: project.name });
    registerScreenshotPath(filepath);
    return filepath;
  };

export type TakeScreenshotParams = [
  filepath: string,
  options: {
    fullPage?: boolean;
    /**
     * Where the mouse is in the story's window, for a full-page capture to
     * hold it over the same point of the page while it scrolls
     */
    pointer?: Pointer | null;
    omitBackground?: boolean;
    scale?: 'css' | 'device';
    type?: ScreenshotImageType;
    viewport?: ScreenshotViewportConfig | null;
  },
];
export type TakeScreenshotResult = Promise<string>;

export type AbortScreenshotParams = [filepath: string];
export type AbortScreenshotResult = Promise<void>;

type Size = { width: number; height: number };

export type MoveScreenshotParams = [from: string, to: string];
export type MoveScreenshotResult = Promise<void>;

export type RemoveScreenshotParams = [filepath: string];
export type RemoveScreenshotResult = Promise<void>;

export type ReadLoadingDuringTakeParams = [filepath: string];
export type ReadLoadingDuringTakeResult = Promise<string[]>;

export type PrepareViewportParams = [
  options: {
    /** The story's `parameters.screenshot.viewport`. */
    viewport?: ScreenshotViewportConfig | null;
    /**
     * The size of the frame the story rendered in, when Storybook set a
     * viewport for it. Used only with the `storybookViewport` plugin option.
     */
    storybookViewport?: Size | null;
  },
];
export type PrepareViewportResult = Promise<void>;

export type RestoreViewportParams = [];
export type RestoreViewportResult = Promise<void>;

export type ResetPointerParams = [];
export type ResetPointerResult = Promise<void>;

export type WarnParams = [message: string];
export type WarnResult = Promise<void>;

export type ReportWarningParams = [
  warning: ScreenshotWarning<BrowserScreenshotContext>,
];
export type ReportWarningResult = Promise<void>;

export type ReadStrictEnvironmentParams = [];
export type ReadStrictEnvironmentResult = Promise<string | undefined>;

export type PrepareDiagnosticsParams = [context: BrowserScreenshotContext];
export type PrepareDiagnosticsResult = Promise<boolean>;

export type WriteDiagnosticsParams = [
  context: BrowserScreenshotContext,
  files: FailureDiagnosticsFile[],
];
export type WriteDiagnosticsResult = Promise<string[]>;

export type ReadRepeatEnvironmentParams = [];
export type ReadRepeatEnvironmentResult = Promise<{
  repeat: string | undefined;
  cpuSlowdown: string | undefined;
}>;

export type PrepareRepeatParams = [
  context: BrowserScreenshotContext,
  count: number,
];
export type PrepareRepeatResult = Promise<string[]>;

export type WriteRepeatReportParams = [
  context: BrowserScreenshotContext,
  files: FailureDiagnosticsFile[],
];
export type WriteRepeatReportResult = Promise<string[]>;

declare module 'vitest' {
  interface ProvidedContext {
    /**
     * Whether capture records are on, for the page to read at import, before
     * any command can answer
     */
    storycapRecords?: boolean;
  }
}

export type PrepareRecordParams = [context: BrowserScreenshotContext];
export type PrepareRecordResult = Promise<boolean>;

export type WriteRecordParams = [
  context: BrowserScreenshotContext,
  content: string,
];
export type WriteRecordResult = Promise<string>;

type FrameStyles = {
  iframe: string | null;
  wrapper: string | null;
};

type CaptureState = {
  frameStyles: FrameStyles | null;
  previousViewport: Size | null;
  viewport: Size;
};

// Test files get their own page and run concurrently, so prepareViewport and
// restoreViewport calls interleave. Keying the state by page keeps each capture
// from restoring another page's values.
const captureStates = new WeakMap<
  BrowserCommandContext['page'],
  CaptureState
>();

/**
 * Resolves the viewport a capture is taken at. A per-story override wins over
 * Storybook's viewport (passed in only with the `storybookViewport` option),
 * which wins over the plugin option, which wins over the live Playwright
 * context viewport. The override is partial, so a story can change only one
 * dimension.
 */
const resolveCaptureViewport = ({
  override,
  storybookViewport,
  pluginViewport,
  pageViewport,
}: {
  override: ScreenshotViewportConfig | null | undefined;
  storybookViewport: Size | null | undefined;
  pluginViewport: Size | undefined;
  pageViewport: Size | null;
}): Size => {
  const base = storybookViewport ??
    pluginViewport ??
    pageViewport ?? { width: 1280, height: 720 };
  return {
    width: override?.width ?? base.width,
    height: override?.height ?? base.height,
  };
};

/**
 * Prepares the iframe viewport for screenshot capture.
 * Sizes the tester iframe to the configured viewport with `transform: none`.
 * Must be called before any hooks so that mask positions and user hooks
 * see the correct layout dimensions.
 *
 * Vitest 4 sizes the iframe through its wrapper element, while Vitest 5 sets
 * `width`/`height` on the iframe itself from CSS variables. The wrapper is
 * always sized; the iframe is only touched when it still does not match the
 * capture size afterwards. Rewriting the iframe's inline style forces Chromium
 * to re-rasterize its content and changes image resampling in the capture, so
 * stories that already fit the viewport must leave it alone.
 */
const createPrepareViewport =
  ({
    viewport: pluginViewport,
    storybookViewport: useStorybookViewport,
  }: Pick<
    VitestStorycapPluginOptions,
    'viewport' | 'storybookViewport'
  >): BrowserCommand<PrepareViewportParams> =>
  async (context, options): PrepareViewportResult => {
    const viewportOverride = options.viewport;
    const storybookViewport =
      useStorybookViewport === true ? options.storybookViewport : null;
    const previousViewport = context.page.viewportSize();
    const viewport = resolveCaptureViewport({
      override: viewportOverride,
      storybookViewport,
      pluginViewport,
      pageViewport: previousViewport,
    });

    // Playwright intersects a screenshot `clip` with the browser viewport, so a
    // configured viewport wider or taller than the Playwright context viewport
    // would be silently cropped. Resizing the context keeps layout, clipping
    // and stitching in one coordinate space.
    //
    // A null viewport means emulation is off and the page follows the real
    // window; enabling emulation there cannot be undone, so it only happens for
    // a viewport the caller actually asked for.
    const hasOverride =
      viewportOverride?.width != null || viewportOverride?.height != null;
    const resized =
      previousViewport == null
        ? pluginViewport != null || storybookViewport != null || hasOverride
        : previousViewport.width !== viewport.width ||
          previousViewport.height !== viewport.height;

    if (resized) {
      try {
        await context.page.setViewportSize(viewport);
      } catch (error) {
        // Playwright's client records the size before the browser rejects it,
        // so `viewportSize()` would keep reporting the rejected size and every
        // later capture on this page would try to restore to it. Setting the
        // previous size again puts that record back in step with the browser.
        // Without emulation there is no previous size, and Playwright offers
        // no way to clear the record.
        if (previousViewport != null) {
          await context.page.setViewportSize(previousViewport).catch(() => {});
        }
        throw error;
      }
    }

    // Recorded before the wrapper is touched so a failure there still leaves
    // restoreViewport able to undo the resize.
    const state: CaptureState = {
      frameStyles: null,
      previousViewport: resized ? previousViewport : null,
      viewport,
    };
    captureStates.set(context.page, state);

    state.frameStyles = await context.page.evaluate(
      ({ w, h }) => {
        const iframe = document.querySelector(
          'iframe[data-vitest]',
        ) as HTMLIFrameElement | null;
        if (!iframe) return null;

        const size = `width: ${w}px; height: ${h}px; transform: none; transform-origin: left top;`;
        const original: { iframe: string | null; wrapper: string | null } = {
          iframe: null,
          wrapper: iframe.parentElement?.style.cssText ?? null,
        };
        if (iframe.parentElement) {
          iframe.parentElement.style.cssText = size;
        }
        if (iframe.offsetWidth !== w || iframe.offsetHeight !== h) {
          original.iframe = iframe.style.cssText;
          iframe.style.cssText = size;
        }
        return original;
      },
      { w: viewport.width, h: viewport.height },
    );
  };

/**
 * Restores the iframe and its wrapper to their original state after screenshot capture.
 */
const restoreViewport: BrowserCommand<RestoreViewportParams> = async (
  context,
): RestoreViewportResult => {
  const state = captureStates.get(context.page);
  if (state == null) {
    return;
  }
  captureStates.delete(context.page);

  try {
    if (state.frameStyles != null) {
      await context.page.evaluate((styles) => {
        const iframe = document.querySelector(
          'iframe[data-vitest]',
        ) as HTMLIFrameElement | null;
        if (!iframe) return;
        if (styles.iframe != null) {
          iframe.style.cssText = styles.iframe;
        }
        if (iframe.parentElement && styles.wrapper != null) {
          iframe.parentElement.style.cssText = styles.wrapper;
        }
      }, state.frameStyles);
    }
  } finally {
    // The state is already gone from the map, so a failure above would
    // otherwise leave the page resized for every later capture.
    if (state.previousViewport != null) {
      await context.page.setViewportSize(state.previousViewport);
    }
  }
};

/**
 * Moves the mouse off the page so that the next story on this page does not
 * render under a pointer left by this one (e.g. by `userEvent.hover`).
 */
const resetPointer: BrowserCommand<ResetPointerParams> = async (
  context,
): ResetPointerResult => {
  await context.page.mouse.move(-1, -1);
};

/**
 * File in the diagnostics directory that lists the warnings of the last run
 */
export const WARNINGS_FILENAME = 'warnings.json';

type BrowserScreenshotWarning = ScreenshotWarning<BrowserScreenshotContext>;

// Module scope, so the warnings of every project (one plugin instance each)
// and every test file end up in one summary. Keyed by diagnostics directory,
// then by message, so a story captured by several projects is listed once.
const collected = new Map<string, Map<string, BrowserScreenshotWarning>>();
const diagnosticsDirs = new Set<string>();
const warningsReporters = new WeakSet<object>();

/**
 * Prints a warning from the browser once per run. Vitest's default reporter
 * drops what a passing test writes to the console, so the browser cannot
 * print it there itself.
 */
const warn: BrowserCommand<WarnParams> = async (
  _context,
  message,
): WarnResult => {
  if (!warned.has(message)) {
    warned.add(message);
    console.warn(message);
  }
};

/**
 * Collects a warning of a check for the end-of-run summary, for the same
 * reason as `warn`.
 */
const createReportWarning =
  (diagnosticsDir: string): BrowserCommand<ReportWarningParams> =>
  async (_context, warning): ReportWarningResult => {
    let warnings = collected.get(diagnosticsDir);
    if (warnings == null) {
      warnings = new Map();
      collected.set(diagnosticsDir, warnings);
    }
    if (!warnings.has(warning.message)) {
      warnings.set(warning.message, warning);
    }
  };

/**
 * Reads strict mode from the Vitest process, since the browser has no access
 * to its environment variables.
 */
const readStrictEnvironment: BrowserCommand<
  ReadStrictEnvironmentParams
> = async (): ReadStrictEnvironmentResult =>
  process.env[STRICT_ENVIRONMENT_VARIABLE];

/**
 * Returns the path segments that name one story in the diagnostics
 * directory, with the project first, since the projects of one config often
 * capture the same stories and share the diagnostics directory.
 */
const storyDiagnosticsSegments = (
  project: TestProject,
  context: BrowserScreenshotContext,
): string[] => [
  ...(project.name === '' ? [] : [project.name]),
  context.testName === '' ? context.id : `${context.id}--${context.testName}`,
];

/**
 * Returns the directory of the failure diagnostics of one story
 */
const resolveStoryDiagnosticsDir = (
  diagnosticsDir: string,
  project: TestProject,
  context: BrowserScreenshotContext,
): string =>
  resolveFailureDiagnosticsDir(
    diagnosticsDir,
    storyDiagnosticsSegments(project, context),
    path,
  );

/**
 * Removes the failure diagnostics an earlier run wrote for the story, and
 * resolves whether failures are diagnosed. Any code on the page can call a
 * command, so it only ever removes a story directory under
 * `<diagnostics.dir>/failures/`.
 */
const createPrepareDiagnostics =
  (
    diagnosticsDir: string,
    failures: boolean,
  ): BrowserCommand<PrepareDiagnosticsParams> =>
  async ({ project }, context): PrepareDiagnosticsResult => {
    if (!failures) {
      return false;
    }
    await fs.rm(resolveStoryDiagnosticsDir(diagnosticsDir, project, context), {
      recursive: true,
      force: true,
    });
    return true;
  };

/**
 * Writes the failure diagnostics of the story and resolves with the path of
 * each file. Only the file names storycap uses are accepted, for the same
 * reason as in `createPrepareDiagnostics`.
 */
const createWriteDiagnostics =
  (
    diagnosticsDir: string,
    failures: boolean,
  ): BrowserCommand<WriteDiagnosticsParams> =>
  async ({ project }, context, files): WriteDiagnosticsResult => {
    if (!failures) {
      throw new Error('Failure diagnostics are turned off.');
    }
    for (const { name, encoding } of files) {
      if (
        !isFailureDiagnosticsFilename(name) ||
        (encoding !== 'utf8' && encoding !== 'base64')
      ) {
        throw new Error(
          `Cannot write ${JSON.stringify(name)}: it is not a failure diagnostics file.`,
        );
      }
    }
    const dir = resolveStoryDiagnosticsDir(diagnosticsDir, project, context);
    await fs.mkdir(dir, { recursive: true });
    return Promise.all(
      files.map(async ({ name, content, encoding }) => {
        const file = path.join(dir, name);
        await fs.writeFile(file, Buffer.from(content, encoding));
        return file;
      }),
    );
  };

/**
 * Reads the repeat settings from the Vitest process, for the same reason as
 * `readStrictEnvironment`.
 */
const readRepeatEnvironment: BrowserCommand<
  ReadRepeatEnvironmentParams
> = async (): ReadRepeatEnvironmentResult => ({
  repeat: process.env[REPEAT_ENVIRONMENT_VARIABLE],
  cpuSlowdown: process.env[CPU_SLOWDOWN_ENVIRONMENT_VARIABLE],
});

/**
 * Returns the directory of one story's repeated captures, with the project
 * in its path for the same reason as `resolveStoryDiagnosticsDir`.
 */
const resolveRepeatDir = (
  diagnosticsDir: string,
  project: TestProject,
  context: BrowserScreenshotContext,
): string =>
  resolveDiagnosticsSubdir(
    diagnosticsDir,
    REPEAT_DIAGNOSTICS_DIRNAME,
    [
      ...(project.name === '' ? [] : [project.name]),
      context.testName === ''
        ? context.id
        : `${context.id}--${context.testName}`,
    ],
    path,
  );

/**
 * Removes what an earlier repeated capture of the story left, and resolves
 * with the path of each of `count` captures, in the format the story's
 * screenshot is written in. Any code on the page can call a command, so it
 * only ever removes a story directory under `<diagnostics.dir>/repeat/`.
 */
const createPrepareRepeat =
  (
    diagnosticsDir: string,
    output: Required<ScreenshotOutputOptions<BrowserScreenshotContext>>,
  ): BrowserCommand<PrepareRepeatParams> =>
  async ({ project }, context, count): PrepareRepeatResult => {
    if (!Number.isInteger(count) || count < 1 || count > MAX_REPEAT_COUNT) {
      throw new Error(
        `Cannot capture a story ${count} times: the count must be a whole number from 1 to ${MAX_REPEAT_COUNT}.`,
      );
    }
    const dir = resolveRepeatDir(diagnosticsDir, project, context);
    // The output path is resolved only for its format; nothing is written
    // there.
    const type =
      getScreenshotImageType(
        resolveScreenshotFilepath(output, context, path),
      ) ?? 'png';
    const extension = type === 'jpeg' ? 'jpg' : type;
    await fs.rm(dir, { recursive: true, force: true });
    const width = Math.max(2, String(count).length);
    const filepaths = Array.from({ length: count }, (_, index) =>
      path.join(
        dir,
        `capture-${String(index + 1).padStart(width, '0')}.${extension}`,
      ),
    );
    for (const filepath of filepaths) {
      registerScreenshotPath(filepath);
    }
    return filepaths;
  };

const REPEAT_REPORT_FILENAME = /^report\.(?:md|json)$/;

/**
 * Writes the report of a repeated capture and resolves with the path of each
 * file. Only `report.md` and `report.json` are accepted, for the same reason
 * as in `createPrepareRepeat`.
 */
const createWriteRepeatReport =
  (diagnosticsDir: string): BrowserCommand<WriteRepeatReportParams> =>
  async ({ project }, context, files): WriteRepeatReportResult => {
    for (const { name, encoding } of files) {
      if (!REPEAT_REPORT_FILENAME.test(name) || encoding !== 'utf8') {
        throw new Error(
          `Cannot write ${JSON.stringify(name)}: it is not a report of a repeated capture.`,
        );
      }
    }
    const dir = resolveRepeatDir(diagnosticsDir, project, context);
    await fs.mkdir(dir, { recursive: true });
    return Promise.all(
      files.map(async ({ name, content }) => {
        const file = path.join(dir, name);
        await fs.writeFile(file, content, 'utf8');
        return file;
      }),
    );
  };

/**
 * Whether capture records are written: `STORYCAP_RECORDS` in the Vitest
 * process wins over the `diagnostics.records` option. Read at each story, as
 * `STORYCAP_STRICT` is.
 */
const recordsEnabled = (records: boolean): boolean =>
  parseEnvironmentFlag(process.env[RECORDS_ENVIRONMENT_VARIABLE]) ?? records;

/**
 * Removes the record an earlier run wrote for the story, and resolves whether
 * records are on, so that a story that ends without one, such as when its
 * repeated capture fails, never shows an older outcome as this run's.
 */
const createPrepareRecord =
  (
    diagnosticsDir: string,
    records: boolean,
  ): BrowserCommand<PrepareRecordParams> =>
  async ({ project }, context): PrepareRecordResult => {
    if (!recordsEnabled(records)) {
      return false;
    }
    await fs.rm(
      resolveCaptureRecordPath(
        diagnosticsDir,
        storyDiagnosticsSegments(project, context),
        path,
      ),
      { force: true },
    );
    return true;
  };

/**
 * Writes the capture record of the story, replacing one an earlier run
 * wrote, and resolves with its path. Any code on the page can call a
 * command, so it only ever writes one `.json` file per story under
 * `<diagnostics.dir>/records/`.
 */
const createWriteRecord =
  (
    diagnosticsDir: string,
    records: boolean,
  ): BrowserCommand<WriteRecordParams> =>
  async ({ project }, context, content): WriteRecordResult => {
    if (!recordsEnabled(records)) {
      throw new Error('Capture records are turned off.');
    }
    if (typeof content !== 'string') {
      throw new TypeError('A capture record must be a string.');
    }
    const file = resolveCaptureRecordPath(
      diagnosticsDir,
      storyDiagnosticsSegments(project, context),
      path,
    );
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
    return file;
  };

/**
 * Writes the warnings of the run to each diagnostics directory and prints
 * them as one summary. A directory without warnings loses the list a previous
 * run left there, so the file never describes an older run.
 */
const flushWarnings = async (vitest: Vitest): Promise<void> => {
  const messages = new Set<string>();
  // Messages of the checks strict mode turns into failures
  const strictMessages = new Set<string>();
  const files: string[] = [];
  // A file that cannot be written or removed is reported rather than thrown:
  // a reporter error fails a run whose tests all passed.
  const failures: string[] = [];
  for (const dir of diagnosticsDirs) {
    const file = path.join(dir, WARNINGS_FILENAME);
    const warnings = [...(collected.get(dir)?.values() ?? [])];
    for (const warning of warnings) {
      messages.add(warning.message);
      if (STRICT_SCREENSHOT_CHECK_NAMES.includes(warning.check)) {
        strictMessages.add(warning.message);
      }
    }
    try {
      if (warnings.length === 0) {
        await fs.rm(file, { force: true });
      } else {
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(file, `${JSON.stringify(warnings, null, 2)}\n`);
        files.push(file);
      }
    } catch (error) {
      failures.push(
        `[storycap-testrun] Could not ${warnings.length === 0 ? 'remove' : 'write'} ${file}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  if (messages.size > 0) {
    const listed =
      files.length > 0 ? `, also listed in ${files.join(', ')}` : '';
    let strictHint: string[] = [];
    if (strictMessages.size === messages.size) {
      strictHint = [
        `Set ${STRICT_ENVIRONMENT_VARIABLE}=1 to fail the stories that have them.`,
      ];
    } else if (strictMessages.size > 0) {
      strictHint = [
        `Set ${STRICT_ENVIRONMENT_VARIABLE}=1 to fail the stories that have a warning of the ${STRICT_SCREENSHOT_CHECK_NAMES.map((check) => `\`${check}\``).join(' or ')} check. The other warnings depend on timing or on what the story means to show, and never fail a story.`,
      ];
    }
    vitest.logger.warn(
      [
        '',
        `[storycap-testrun] ${messages.size} ${messages.size === 1 ? 'warning' : 'warnings'}${listed}:`,
        ...[...messages].map((message) => `- ${message}`),
        ...strictHint,
        '',
      ].join('\n'),
    );
  }
  for (const failure of failures) {
    vitest.logger.warn(failure);
  }
};

/**
 * Prints the summary after the tests of each run, watch-mode reruns included.
 * Added to the resolved reporters rather than through the `reporters` option,
 * which would replace the reporter Vitest picks by default.
 */
const createWarningsReporter = (vitest: Vitest): Reporter => {
  const reporter: Reporter = {
    onTestRunStart: () => {
      collected.clear();
    },
    onTestRunEnd: async () => {
      await flushWarnings(vitest);
    },
  };
  warningsReporters.add(reporter);
  return reporter;
};

type Rect = { x: number; y: number; width: number; height: number };

/**
 * One tile of a full-page image, in CSS px of the image. `part` is the piece
 * of it the window could scroll into view, and `image` that piece; the rest
 * lies beyond the end of the page.
 */
type Chunk = { tile: Rect; part: Rect | null; image: string | null };

const intersect = (a: Rect, b: Rect): Rect | null => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

/**
 * Moves the real mouse to `pointer`, a position in the story's window, or off
 * the page when it is `null`
 */
const movePointer = async (
  page: BrowserCommandContext['page'],
  iframeBox: Rect,
  { pointer }: { pointer: Pointer | null },
): Promise<void> => {
  await (pointer == null
    ? page.mouse.move(-1, -1)
    : page.mouse.move(iframeBox.x + pointer.x, iframeBox.y + pointer.y));
};

/**
 * Thrown by `captureFullPage` when the window can no longer scroll as far as
 * it could when the capture started: the page got smaller while the capture
 * scrolled through it, such as when an IntersectionObserver removes a header
 * once the page is scrolled.
 */
class PageShrankError extends Error {
  override name = 'PageShrankError';
}

/**
 * How many times a full-page screenshot is taken when the page keeps getting
 * smaller during the capture
 */
const FULL_PAGE_ATTEMPTS = 3;

/**
 * Reads how far the window can scroll now each way, as `setupPinnedElements`
 * does, and leaves it at `at`
 */
const measureScrollRange = async (
  frame: BrowserCommandContext['iframe'],
  at: { x: number; y: number },
): Promise<ScrollRange> =>
  frame.locator('body').evaluate((body, at) => {
    const view = body.ownerDocument.defaultView;
    if (view == null) return { min: at, max: at };
    const far = 1e7;
    view.scrollTo({ left: -far, top: -far, behavior: 'instant' });
    const min = { x: view.scrollX, y: view.scrollY };
    view.scrollTo({ left: far, top: far, behavior: 'instant' });
    const max = { x: view.scrollX, y: view.scrollY };
    view.scrollTo({ left: at.x, top: at.y, behavior: 'instant' });
    return { min, max };
  }, at);

/**
 * Measures the page as Playwright's own full-page screenshot measures it, so
 * that both give an image of the same size
 */
const measureScrollSize = async (
  frame: BrowserCommandContext['iframe'],
): Promise<{ width: number; height: number }> =>
  frame.locator('body').evaluate((body) => {
    const elements = [body as HTMLElement, body.ownerDocument.documentElement];
    return {
      width: Math.max(
        ...elements.flatMap((el) => [
          el.scrollWidth,
          el.offsetWidth,
          el.clientWidth,
        ]),
      ),
      height: Math.max(
        ...elements.flatMap((el) => [
          el.scrollHeight,
          el.offsetHeight,
          el.clientHeight,
        ]),
      ),
    };
  });

/**
 * Captures a full-page screenshot by scrolling through the iframe and stitching
 * viewport-sized clips using the browser's Canvas API. Content wider than the
 * viewport is covered by scrolling horizontally as well, tiling row by row.
 *
 * The image has the size and the coordinates of Playwright's own full-page
 * screenshot: it starts at the scroll origin, and its size can count content
 * the window cannot scroll to (a body that scrolls itself, `zoom` on the root,
 * a negative margin). That part is painted as the browser paints the canvas
 * beyond the page, in the background color.
 *
 * Scrolling starts the loads of lazy images below the first screen, and a
 * chunk is not held back for them, so the images and fonts still loading in
 * the part of the page a chunk shows are listed beside the image.
 */
async function captureFullPage(
  context: Parameters<BrowserCommand<TakeScreenshotParams>>[0],
  viewport: { width: number; height: number },
  scrollSize: { width: number; height: number },
  options: TakeScreenshotParams[1],
  signal: AbortSignal,
): Promise<{ image: Buffer; loading: string[] }> {
  signal.throwIfAborted();
  const chunks: Chunk[] = [];
  const loading = new Set<string>();
  const columns = Math.ceil(scrollSize.width / viewport.width);

  const token = crypto.randomUUID();
  const { background } = await prepareScroll(context.iframe, token);
  const { pointer } = options;
  try {
    if (pointer != null) {
      await noteHoveredElements(context.iframe, { pointer, token });
    }
    // Elements pinned to the viewport would otherwise be painted into every
    // chunk and appear once per chunk in the stitched image. They are held
    // where the screen the story left shows them, as Playwright's own
    // full-page screenshot does.
    const { start, facts, range } = await setupPinnedElements(context.iframe, {
      viewport,
      token,
    });

    try {
      for (
        let scrollY = 0;
        scrollY < scrollSize.height;
        scrollY += viewport.height
      ) {
        for (
          let scrollX = 0;
          scrollX < scrollSize.width;
          scrollX += viewport.width
        ) {
          // A capture that the test gave up on (its hook timed out) must not
          // scroll the page of the story that renders next.
          signal.throwIfAborted();
          const tile = {
            x: scrollX,
            y: scrollY,
            width: Math.min(viewport.width, scrollSize.width - scrollX),
            height: Math.min(viewport.height, scrollSize.height - scrollY),
          };
          const target = { x: range.min.x + scrollX, y: range.min.y + scrollY };
          // The browser clamps a scroll past the edge, so the requested offset
          // is read back rather than assumed: the last chunk sits at the
          // bottom/right edge of the viewport, not at its top/left.
          const { ratio, ...reached } = await context.iframe
            .locator('body')
            .evaluate((body, { x, y }) => {
              const view = body.ownerDocument.defaultView;
              // A story that sets `scroll-behavior: smooth` would otherwise
              // leave the read-back on the pre-scroll position.
              view?.scrollTo({ top: y, left: x, behavior: 'instant' });
              return {
                x: view?.scrollX ?? 0,
                y: view?.scrollY ?? 0,
                ratio: view?.devicePixelRatio ?? 1,
              };
            }, target);
          const visibleAt = (offset: { x: number; y: number }): Rect => ({
            x: offset.x - range.min.x,
            y: offset.y - range.min.y,
            width: viewport.width,
            height: viewport.height,
          });
          const visible = visibleAt(reached);
          const part = intersect(tile, visible);
          const expected = intersect(
            tile,
            visibleAt({
              x: clamp(target.x, range.min.x, range.max.x),
              y: clamp(target.y, range.min.y, range.max.y),
            }),
          );
          // What the window shows short of what it could show would be
          // painted as the background, a silently wrong image.
          if (
            (part?.width ?? 0) < (expected?.width ?? 0) - 0.5 ||
            (part?.height ?? 0) < (expected?.height ?? 0) - 0.5
          ) {
            signal.throwIfAborted();
            const now = await measureScrollRange(context.iframe, reached);
            if (
              now.max.x < range.max.x - 0.5 ||
              now.max.y < range.max.y - 0.5 ||
              now.min.x > range.min.x + 0.5 ||
              now.min.y > range.min.y + 0.5
            ) {
              throw new PageShrankError(
                `The page got smaller while the full-page screenshot scrolled through it: the window could scroll from ${range.min.x},${range.min.y} to ${range.max.x},${range.max.y} when the capture started, and only from ${now.min.x},${now.min.y} to ${now.max.x},${now.max.y} at the chunk at ${target.x},${target.y}.`,
              );
            }
            throw new Error(
              `The page did not scroll to ${target.x},${target.y} for a chunk of the full-page screenshot; it is at ${reached.x},${reached.y}. With its fixed and sticky elements held, the window could scroll from ${range.min.x},${range.min.y} to ${range.max.x},${range.max.y}, and the page measured ${scrollSize.width}x${scrollSize.height} in a ${viewport.width}x${viewport.height} viewport.`,
            );
          }
          if (part == null) {
            chunks.push({ tile, part: null, image: null });
            continue;
          }

          // Placement depends on where the page actually landed, so it happens
          // after the scroll and before the clip is taken.
          await applyPinnedInsets(
            context.iframe,
            token,
            facts.map((fact) => computeChunkInsets(fact, { start, reached })),
          );

          const iframeBox = await context.page
            .locator('iframe[data-vitest]')
            .boundingBox();
          if (!iframeBox) {
            throw new Error(
              'Could not determine iframe position for full-page screenshot',
            );
          }

          if (pointer != null) {
            // Where the mouse was over, or where it can hover the same
            // elements; off the page when the chunk shows none of them.
            await movePointer(context.page, iframeBox, {
              pointer:
                pointerInChunk({ pointer, start, reached, viewport }) ??
                (await findHoveredPoint(context.iframe, { token, viewport })),
            });
          }

          // A `scale: 'css'` image has a pixel for each CSS px, which the clip
          // is already aligned to.
          const clip = alignClipToDevicePixels({
            part,
            visible,
            ratio: options.scale === 'css' ? 1 : ratio,
          });
          const chunkBuf = await context.page.screenshot({
            clip: {
              x: iframeBox.x + clip.x,
              y: iframeBox.y + clip.y,
              width: clip.width,
              height: clip.height,
            },
            animations: 'disabled',
            caret: 'hide',
            ...(options.omitBackground != null && {
              omitBackground: options.omitBackground,
            }),
            ...(options.scale != null && { scale: options.scale }),
            ...(options.type != null && { type: options.type }),
          });

          // After the take, which leaves its timing as it was, and when the
          // page has rendered what the scroll reached, such as an image an
          // IntersectionObserver adds a frame later. An image that finished
          // loading during the take may be in the chunk, and is not listed.
          // A failed read must not fail the capture.
          const stillLoading = await readLoadingInView(context.iframe).catch(
            () => [],
          );
          for (const name of stillLoading) {
            loading.add(name);
          }
          chunks.push({
            tile,
            part,
            image: Buffer.from(chunkBuf).toString('base64'),
          });
        }
      }
    } finally {
      // A failed chunk must not leave the story rewritten for the assertions
      // that run after the capture.
      await restorePinnedElements(context.iframe, token);
    }
  } finally {
    try {
      await restoreScroll(context.iframe, token);
    } finally {
      // A capture the test gave up on leaves the mouse to `screenshot()`,
      // which moves it off the page before the next story renders; putting it
      // back later would hover that story's elements.
      if (pointer != null && !signal.aborted) {
        // Back over what it hovered, as the story left it; a failed move must
        // not hide why the capture failed.
        await context.page
          .locator('iframe[data-vitest]')
          .boundingBox()
          .then((iframeBox) =>
            iframeBox == null
              ? undefined
              : movePointer(context.page, iframeBox, { pointer }),
          )
          .catch(() => {});
      }
      if (pointer != null) {
        await forgetHoveredElements(context.iframe, token).catch(() => {});
      }
    }
  }
  signal.throwIfAborted();

  // Stitch chunks using browser-native Canvas API (no external dependency)
  const mimeType = `image/${options.type ?? 'png'}`;
  const stitchedB64 = await context.page.evaluate(
    async ({ chunks: tiles, columns: cols, mime, fill }) => {
      // Sizing the canvas from the decoded chunks rather than the CSS-pixel
      // viewport keeps the stitched image correct under a `deviceScaleFactor`
      // other than 1, where each chunk comes back scaled.
      const decoded = await Promise.all(
        tiles.map(({ image }, index) =>
          image == null
            ? Promise.resolve(null)
            : new Promise<HTMLImageElement>((resolve, reject) => {
                const img = new Image();
                img.onload = () => resolve(img);
                img.onerror = () =>
                  reject(
                    new Error(`Failed to decode screenshot chunk ${index}.`),
                  );
                img.src = `data:${mime};base64,${image}`;
              }),
        ),
      );

      // The first tile starts at the scroll origin, so it is always taken.
      const first = decoded[0]!;
      const ratio = first.naturalWidth / tiles[0]!.part!.width;
      const isWhole = (index: number): boolean => {
        const { tile, part } = tiles[index]!;
        return part?.width === tile.width && part.height === tile.height;
      };
      const sizeOf = (index: number) => {
        const img = decoded[index];
        if (img != null && isWhole(index)) {
          return { width: img.naturalWidth, height: img.naturalHeight };
        }
        const { tile } = tiles[index]!;
        return {
          width: Math.round(tile.width * ratio),
          height: Math.round(tile.height * ratio),
        };
      };
      const widths = tiles.slice(0, cols).map((_, col) => sizeOf(col).width);
      const heights: number[] = [];
      for (let index = 0; index < tiles.length; index += cols) {
        heights.push(sizeOf(index).height);
      }

      const canvas = document.createElement('canvas');
      canvas.width = widths.reduce((sum, width) => sum + width, 0);
      canvas.height = heights.reduce((sum, height) => sum + height, 0);
      const ctx = canvas.getContext('2d')!;

      let y = 0;
      heights.forEach((height, row) => {
        let x = 0;
        widths.forEach((width, col) => {
          const index = row * cols + col;
          const img = decoded[index];
          if (!isWhole(index)) {
            for (const color of fill) {
              ctx.fillStyle = color;
              ctx.fillRect(x, y, width, height);
            }
          }
          if (img != null) {
            const { tile, part } = tiles[index]!;
            const left = x + Math.round((part!.x - tile.x) * ratio);
            const top = y + Math.round((part!.y - tile.y) * ratio);
            ctx.clearRect(left, top, img.naturalWidth, img.naturalHeight);
            ctx.drawImage(img, left, top);
          }
          x += width;
        });
        y += height;
      });

      // A canvas past the browser's maximum dimensions yields an empty data URL,
      // which would otherwise be written out as a zero-byte screenshot.
      // Chromium encodes WebP losslessly only at quality 1; its default is
      // lossy, unlike the chunks Playwright captured.
      const encoded = canvas
        .toDataURL(mime, mime === 'image/webp' ? 1 : undefined)
        .split(',')[1];
      if (!encoded) {
        throw new Error(
          `Failed to encode a ${canvas.width}x${canvas.height} full-page screenshot; the canvas likely exceeds the browser's maximum size.`,
        );
      }
      return encoded;
    },
    {
      chunks,
      columns,
      mime: mimeType,
      // The page is drawn over the browser's own white unless the background
      // is left out.
      fill: [
        ...(options.omitBackground === true ? [] : ['#ffffff']),
        background,
      ],
    },
  );

  return { image: Buffer.from(stitchedB64, 'base64'), loading: [...loading] };
}

// The temporary files the take command wrote, resolved, and the only files
// the move command moves.
const writtenScreenshots = new Set<string>();

const takesInFlight = new Set<Promise<unknown>>();

// What each temporary file's last take found still loading in a part of the
// page while it scrolled, until the capture reads it.
const loadingDuringTakes = new Map<string, string[]>();

// The takes that the page can still stop, by resolved temporary file.
const abortableTakes = new Map<string, AbortController>();

/**
 * Wraps the take command so that `removeLeftoverScreenshots` can wait for the
 * takes still running.
 */
const trackTakes =
  (
    take: BrowserCommand<TakeScreenshotParams>,
  ): BrowserCommand<TakeScreenshotParams> =>
  async (context, filepath, options): TakeScreenshotResult => {
    const taking = Promise.resolve(take(context, filepath, options));
    takesInFlight.add(taking);
    try {
      return await taking;
    } finally {
      takesInFlight.delete(taking);
    }
  };

/**
 * Removes the temporary files no capture moved or removed. After a hook
 * timeout in the last story of a test file, the take still running writes
 * its file after the page has gone, so the page never asks to remove it.
 */
const removeLeftoverScreenshots = async (): Promise<void> => {
  await Promise.allSettled(takesInFlight);
  // Each path stays registered until its removal ends, so that the `exit`
  // listener below still covers it if the process exits meanwhile.
  await Promise.all(
    [...writtenScreenshots].map(async (filepath) => {
      await fs.rm(filepath, { force: true });
      writtenScreenshots.delete(filepath);
    }),
  );
};

// On Ctrl-C or SIGTERM Vitest calls `process.exit()` without closing, so
// `onClose` never runs; only a synchronous `exit` listener still can. It
// must not throw, which would replace the exit code Vitest chose.
process.once('exit', () => {
  for (const filepath of writtenScreenshots) {
    try {
      rmSync(filepath, { force: true });
    } catch {
      // A file that cannot be removed now stays; the others are still removed.
    }
  }
});

/**
 * Creates a browser command that takes screenshots.
 * The iframe wrapper CSS is already adjusted by prepareViewport before this
 * runs, and the viewport it resolved is the one the capture is taken at.
 */
const createTakeScreenshot =
  (pluginViewport?: Size): BrowserCommand<TakeScreenshotParams> =>
  async (context, filepath, options): TakeScreenshotResult => {
    // The checked string is the one written, for the same reason as in
    // `removeScreenshot`.
    const resolved = path.resolve(filepath);
    // Matched against the resolved paths rather than by its name alone:
    // `isTemporaryScreenshotFilepath` also splits at a backslash, which on
    // POSIX is part of a file name, so `index.html\.storycap-1.tmp` would pass.
    const siblings = resolvedScreenshotsByDir.get(path.dirname(resolved));
    if (
      siblings == null ||
      ![...siblings].some((sibling) =>
        isTemporaryScreenshotFilepath(resolved, sibling),
      )
    ) {
      throw new Error(
        `Cannot take a screenshot to "${filepath}": it is not a temporary file beside a screenshot path this plugin resolved.`,
      );
    }
    const controller = new AbortController();
    abortableTakes.set(resolved, controller);
    try {
      const viewport =
        captureStates.get(context.page)?.viewport ??
        resolveCaptureViewport({
          override: options.viewport,
          storybookViewport: null,
          pluginViewport,
          pageViewport: context.page.viewportSize(),
        });

      let buffer: Buffer | undefined;
      let loading: string[] = [];

      if (options.fullPage === false) {
        // Viewport-only capture via clip on the orchestrator page
        await context.page.evaluate(() => window.scrollTo(0, 0));

        const iframeBox = await context.page
          .locator('iframe[data-vitest]')
          .boundingBox();
        if (!iframeBox) {
          throw new Error(
            'Could not determine iframe position for viewport screenshot',
          );
        }

        buffer = Buffer.from(
          await context.page.screenshot({
            animations: 'disabled',
            caret: 'hide',
            clip: {
              x: iframeBox.x,
              y: iframeBox.y,
              width: iframeBox.width,
              height: iframeBox.height,
            },
            ...(options.omitBackground != null && {
              omitBackground: options.omitBackground,
            }),
            ...(options.scale != null && { scale: options.scale }),
            ...(options.type != null && { type: options.type }),
          }),
        );
      } else {
        // Full-page capture: stitch if content exceeds viewport in either
        // axis. A page that got smaller while the capture scrolled through
        // it is measured and taken again: its chunks would not line up.
        let scrollSize = await measureScrollSize(context.iframe);
        for (
          let attempt = 1;
          scrollSize.height > viewport.height ||
          scrollSize.width > viewport.width;
          attempt++
        ) {
          try {
            const captured = await captureFullPage(
              context,
              viewport,
              scrollSize,
              options,
              controller.signal,
            );
            buffer = captured.image;
            loading = captured.loading;
            break;
          } catch (error) {
            if (!(error instanceof PageShrankError)) throw error;
            controller.signal.throwIfAborted();
            if (attempt === FULL_PAGE_ATTEMPTS) {
              throw new Error(
                `${error.message} The page got smaller in each of ${FULL_PAGE_ATTEMPTS} full-page captures, so it probably changes when it is scrolled, such as with an IntersectionObserver that removes an element once the page is scrolled and puts it back at the top. Make the page keep its layout while it is scrolled, or set \`fullPage\` to \`false\`.`,
                { cause: error },
              );
            }
            scrollSize = await measureScrollSize(context.iframe);
          }
        }
        if (buffer == null) {
          // A take cut off while the page was measured, at the start or
          // after it got small enough to fit the viewport, must not take
          // the next story.
          controller.signal.throwIfAborted();
          const screenshotOptions: Parameters<
            ReturnType<typeof context.iframe.locator>['screenshot']
          >[0] = {
            animations: 'disabled',
            caret: 'hide',
          };
          if (options.omitBackground != null)
            screenshotOptions.omitBackground = options.omitBackground;
          if (options.scale != null) screenshotOptions.scale = options.scale;
          if (options.type != null) screenshotOptions.type = options.type;
          buffer = await context.iframe
            .locator('body')
            .screenshot(screenshotOptions);
        }
      }

      await fs.mkdir(path.dirname(resolved), { recursive: true });
      // Registered before writing, so that an exit during the write still
      // removes the partial file.
      writtenScreenshots.add(resolved);
      await fs.writeFile(resolved, buffer);
      loadingDuringTakes.set(resolved, loading);

      return Buffer.from(buffer).toString('base64');
    } finally {
      if (abortableTakes.get(resolved) === controller) {
        abortableTakes.delete(resolved);
      }
    }
  };

/**
 * Moves a temporary screenshot the take command wrote onto the screenshot path
 * `to` beside it, replacing any file there.
 */
const moveScreenshot: BrowserCommand<MoveScreenshotParams> = async (
  _context,
  from,
  to,
): MoveScreenshotResult => {
  const resolvedFrom = path.resolve(from);
  const resolvedTo = path.resolve(to);
  if (!writtenScreenshots.has(resolvedFrom)) {
    throw new Error(
      `Cannot move "${from}": it is not a temporary screenshot written by this plugin.`,
    );
  }
  if (
    !resolvedScreenshots.has(resolvedTo) ||
    !isTemporaryScreenshotFilepath(resolvedFrom, resolvedTo)
  ) {
    throw new Error(
      `Cannot move "${from}" to "${to}": it is not a temporary screenshot for that path.`,
    );
  }
  await fs.rename(resolvedFrom, resolvedTo);
  writtenScreenshots.delete(resolvedFrom);
};

/**
 * Stops the take running for a temporary screenshot path, at its next check.
 * Does nothing when no take is running for it.
 */
const abortScreenshot: BrowserCommand<AbortScreenshotParams> = async (
  _context,
  filepath,
): AbortScreenshotResult => {
  abortableTakes
    .get(path.resolve(filepath))
    ?.abort(new DOMException('The capture was aborted.', 'AbortError'));
};

/**
 * Removes a temporary screenshot the take command wrote, or the image at a
 * screenshot path in `resolvedScreenshots`. Any other path is left alone.
 */
const removeScreenshot: BrowserCommand<RemoveScreenshotParams> = async (
  _context,
  filepath,
): RemoveScreenshotResult => {
  // The checked string is the one removed: given `L/../X.png`, the file
  // system would follow a symbolic link `L` instead of dropping it.
  const resolved = path.resolve(filepath);
  if (writtenScreenshots.has(resolved) || resolvedScreenshots.has(resolved)) {
    await fs.rm(resolved, { force: true });
    writtenScreenshots.delete(resolved);
    loadingDuringTakes.delete(resolved);
  }
};

/**
 * Returns the images and fonts the last take of a temporary file found still
 * loading in a part of the page while it scrolled, and forgets them. Only a
 * file the take command wrote has any.
 */
const readLoadingDuringTake: BrowserCommand<
  ReadLoadingDuringTakeParams
> = async (_context, filepath): ReadLoadingDuringTakeResult => {
  const resolved = path.resolve(filepath);
  const loading = loadingDuringTakes.get(resolved) ?? [];
  loadingDuringTakes.delete(resolved);
  return loading;
};

/**
 * Configuration options for Vitest screenshot plugin
 */
export type VitestStorycapPluginOptions = {
  diagnostics?: ScreenshotDiagnosticsOptions;
  output?: ScreenshotOutputOptions<BrowserScreenshotContext>;
  viewport?: { width: number; height: number };
  /**
   * Captures a story at the viewport Storybook rendered it in, when
   * `@storybook/addon-vitest` applies one from `globals.viewport` or
   * `parameters.viewport.defaultViewport`.
   * A story's `parameters.screenshot.viewport` still wins, and stories without
   * a Storybook viewport use `viewport`.
   * @default false
   */
  storybookViewport?: boolean;
};

/**
 * Vitest plugin that adds screenshot capture commands to browser context
 */
export default function vitestStorycapPluginOptions(
  options: VitestStorycapPluginOptions = {},
): Plugin {
  const cwd = process.cwd();
  const opts = {
    ...options,
    output: {
      dir: path.join(cwd, '__screenshots__'),
      file: path.join('[file]', '[name].png'),
      ...options.output,
    },
  };
  const diagnosticsDir = path.resolve(
    // An empty string would resolve to the current directory.
    options.diagnostics?.dir || DEFAULT_DIAGNOSTICS_DIR,
  );
  const diagnosticsFailures = options.diagnostics?.failures ?? true;
  const diagnosticsRecords = options.diagnostics?.records ?? false;

  return {
    name: 'vitest:screenshot',
    config() {
      return {
        test: {
          provide: { storycapRecords: recordsEnabled(diagnosticsRecords) },
          browser: {
            commands: {
              resolveScreenshotFilepath: createResolveScreenshotFilepath(
                opts.output,
                options.output?.dir == null ? cwd : null,
              ),
              __storycap_takeScreenshot: trackTakes(
                createTakeScreenshot(opts.viewport),
              ),
              __storycap_moveScreenshot: moveScreenshot,
              __storycap_removeScreenshot: removeScreenshot,
              __storycap_readLoadingDuringTake: readLoadingDuringTake,
              __storycap_abortScreenshot: abortScreenshot,
              __storycap_prepareViewport: createPrepareViewport(opts),
              __storycap_restoreViewport: restoreViewport,
              __storycap_resetPointer: resetPointer,
              __storycap_warn: warn,
              __storycap_reportWarning: createReportWarning(diagnosticsDir),
              __storycap_readStrictEnvironment: readStrictEnvironment,
              __storycap_prepareDiagnostics: createPrepareDiagnostics(
                diagnosticsDir,
                diagnosticsFailures,
              ),
              __storycap_writeDiagnostics: createWriteDiagnostics(
                diagnosticsDir,
                diagnosticsFailures,
              ),
              __storycap_readRepeatEnvironment: readRepeatEnvironment,
              __storycap_prepareRepeat: createPrepareRepeat(
                diagnosticsDir,
                opts.output,
              ),
              __storycap_writeRepeatReport:
                createWriteRepeatReport(diagnosticsDir),
              __storycap_prepareRecord: createPrepareRecord(
                diagnosticsDir,
                diagnosticsRecords,
              ),
              __storycap_writeRecord: createWriteRecord(
                diagnosticsDir,
                diagnosticsRecords,
              ),
            },
          },
        },
      };
    },
    configureVitest({ vitest }) {
      // Watch mode keeps this module loaded, and each rerun is a run of its own.
      vitest.onTestsRerun(() => {
        warned.clear();
        owners.clear();
      });
      // Not on rerun as well: Vitest may start a rerun before the previous
      // run ends, and a capture still running would lose its temporary file.
      vitest.onClose(removeLeftoverScreenshots);
      diagnosticsDirs.add(diagnosticsDir);
      // Called once per project, and every project shares one summary. A
      // config change in watch mode resolves new reporters on the same
      // Vitest, so the check looks at them rather than at the instance.
      const { reporters } = vitest.config;
      if (
        !reporters.some(
          (reporter) =>
            typeof reporter === 'object' && warningsReporters.has(reporter),
        )
      ) {
        reporters.push(createWarningsReporter(vitest));
      }
    },
  };
}
