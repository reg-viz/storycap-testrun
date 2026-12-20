import {
  createScreenshotFunction,
  describeStory,
  extendResourceTimingBuffer,
  inspectCapture,
  inspectCapturePage,
  inspectPage,
  type DefaultStabilityTimeout,
  type ScreenshotAdapter,
} from '@storycap-testrun/internal';
import type { RunnerTask, TestContext } from 'vitest';
import { inject } from 'vitest';
import type { BrowserPage } from 'vitest/browser';
import { commands, server } from 'vitest/browser';
import type { BrowserScreenshotContext } from './context';
import { createAnimationsHook } from './hooks/animation';
import { createMaskingHook } from './hooks/masking';
import { createRemovalHook } from './hooks/removal';
import { withStoryLayout } from './layout';
import type { BrowserScreenshotOptions } from './options';
import { getPointer, trackPointer } from './pointer';
import { readRepeatSettings, repeatScreenshot } from './repeat';
import type {
  AbortScreenshotParams,
  AbortScreenshotResult,
  MoveScreenshotParams,
  MoveScreenshotResult,
  RemoveScreenshotParams,
  RemoveScreenshotResult,
  PrepareDiagnosticsParams,
  PrepareDiagnosticsResult,
  PrepareRepeatParams,
  PrepareRepeatResult,
  ReadLoadingDuringTakeParams,
  ReadLoadingDuringTakeResult,
  ReadRepeatEnvironmentParams,
  ReadRepeatEnvironmentResult,
  PrepareRecordParams,
  PrepareRecordResult,
  PrepareViewportParams,
  PrepareViewportResult,
  ReadStrictEnvironmentParams,
  ReadStrictEnvironmentResult,
  ResetPointerParams,
  ResetPointerResult,
  ReportWarningParams,
  ReportWarningResult,
  ResolveScreenshotFilepathParams,
  ResolveScreenshotFilepathResult,
  RestoreViewportParams,
  RestoreViewportResult,
  TakeScreenshotParams,
  TakeScreenshotResult,
  WarnParams,
  WarnResult,
  WriteDiagnosticsParams,
  WriteDiagnosticsResult,
  WriteRepeatReportParams,
  WriteRepeatReportResult,
  WriteRecordParams,
  WriteRecordResult,
} from './vitest-plugin';
import {
  readMetrics,
  waitForLoadingResources,
  waitForStable,
} from './wait-for-stable';

// At import, from the setup file, since a play function hovers before the
// first capture.
trackPointer(window);

// At import, from the setup file, rather than when records are found on at
// the first capture: by then the first story of the file has rendered, and
// one loading hundreds of images has already filled the default buffer. Not
// with records off, since a page that reads its own entries would render
// differently.
if (inject('storycapRecords') === true) {
  extendResourceTimingBuffer();
}

declare module 'vitest/browser' {
  interface BrowserCommands {
    resolveScreenshotFilepath: (
      ...params: ResolveScreenshotFilepathParams
    ) => ResolveScreenshotFilepathResult;
    __storycap_takeScreenshot: (
      ...params: TakeScreenshotParams
    ) => TakeScreenshotResult;
    __storycap_abortScreenshot: (
      ...params: AbortScreenshotParams
    ) => AbortScreenshotResult;
    __storycap_moveScreenshot: (
      ...params: MoveScreenshotParams
    ) => MoveScreenshotResult;
    __storycap_removeScreenshot: (
      ...params: RemoveScreenshotParams
    ) => RemoveScreenshotResult;
    __storycap_readLoadingDuringTake: (
      ...params: ReadLoadingDuringTakeParams
    ) => ReadLoadingDuringTakeResult;
    __storycap_prepareViewport: (
      ...params: PrepareViewportParams
    ) => PrepareViewportResult;
    __storycap_restoreViewport: (
      ...params: RestoreViewportParams
    ) => RestoreViewportResult;
    __storycap_resetPointer: (
      ...params: ResetPointerParams
    ) => ResetPointerResult;
    __storycap_warn: (...params: WarnParams) => WarnResult;
    __storycap_reportWarning: (
      ...params: ReportWarningParams
    ) => ReportWarningResult;
    __storycap_readStrictEnvironment: (
      ...params: ReadStrictEnvironmentParams
    ) => ReadStrictEnvironmentResult;
    __storycap_prepareDiagnostics: (
      ...params: PrepareDiagnosticsParams
    ) => PrepareDiagnosticsResult;
    __storycap_writeDiagnostics: (
      ...params: WriteDiagnosticsParams
    ) => WriteDiagnosticsResult;
    __storycap_readRepeatEnvironment: (
      ...params: ReadRepeatEnvironmentParams
    ) => ReadRepeatEnvironmentResult;
    __storycap_prepareRepeat: (
      ...params: PrepareRepeatParams
    ) => PrepareRepeatResult;
    __storycap_writeRepeatReport: (
      ...params: WriteRepeatReportParams
    ) => WriteRepeatReportResult;
    __storycap_prepareRecord: (
      ...params: PrepareRecordParams
    ) => PrepareRecordResult;
    __storycap_writeRecord: (...params: WriteRecordParams) => WriteRecordResult;
  }
}

type TestContextWithStory = TestContext & {
  story: {
    id: string;
    storyName: string;
    parameters: Record<string, any>;
    globals?: Record<string, any>;
    /** Renders the story again and runs its play function */
    run?: () => Promise<unknown>;
  };
};

/**
 * Validates that test context contains Storybook story information
 */
function assertTestContextWithStory(
  context: unknown,
): asserts context is TestContextWithStory {
  // Vitest builds the test context as a function object, while a context made
  // by hand is a plain object; both have to pass.
  if (
    context == null ||
    (typeof context !== 'object' && typeof context !== 'function')
  ) {
    throw new Error(
      'The test context is not an object. Make sure to run the test in a Storybook environment.',
    );
  }
  if (!('story' in context)) {
    throw new Error(
      'The test context does not contain story information. Make sure to run the test in a Storybook environment.',
    );
  }
  if (!('id' in (context as any).story)) {
    throw new Error(
      'The test context story information does not contain an `id`.',
    );
  }
  if (!('storyName' in (context as any).story)) {
    throw new Error(
      'The test context story information does not contain a `storyName`.',
    );
  }
  if (!('parameters' in (context as any).story)) {
    throw new Error(
      'The test context story information does not contain `parameters`.',
    );
  }
}

// Path separators, characters Windows rejects in a file name, and control
// characters. `output.file` is joined to `output.dir`, so a raw display name
// like `a/b` would add a directory and `../x` would leave `output.dir`.
const UNSAFE_FILENAME_CHARACTERS = /[/\\<>:"|?*\p{Cc}]/gu;

/**
 * Makes a story name safe to use as one segment of a file path
 */
export const toSafeFilename = (value: string): string => {
  const safe = value.replace(UNSAFE_FILENAME_CHARACTERS, '_');
  return safe === '.' || safe === '..' ? safe.replaceAll('.', '_') : safe;
};

// Storybook's Vitest transform names the test after the story, except for a
// story with `.test()` children: it becomes a suite named after the story plus
// two spaces, holding a `base story` test and one test per child.
const STORY_SUITE_SUFFIX = '  ';

/**
 * Returns the display name of the story the test was generated from
 */
const getStoryDisplayName = (task: TestContext['task']): string => {
  const suite = task.suite;
  if (
    suite != null &&
    suite !== task.file &&
    suite.name.endsWith(STORY_SUITE_SUFFIX)
  ) {
    return suite.name.slice(0, -STORY_SUITE_SUFFIX.length);
  }
  return task.name;
};

/**
 * Returns the name of the `.test()` child the test runs, or `''` for a story
 * without children and for the base test of a story with them
 */
const getChildTestName = (context: TestContextWithStory): string => {
  // The story id is the same in the base test and every child. Storybook's
  // Vitest transform appends `:<test name slug>` to it in `meta.storyId` for a
  // child only.
  const meta: object | undefined = context.task.meta;
  const storyId = meta != null && 'storyId' in meta ? meta.storyId : undefined;
  if (
    typeof storyId === 'string' &&
    storyId.startsWith(`${context.story.id}:`)
  ) {
    return context.task.name;
  }
  return '';
};

/**
 * Whether the test, or a suite holding it, runs concurrently with its siblings
 */
const runsConcurrently = (task: TestContext['task']): boolean => {
  for (
    let current: RunnerTask | undefined = task;
    current != null;
    current = current.suite
  ) {
    if (current.concurrent === true) {
      return true;
    }
  }
  return false;
};

// The commands `screenshot()` calls, all registered by the storycap plugin.
// Vitest generates `commands` with one entry per registered command, so a
// missing plugin leaves these keys out, and calling one fails with only a
// minified "is not a function" error.
const PLUGIN_COMMANDS = [
  'resolveScreenshotFilepath',
  '__storycap_takeScreenshot',
  '__storycap_moveScreenshot',
  '__storycap_abortScreenshot',
  '__storycap_removeScreenshot',
  '__storycap_readLoadingDuringTake',
  '__storycap_prepareViewport',
  '__storycap_restoreViewport',
  '__storycap_resetPointer',
  '__storycap_warn',
  '__storycap_reportWarning',
  '__storycap_readStrictEnvironment',
  '__storycap_prepareDiagnostics',
  '__storycap_writeDiagnostics',
  '__storycap_readRepeatEnvironment',
  '__storycap_prepareRepeat',
  '__storycap_writeRepeatReport',
  '__storycap_prepareRecord',
  '__storycap_writeRecord',
] as const;

/**
 * Throws when the storycap Vitest plugin is not registered in the project
 */
const assertPluginCommandsRegistered = (story: string): void => {
  const missing = PLUGIN_COMMANDS.filter((name) => !(name in commands));
  if (missing.length === 0) {
    return;
  }
  throw new Error(
    `Cannot capture ${story}: the storycap Vitest plugin is not registered in this Vitest project, so its browser commands (${missing.map((name) => `\`${name}\``).join(', ')}) do not exist. Add \`storycap()\` from '@storycap-testrun/browser/vitest-plugin' to the \`plugins\` of the Vitest project that runs the Storybook tests.`,
  );
};

/**
 * Fails the test when it finishes while `screenshot()` is still running,
 * which happens when the hook calling it neither awaits nor returns it. Vitest
 * then renders the next story while this capture runs.
 */
const failIfUnawaited = (
  context: TestContextWithStory,
  story: string,
  isRunning: () => boolean,
): void => {
  const check = () => {
    // A hook that timed out aborts the signal, and Vitest reports the timeout.
    if (isRunning() && !context.signal.aborted) {
      throw new Error(
        `Cannot capture ${story}: \`screenshot()\` was still running when the test finished, because the hook that calls it does not wait for it. The next story renders while it captures, so its image is missing or shows another story. Await it, or return its promise from the hook: \`afterEach(async (context) => { await screenshot(page, context); })\`.`,
      );
    }
  };
  try {
    context.onTestFinished(check);
  } catch {
    // Vitest refuses to register inside an `onTestFinished` or
    // `onTestFailed` handler. Failing there would break a correct setup, so a
    // capture called from one goes unchecked.
  }
};

// The frame size `@storybook/addon-vitest` sets when it applies no viewport.
const ADDON_VITEST_DEFAULT_FRAME = { width: 1200, height: 900 };

/**
 * Returns the size of the frame the story rendered in when Storybook applied
 * a viewport to it, or `null` when it did not. The viewport is picked the way
 * `@storybook/addon-vitest` picks the one it applies before the story runs,
 * and the size is read from the frame rather than resolved again from the
 * viewport options.
 */
export const getStorybookViewport = (
  story: TestContextWithStory['story'],
): { width: number; height: number } | null => {
  const parameter = story.parameters?.['viewport'] ?? {};
  const global = story.globals?.['viewport'] ?? {};
  if (parameter.disable || parameter.disabled) {
    return null;
  }
  if (!global.value && !parameter.defaultViewport) {
    return null;
  }
  const { innerWidth: width, innerHeight: height } = window;
  // addon-vitest keeps the default frame for a viewport name it does not
  // know, and the Storybook 11 version no longer reads `defaultViewport`.
  // The parameters cannot tell whether it applied one, the frame can; a
  // named viewport of exactly this size is captured at the plugin viewport.
  if (
    width === ADDON_VITEST_DEFAULT_FRAME.width &&
    height === ADDON_VITEST_DEFAULT_FRAME.height
  ) {
    return null;
  }
  return { width, height };
};

// Vitest's `hookTimeout` covers the whole `afterEach` that calls
// `screenshot()`, so the rest is left for `delay`, the retakes and the hooks
// that run after the wait.
const STABILITY_TIMEOUT_SHARE = 0.8;

// The most the teardown hooks wait for a take that the abort stopped, which
// ends after the chunk in flight.
const SETTLE_TAKE_LIMIT = 1000;

// Vitest's default `hookTimeout` in browser mode
const DEFAULT_HOOK_TIMEOUT = 30_000;

/**
 * Returns the default time limit for the wait for the page to settle: 80% of
 * Vitest's `hookTimeout`. A `hookTimeout` of 0 or less runs hooks without a
 * limit, and the limit is then taken from Vitest's default instead.
 */
export const getDefaultStabilityTimeout = (
  hookTimeout: number,
): DefaultStabilityTimeout => {
  if (Number.isFinite(hookTimeout) && hookTimeout > 0) {
    return {
      timeout: Math.floor(hookTimeout * STABILITY_TIMEOUT_SHARE),
      basis: `80% of the Vitest \`hookTimeout\` of ${hookTimeout} ms`,
      runnerTimeout: hookTimeout,
    };
  }
  return {
    timeout: DEFAULT_HOOK_TIMEOUT * STABILITY_TIMEOUT_SHARE,
    basis: `80% of the ${DEFAULT_HOOK_TIMEOUT} ms default Vitest \`hookTimeout\`, since the configured \`hookTimeout\` of ${hookTimeout} sets no limit`,
  };
};

/**
 * Creates screenshot adapter for Vitest browser environment with Storybook integration
 * TODO: unit test
 */
export const createBrowserScreenshotAdapter = ({
  storybookViewport = null,
}: {
  /** From `getStorybookViewport`, read before the capture resizes the frame. */
  storybookViewport?: { width: number; height: number } | null;
} = {}): ScreenshotAdapter<
  BrowserPage,
  TestContextWithStory,
  BrowserScreenshotContext
> => {
  // The adapter is created for each capture, so this never carries over
  // between stories.
  let pendingRequests: string[] | null = null;
  let taking: Promise<unknown> | null = null;
  let lastTakePath: string | null = null;
  return {
    createContext: (context) => {
      const testName = toSafeFilename(getChildTestName(context));
      // `resolveScreenshotFilename` substitutes keys in this order, and a later
      // key is also substituted inside an earlier value. The display name and
      // the test name are free text, so they come last; only `[displayName]` or
      // `[testName]` written in an earlier value is still substituted.
      return {
        id: context.story.id,
        file: context.task.file.name,
        name:
          testName === ''
            ? context.story.storyName
            : `${context.story.storyName}/${testName}`,
        displayName: toSafeFilename(getStoryDisplayName(context.task)),
        testName,
      };
    },

    getParameters: (_, context) =>
      context.story.parameters?.['screenshot'] ?? {},

    getParameterKeys: (_, context) =>
      Object.keys(context.story.parameters ?? {}),

    // In `afterEach` this is the state of the current attempt: Vitest resets it
    // before each retry, so a story that passes on retry is still captured.
    hasFailed: (context) => context.task.result?.state === 'fail',

    // Vitest aborts it when the hook calling `screenshot()` times out, and then
    // renders the next story while this capture would still be running.
    getSignal: (context) => context.signal,

    getDefaultStabilityTimeout: () =>
      getDefaultStabilityTimeout(server.config.hookTimeout),

    resolveFilepath: async (context) => {
      return commands.resolveScreenshotFilepath(context);
    },

    createHash: async (data) => {
      const binary = atob(data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const buffer = await window.crypto.subtle.digest('SHA-256', bytes);

      return Array.from(new Uint8Array(buffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    },

    waitForStable: async (_, context, options) => {
      await waitForStable(context, options, (requests) => {
        pendingRequests = requests;
      });
    },

    waitForLoadingResources: (_page, options) =>
      waitForLoadingResources(options),

    inspectCapture: () => inspectCapture(),

    takeScreenshot: async (_page, filepath, options) => {
      const { signal } = options;
      signal?.throwIfAborted();
      // The command runs in Node and cannot see the signal, and a full-page
      // take that goes on after the hook timed out keeps scrolling the page of
      // the next story.
      const stop = () => {
        commands.__storycap_abortScreenshot(filepath).catch(() => {});
      };
      signal?.addEventListener('abort', stop, { once: true });
      lastTakePath = filepath;
      const take = commands.__storycap_takeScreenshot(filepath, {
        fullPage: options.fullPage,
        pointer: getPointer(),
        omitBackground: options.omitBackground,
        scale: options.scale,
        type: options.type,
        viewport: options.viewport,
      });
      taking = take;
      try {
        return await take;
      } finally {
        signal?.removeEventListener('abort', stop);
        if (taking === take) {
          taking = null;
        }
      }
    },

    readLoadingDuringTake: async () =>
      lastTakePath == null
        ? []
        : commands.__storycap_readLoadingDuringTake(lastTakePath),

    settleTake: async () => {
      if (taking == null) {
        return;
      }
      // A take that does not answer must not hold the teardown hooks back.
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        taking.catch(() => {}),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, SETTLE_TAKE_LIMIT);
        }),
      ]);
      clearTimeout(timer);
    },

    moveScreenshot: async (_page, from, to) => {
      await commands.__storycap_moveScreenshot(from, to);
    },

    removeScreenshot: async (_page, filepath) => {
      await commands.__storycap_removeScreenshot(filepath);
    },

    prepareCapture: async (_page, _context, viewport) => {
      // Vitest 5 checks whether the first command argument is a Locator with
      // `'selector' in args[0]`, which throws on `null`, so the values travel
      // in an object rather than as arguments that may be `null`.
      await commands.__storycap_prepareViewport({
        viewport,
        storybookViewport,
      });
    },

    cleanupCapture: async () => {
      await commands.__storycap_restoreViewport();
    },

    createAnimationsHook,
    createRemovalHook,
    createMaskingHook,

    // The masking hook assigns the color to `style.background`, so a gradient
    // works too; checking it as a `color` would reject one.
    isValidMaskColor: (_page, color) => CSS.supports('background', color),

    isValidSelector: (_page, selector) => {
      try {
        document.createDocumentFragment().querySelector(selector);
        return true;
      } catch {
        return false;
      }
    },

    countElements: (_page, selector) =>
      document.querySelectorAll(selector).length,

    warn: async (message) => {
      await commands.__storycap_warn(message);
    },

    reportWarning: async (warning) => {
      await commands.__storycap_reportWarning(warning);
    },

    readStrictEnvironment: () => commands.__storycap_readStrictEnvironment(),

    diagnostics: {
      prepare: (context) => commands.__storycap_prepareDiagnostics(context),
      inspectPage: (_page, request) => inspectPage(request),
      readMetrics: () => readMetrics(),
      getPendingRequests: () => pendingRequests,
      // A take resolves with the image as base64 already.
      encodeFrame: (data: string) => data,
      write: (_page, context, files) =>
        commands.__storycap_writeDiagnostics(context, files),
    },

    records: {
      prepare: (context) => commands.__storycap_prepareRecord(context),
      // The story renders in this window, so the page is read here.
      inspectPage: async () => inspectCapturePage(),
      getPendingRequests: () => pendingRequests,
      write: (_page, context, content) =>
        commands.__storycap_writeRecord(context, content),
    },
  };
};

/**
 * Captures screenshot in Vitest browser environment using Storybook test context
 */
export const screenshot = async (
  page: BrowserPage,
  context: TestContext,
  options: BrowserScreenshotOptions = {},
): Promise<void> => {
  const startedAt = performance.now();
  assertTestContextWithStory(context);
  // Read before the first `await`, as `createScreenshotFunction` reads it: a
  // signal aborted already belongs to an earlier failure of this test, and
  // one that aborts during a wait here is this call's own hook timeout.
  const signal = context.signal?.aborted ? undefined : context.signal;

  const storybookViewport = getStorybookViewport(context.story);
  const { layout, ...screenshotOptions } = options;
  const createAdapter = () => {
    const adapter = createBrowserScreenshotAdapter({ storybookViewport });
    return layout === true
      ? withStoryLayout(adapter, context.story.parameters['layout'])
      : adapter;
  };
  const story = describeStory(createAdapter().createContext(context));

  assertPluginCommandsRegistered(story);

  // Stories in one file render into one shared document, so concurrent tests
  // would each capture whichever story rendered last and still pass.
  if (runsConcurrently(context.task)) {
    // A report or record of an earlier run would otherwise sit next to this
    // error.
    const adapter = createAdapter();
    const ctx = adapter.createContext(context);
    await adapter.diagnostics?.prepare(ctx).catch(() => {});
    await adapter.records?.prepare(ctx).catch(() => {});
    throw new Error(
      `Cannot capture ${story}: its test runs concurrently with other tests in the same file, and those stories render into one shared page, so every screenshot would show whichever story rendered last. Run the Storybook tests in sequence: do not pass \`--sequence.concurrent\`, and set \`sequence.concurrent\` to \`false\` in the Vitest project that runs them (Vitest 4 reads it only from the root config).`,
    );
  }

  // Registered before the first `await`, which is as far as an un-awaited
  // call gets before its hook returns.
  let running = true;
  failIfUnawaited(context, story, () => running);

  try {
    // A story that fails before `createScreenshotFunction`, or whose repeat
    // ends before a capture or fails after one, writes no record of its own,
    // so the earlier record is removed then: what is left is never a
    // `captured` record of a story that failed. Each repeated capture
    // rewrites the record.
    const adapter = createAdapter();
    const ctx = adapter.createContext(context);
    const removeRecord = async () => {
      await adapter.records?.prepare(ctx).catch(() => {});
    };
    const repeat = await readRepeatSettings().catch(async (error: unknown) => {
      await removeRecord();
      throw error;
    });
    // `createScreenshotFunction` would take a signal aborted by now for an
    // earlier failure, and go on capturing the next story's page.
    if (signal?.aborted) {
      await removeRecord();
      if (repeat == null) {
        // What `createScreenshotFunction` removes first, so that a story whose
        // hook timed out keeps no image or report of an earlier run.
        await adapter.diagnostics?.prepare(ctx).catch(() => false);
        const params = await Promise.resolve(
          adapter.getParameters(page, context),
        ).catch(() => null);
        if (params?.skip !== true) {
          await adapter
            .resolveFilepath(ctx)
            .then((filepath) => adapter.removeScreenshot?.(page, filepath))
            .catch(() => {});
        }
      }
      signal.throwIfAborted();
    }
    if (repeat != null) {
      const { run } = context.story;
      await removeRecord();
      await repeatScreenshot({
        page,
        context,
        options: screenshotOptions,
        settings: repeat,
        createAdapter,
        rerender: run == null ? undefined : () => run.call(context.story),
        getStabilityTimeout: (left) => {
          const limit = getDefaultStabilityTimeout(left);
          return {
            ...limit,
            basis: `80% of the ${left} ms left of the Vitest \`hookTimeout\` of ${server.config.hookTimeout} ms when this capture of the repeated capture started`,
          };
        },
        startedAt,
        signal,
      }).catch(async (error: unknown) => {
        await removeRecord();
        throw error;
      });
      return;
    }
    const fn = createScreenshotFunction(createAdapter());
    // Vitest keeps the real mouse where the last story left it, and the next
    // story on the page renders under it. Resetting after the capture rather
    // than before keeps a hover that this story's own play function set up.
    try {
      await fn(page, context, screenshotOptions);
    } catch (error) {
      // A failed reset must not hide why the capture itself failed.
      await commands.__storycap_resetPointer().catch(() => {});
      throw error;
    }
    await commands.__storycap_resetPointer().catch(async (error: unknown) => {
      await removeRecord();
      throw error;
    });
  } finally {
    running = false;
  }
};
