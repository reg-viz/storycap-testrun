import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { TestContext } from '@storybook/test-runner';
import { getStoryContext } from '@storybook/test-runner';
import {
  createScreenshotFunction,
  DEFAULT_DIAGNOSTICS_DIR,
  extendResourceTimingBuffer,
  inspectCapture,
  inspectCapturePage,
  inspectPage,
  parseEnvironmentFlag,
  RECORDS_ENVIRONMENT_VARIABLE,
  resolveCaptureRecordPath,
  resolveFailureDiagnosticsDir,
  resolveScreenshotFilepath,
  STRICT_ENVIRONMENT_VARIABLE,
  type CaptureRecordsAdapter,
  type FailureDiagnosticsAdapter,
  type ScreenshotAdapter,
  type ScreenshotDiagnosticsOptions,
  type ScreenshotOutputOptions,
} from '@storycap-testrun/internal';
import type { Page, ViewportSize } from 'playwright';
import type { NodeScreenshotContext } from './context';
import { createAnimationsHook } from './hooks/animation';
import { createMaskingHook } from './hooks/masking';
import { createRemovalHook } from './hooks/removal';
import type { NodeScreenshotOptions } from './options';
import {
  readMetrics,
  waitForLoadingResources,
  waitForStable,
} from './wait-for-stable';

// Jest loads this module once per test file, so a message repeats at most
// once per story file rather than once per run.
const warned = new Set<string>();

/**
 * Prints a warning on stderr. Jest prints a `console.warn` from a test with a
 * code frame of the calling line, which for this package is a whole minified
 * bundle line.
 */
const printWarning = (message: string): void => {
  process.stderr.write(`[storycap-testrun] ${message}\n`);
};

/**
 * Creates the part of the adapter that diagnoses a failed capture, writing to
 * `<dir>/failures/<story id>/`. With `failures` off it neither removes nor
 * writes anything, and only compares the frames of a capture that matched
 * after a retake.
 */
const createDiagnosticsAdapter = (
  { dir, failures }: Required<ScreenshotDiagnosticsOptions>,
  getPendingRequests: () => string[] | null,
): FailureDiagnosticsAdapter<Page, NodeScreenshotContext> => {
  const storyDir = (context: NodeScreenshotContext) =>
    resolveFailureDiagnosticsDir(dir, [context.id], path);
  return {
    prepare: async (context) => {
      if (!failures) {
        return false;
      }
      await fs.rm(storyDir(context), { recursive: true, force: true });
      return true;
    },
    inspectPage: (page, request) => page.evaluate(inspectPage, request),
    readMetrics,
    getPendingRequests,
    encodeFrame: (data: Buffer) => data.toString('base64'),
    write: async (_page, context, files) => {
      if (!failures) {
        throw new Error('Failure diagnostics are turned off.');
      }
      const target = storyDir(context);
      await fs.mkdir(target, { recursive: true });
      return Promise.all(
        files.map(async ({ name, content, encoding }) => {
          const file = path.join(target, name);
          await fs.writeFile(file, Buffer.from(content, encoding));
          return file;
        }),
      );
    },
  };
};

/**
 * Creates the part of the adapter that writes a capture record to
 * `<dir>/records/<story id>.json`
 */
const createRecordsAdapter = (
  dir: string,
  getPendingRequests: () => string[] | null,
): CaptureRecordsAdapter<Page, NodeScreenshotContext> => ({
  prepare: async (context) => {
    await fs.rm(resolveCaptureRecordPath(dir, [context.id], path), {
      force: true,
    });
    return true;
  },
  // Raised only now, after the first story of the page rendered, since the
  // test-runner renders it before `screenshot()` is called; that story's
  // record says so in `requestsCut` when the default buffer was already full.
  inspectPage: async (page) => {
    await page.evaluate(extendResourceTimingBuffer);
    return page.evaluate(inspectCapturePage);
  },
  getPendingRequests,
  write: async (_page, context, content) => {
    const file = resolveCaptureRecordPath(dir, [context.id], path);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
    return file;
  },
});

/**
 * Creates screenshot adapter for Node.js environment with Storybook test-runner integration.
 * Failures are diagnosed only when `diagnostics` is passed with `failures` on,
 * and captures are recorded only when it is passed with `records` on.
 * TODO: unit test
 */
export const createNodeScreenshotAdapter = (
  output: Required<ScreenshotOutputOptions<NodeScreenshotContext>>,
  diagnostics?: Required<ScreenshotDiagnosticsOptions>,
): ScreenshotAdapter<Page, TestContext, NodeScreenshotContext> => {
  // The size to put back after a capture that resized the page. The adapter
  // is created for each capture, so this never carries over between stories.
  let previousViewport: ViewportSize | null = null;
  let pendingRequests: string[] | null = null;
  // Read once per capture: both the `screenshot` parameters and the keys
  // next to them come from it.
  let storyParameters: Promise<Record<string, any>> | null = null;
  const readStoryParameters = (page: Page, context: TestContext) => {
    storyParameters ??= getStoryContext(page, context).then(
      ({ parameters }) => parameters,
    );
    return storyParameters;
  };

  return {
    createContext: (context) => ({
      id: context.id,
      title: context.title,
      name: context.name,
    }),

    // test-runner 0.21 and later set it when calling `postVisit` after the
    // play function threw; earlier versions never set it.
    hasFailed: (context) => context.hasFailure === true,

    // Jest does not expose the test timeout to the test, so `--testTimeout`
    // cannot be read and the limit follows the test-runner's default.
    getDefaultStabilityTimeout: () => ({
      timeout: 12_000,
      basis:
        '80% of the 15000 ms default test timeout of @storybook/test-runner; if you raised `--testTimeout`, raise this too',
    }),

    getParameters: async (page, context) =>
      (await readStoryParameters(page, context))['screenshot'] ?? {},

    getParameterKeys: async (page, context) =>
      Object.keys(await readStoryParameters(page, context)),

    resolveFilepath: async (context) =>
      resolveScreenshotFilepath(output, context, path),

    createHash: async (data) => {
      return createHash('sha256').update(data).digest('hex');
    },

    waitForStable: async (page, context, options) => {
      await waitForStable(page, context, options, (requests) => {
        pendingRequests = requests;
      });
    },

    waitForLoadingResources,

    inspectCapture: (page) => page.evaluate(inspectCapture),

    takeScreenshot: async (page, filepath, options) => {
      const data = await page.screenshot({
        path: filepath,
        animations: 'disabled',
        caret: 'hide',
        fullPage: options.fullPage,
        omitBackground: options.omitBackground,
        scale: options.scale,
        type: options.type,
      });
      return data;
    },

    isValidSelector: async (page, selector) =>
      page.evaluate((value) => {
        try {
          document.createDocumentFragment().querySelector(value);
          return true;
        } catch {
          return false;
        }
      }, selector),

    removeScreenshot: async (_page, filepath) => {
      await fs.rm(filepath, { force: true });
    },

    prepareCapture: async (page, _context, viewport) => {
      if (
        viewport == null ||
        (viewport.width == null && viewport.height == null)
      ) {
        return;
      }
      const previous = page.viewportSize();
      const current =
        previous ??
        (await page.evaluate(() => ({
          width: window.innerWidth,
          height: window.innerHeight,
        })));
      const next = {
        width: viewport.width ?? current.width,
        height: viewport.height ?? current.height,
      };
      if (next.width === current.width && next.height === current.height) {
        return;
      }
      try {
        await page.setViewportSize(next);
      } catch (error) {
        // Playwright records the size before the browser rejects it, so later
        // captures would read the rejected size back from `viewportSize()`.
        if (previous != null) {
          await page.setViewportSize(previous).catch(() => {});
        }
        throw error;
      }
      previousViewport = previous;
    },

    cleanupCapture: async (page) => {
      const previous = previousViewport;
      previousViewport = null;
      if (previous != null) {
        await page.setViewportSize(previous);
      }
    },

    createAnimationsHook,
    createRemovalHook,
    createMaskingHook,

    countElements: (page, selector) =>
      page.evaluate((s) => document.querySelectorAll(s).length, selector),

    reportWarning: ({ message }) => {
      if (!warned.has(message)) {
        warned.add(message);
        printWarning(message);
      }
    },

    readStrictEnvironment: () => process.env[STRICT_ENVIRONMENT_VARIABLE],

    ...(diagnostics != null && {
      diagnostics: createDiagnosticsAdapter(diagnostics, () => pendingRequests),
    }),

    ...(diagnostics?.records === true && {
      records: createRecordsAdapter(diagnostics.dir, () => pendingRequests),
    }),
  };
};

/**
 * Resolves the `diagnostics` option of `screenshot()`: failures are recorded
 * unless it turns them off, and captures only when it or `STORYCAP_RECORDS`
 * turns them on
 */
export const resolveDiagnosticsOptions = (
  diagnostics: ScreenshotDiagnosticsOptions | undefined,
): Required<ScreenshotDiagnosticsOptions> => ({
  // An empty string would resolve to the current directory.
  dir: path.resolve(diagnostics?.dir || DEFAULT_DIAGNOSTICS_DIR),
  failures: diagnostics?.failures ?? true,
  records:
    parseEnvironmentFlag(process.env[RECORDS_ENVIRONMENT_VARIABLE]) ??
    diagnostics?.records ??
    false,
});

/**
 * Captures screenshot in Node.js environment using Playwright and Storybook test context
 */
export const screenshot = async (
  page: Page,
  context: TestContext,
  options: NodeScreenshotOptions = {},
): Promise<void> => {
  const output = {
    dir: path.join(process.cwd(), '__screenshots__'),
    file: path.join('[title]', '[name].png'),
    ...options.output,
  };

  const adapter = createNodeScreenshotAdapter(
    output,
    resolveDiagnosticsOptions(options.diagnostics),
  );
  const fn = createScreenshotFunction(adapter);

  await fn(page, context, options);
};
