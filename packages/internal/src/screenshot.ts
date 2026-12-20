import type { CaptureRecorder, CaptureRecordsAdapter } from './capture-record';
import {
  createCaptureRecorder,
  imageState,
  normalizeUrl,
} from './capture-record';
import type { ScreenshotContext } from './context';
import type { ScreenshotWarning } from './diagnostics';
import {
  parseEnvironmentFlag,
  STRICT_ENVIRONMENT_VARIABLE,
} from './diagnostics';
import {
  MetricsTimeoutError,
  RetakeExceededError,
  ScreenshotCheckError,
  StabilityTimeoutError,
} from './error';
import type {
  FailureDiagnostics,
  FailureDiagnosticsAdapter,
  FailureDiagnosticsFile,
} from './failure-diagnostics';
import {
  FAILURE_OBSERVATION_DURATION,
  FAILURE_REPORT_FILENAME,
  renderFailureDiagnosticsMarkdown,
  summarizeFailureDiagnostics,
} from './failure-diagnostics';
import { describeRegion } from './format';
import type { ScreenshotHook } from './hook';
import { createHookProcessor } from './hook';
import type { CaptureContent } from './inspect-capture';
import type {
  FrameComparison,
  InspectPageRequest,
  InspectPageResult,
  PageActivity,
} from './inspect-page';
import type {
  ScreenshotFlakinessParameters,
  ScreenshotParameters,
  ScreenshotMaskConfig,
  ScreenshotViewportConfig,
} from './parameters';
import { resolveScreenshotParameters } from './parameters';
import { sleep, type RequiredDeep } from './utility';
import type { ScreenshotCheckName } from './validate';
import {
  describeSetting,
  describeStory,
  findMisspelledParameterName,
  isMisspelledParametersKey,
  SCREENSHOT_PARAMETERS_KEY,
  STRICT_SCREENSHOT_CHECK_NAMES,
  validateFlakinessRetries,
  validateNetworkOptions,
  validateScreenshotParameters,
  validateStabilityTimeout,
  type ScreenshotSettingSource,
} from './validate';
import { STABLE_METRIC_NAMES } from './wait-for-stable';

/**
 * Configuration for screenshot output directory and filename
 */
export type ScreenshotOutputOptions<Context extends ScreenshotContext> = {
  dir?: string;
  file?: string | ((context: Context) => string);
};

/**
 * Configuration for screenshot image properties
 */
export type ScreenshotImageOptions = {
  fullPage?: boolean;
  omitBackground?: boolean;
  scale?: 'css' | 'device';
};

/**
 * Configuration for page metrics monitoring during screenshot capture
 */
export type ScreenshotMetricsOptions = {
  enabled?: boolean;
  retries?: number;
};

/**
 * Configuration for screenshot retake behavior to handle flaky captures
 */
export type ScreenshotRetakeOptions = {
  enabled?: boolean;
  interval?: number;
  retries?: number;
};

/**
 * Configuration for waiting on in-flight requests before screenshot capture.
 * The request wait is Chromium only; `enabled` and `timeout` also govern the
 * check for images and fonts still loading, which runs in every browser.
 */
export type ScreenshotNetworkOptions = {
  enabled?: boolean;
  quietPeriod?: number;
  timeout?: number;
  minimumWait?: boolean;
};

/**
 * Combined configuration for handling screenshot flakiness through metrics, network and retakes
 */
export type ScreenshotFlakinessOptions = {
  metrics?: ScreenshotMetricsOptions;
  network?: ScreenshotNetworkOptions;
  retake?: ScreenshotRetakeOptions;
  /**
   * Time limit in milliseconds for the wait for the page to settle before a
   * capture (page load, in-flight requests, metrics monitoring, and the check
   * for images and fonts still loading before preCapture), not counting
   * `delay` or the retakes. A story that has not settled by then fails with
   * `StabilityTimeoutError`. Left `undefined`, the package's default applies,
   * which is shorter than the test runner's own timeout.
   */
  timeout?: number | undefined;
};

/**
 * Complete configuration options for screenshot operations
 */
export type ScreenshotOptions<Page, Context extends ScreenshotContext> = {
  /**
   * Captures a story whose test already failed, as when its play function
   * threw or an assertion failed. Off by default, since the image shows a
   * broken state that should not become a baseline.
   */
  captureFailed?: boolean;
  flakiness?: ScreenshotFlakinessOptions;
  hooks?: ScreenshotHook<Page, Context>[];
  image?: ScreenshotImageOptions;
  /**
   * Fails the story on what is otherwise a warning: a `mask` or `remove`
   * selector that matches nothing, or a misspelled parameter name. The
   * `STORYCAP_STRICT` environment variable wins over this option.
   */
  strict?: boolean;
};

/**
 * Screenshot options with all defaults applied
 */
export type ResolvedScreenshotOptions<
  Page,
  Context extends ScreenshotContext,
> = RequiredDeep<ScreenshotOptions<Page, Context>>;

const defaultPartialScreenshotOptions = {
  captureFailed: false,
  flakiness: {
    metrics: {
      enabled: true,
      retries: 1000,
    },
    network: {
      enabled: true,
      quietPeriod: 500,
      timeout: 10_000,
      minimumWait: true,
    },
    retake: {
      enabled: true,
      interval: 100,
      retries: 10,
    },
  },
  hooks: [],
  image: {
    fullPage: true,
    omitBackground: false,
    scale: 'device',
  },
  strict: false,
} satisfies ScreenshotOptions<any, any>;

/**
 * Resolves screenshot options by applying defaults recursively
 * TODO: unit test
 */
export const resolveScreenshotOptions = <
  Page,
  Context extends ScreenshotContext,
>(
  options: ScreenshotOptions<Page, Context>,
): ResolvedScreenshotOptions<Page, Context> => {
  return {
    ...defaultPartialScreenshotOptions,
    ...options,
    flakiness: {
      ...defaultPartialScreenshotOptions.flakiness,
      ...options.flakiness,
      metrics: {
        ...defaultPartialScreenshotOptions.flakiness?.metrics,
        ...options.flakiness?.metrics,
      },
      network: {
        ...defaultPartialScreenshotOptions.flakiness?.network,
        ...options.flakiness?.network,
      },
      retake: {
        ...defaultPartialScreenshotOptions.flakiness?.retake,
        ...options.flakiness?.retake,
      },
      timeout: options.flakiness?.timeout,
    },
    image: {
      ...defaultPartialScreenshotOptions.image,
      ...options.image,
    },
  };
};

/**
 * Applies a story's `flakiness` parameter over the resolved `flakiness`
 * option, key by key within `metrics`, `network` and `retake`, and `timeout`.
 * A key the story leaves out or sets to `null` keeps the option's value.
 */
const mergeFlakinessParameters = (
  options: RequiredDeep<ScreenshotFlakinessOptions>,
  parameters: ScreenshotFlakinessParameters | null,
): RequiredDeep<ScreenshotFlakinessOptions> => {
  const metrics = parameters?.metrics;
  const network = parameters?.network;
  const retake = parameters?.retake;
  return {
    metrics: {
      enabled: metrics?.enabled ?? options.metrics.enabled,
      retries: metrics?.retries ?? options.metrics.retries,
    },
    network: {
      enabled: network?.enabled ?? options.network.enabled,
      quietPeriod: network?.quietPeriod ?? options.network.quietPeriod,
      timeout: network?.timeout ?? options.network.timeout,
      minimumWait: network?.minimumWait ?? options.network.minimumWait,
    },
    retake: {
      enabled: retake?.enabled ?? options.retake.enabled,
      interval: retake?.interval ?? options.retake.interval,
      retries: retake?.retries ?? options.retake.retries,
    },
    timeout: parameters?.timeout ?? options.timeout,
  };
};

// Path separators are excluded so that `[` and `]` in different path segments
// are not read as one placeholder.
const PLACEHOLDER_PATTERN = /\[[^[\]/\\]+\]/g;

/**
 * Throws when `template` holds a `[xxx]` placeholder that is not a key of
 * `context`. Only the template is checked, not the substituted result, so
 * brackets inside a value (a story file under `app/[slug]/`) do not raise it.
 */
const assertKnownPlaceholders = (
  template: string,
  context: ScreenshotContext,
): void => {
  const keys = Object.keys(context);
  const unknown = [
    ...new Set(Array.from(template.matchAll(PLACEHOLDER_PATTERN), (m) => m[0])),
  ].filter((placeholder) => !keys.includes(placeholder.slice(1, -1)));
  if (unknown.length === 0) {
    return;
  }
  const supported = keys.map((key) => `[${key}]`).join(', ');
  throw new Error(
    `Unknown placeholder${unknown.length > 1 ? 's' : ''} ${unknown.join(', ')} in \`output.file\` ${JSON.stringify(template)}. Supported placeholders: ${supported}. To write brackets literally, pass a function as \`output.file\`.`,
  );
};

/**
 * Resolves screenshot filename by substituting context placeholders or calling
 * function. A string template holding a placeholder that is not a key of
 * `context` throws, since it would otherwise be written literally.
 */
export const resolveScreenshotFilename = <Context extends ScreenshotContext>(
  output: Required<ScreenshotOutputOptions<Context>>,
  context: Context,
): string => {
  if (typeof output.file === 'string') {
    assertKnownPlaceholders(output.file, context);
    // A replacer function keeps a `$` in a value from being read as a
    // replacement pattern. Keys are still substituted one after another, not
    // in one pass, because an earlier value holding `[name]` (a `[name]`
    // folder in a story path) is substituted again today, and existing
    // baselines are written at those paths.
    return Object.entries(context).reduce(
      (acc, [key, value]) => acc.replaceAll(`[${key}]`, () => String(value)),
      output.file,
    );
  }

  return output.file(context);
};

/**
 * Image format a screenshot file is written in
 */
export type ScreenshotImageType = 'png' | 'jpeg' | 'webp';

const IMAGE_TYPE_BY_EXTENSION = new Map<string, ScreenshotImageType>([
  ['.png', 'png'],
  ['.jpeg', 'jpeg'],
  ['.jpg', 'jpeg'],
  ['.jpe', 'jpeg'],
  ['.jfif', 'jpeg'],
  ['.jfi', 'jpeg'],
  ['.jif', 'jpeg'],
  ['.webp', 'webp'],
]);

/**
 * Returns the image format named by the extension of `filepath`, compared
 * case-insensitively, or `null` when it has no extension or one naming no
 * supported format.
 */
export const getScreenshotImageType = (
  filepath: string,
): ScreenshotImageType | null => {
  const basename = filepath.slice(
    Math.max(filepath.lastIndexOf('/'), filepath.lastIndexOf('\\')) + 1,
  );
  const dot = basename.lastIndexOf('.');
  if (dot < 0) {
    return null;
  }
  return IMAGE_TYPE_BY_EXTENSION.get(basename.slice(dot).toLowerCase()) ?? null;
};

let warnedUnsupportedExtension = false;

/**
 * Warns that `filepath` will be written as PNG because its extension names no
 * supported format, once per loaded copy of this module. Call it in the test
 * runner's process: Vitest loads one copy there for the whole run, while Jest
 * (behind the test-runner) loads one per test file.
 */
export const warnIfUnsupportedImageExtension = (filepath: string): void => {
  if (warnedUnsupportedExtension || getScreenshotImageType(filepath) != null) {
    return;
  }
  warnedUnsupportedExtension = true;
  console.warn(
    `[storycap-testrun] "${filepath}" does not end in .png, .jpg, .jpeg or .webp, so it is written as PNG data. Name screenshot files with one of these extensions; other files named this way are not reported.`,
  );
};

/**
 * The parts of Node's `path` module that `resolveScreenshotFilepath` uses.
 * They are passed in because this package also runs in the browser, where
 * `node:path` cannot be imported.
 */
export type ScreenshotPathModule = {
  join: (...paths: string[]) => string;
  relative: (from: string, to: string) => string;
  isAbsolute: (path: string) => boolean;
  sep: string;
};

/**
 * Resolves the path a screenshot is written to by joining `output.dir` and the
 * resolved `output.file`. An absolute `output.file` is nested under
 * `output.dir`, as `path.join` does. Throws when the joined path falls outside
 * `output.dir`, for example through `..` in a story title, and warns once when
 * its extension names no supported image format.
 */
export const resolveScreenshotFilepath = <Context extends ScreenshotContext>(
  output: Required<ScreenshotOutputOptions<Context>>,
  context: Context,
  path: ScreenshotPathModule,
): string => {
  const filename = resolveScreenshotFilename(output, context);
  const filepath = path.join(output.dir, filename);
  const relative = path.relative(output.dir, filepath);
  if (
    relative === '' ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error(
      `Screenshot path ${JSON.stringify(filepath)} falls outside \`output.dir\` ${JSON.stringify(output.dir)}: \`output.file\` resolved to ${JSON.stringify(filename)} for story ${JSON.stringify(context.id)}, which is not a file inside \`output.dir\`. A \`..\` segment in the template or in a placeholder value (such as a story title or a test file outside the project root), a Windows drive letter, or an empty file name causes this. Pass a function as \`output.file\` that returns a relative path inside \`output.dir\`.`,
    );
  }
  warnIfUnsupportedImageExtension(filepath);
  return filepath;
};

/**
 * Options `ScreenshotAdapter.waitForStable` receives, with defaults applied
 */
export type WaitForStableOptions = Omit<
  RequiredDeep<ScreenshotFlakinessOptions>,
  'retake' | 'timeout'
> & { signal?: AbortSignal };

const directoryOf = (filepath: string): string =>
  filepath.slice(
    0,
    Math.max(filepath.lastIndexOf('/'), filepath.lastIndexOf('\\')) + 1,
  );

const TEMPORARY_FILENAME = /^\.storycap-[a-z0-9]+\.tmp$/;

/**
 * Returns a path in the directory of `filepath` for an image that has not
 * passed the retake check yet. The same directory keeps the final rename on
 * one file system, and the random part keeps two captures apart. The name
 * does not repeat the output file name, which could then pass the file
 * system's 255-byte limit on a name.
 */
const createTemporaryFilepath = (filepath: string): string =>
  `${directoryOf(filepath)}.storycap-${Math.random().toString(36).slice(2, 10).padEnd(8, '0')}.tmp`;

/**
 * Returns whether `temporaryFilepath` has the shape of a temporary path for an
 * image not verified yet, and, given an output path `filepath`, whether it is
 * in that path's directory, so that an adapter can refuse to move a file out
 * of the directory it was taken in.
 */
export const isTemporaryScreenshotFilepath = (
  temporaryFilepath: string,
  filepath: string = temporaryFilepath,
): boolean => {
  const directory = directoryOf(filepath);
  return (
    temporaryFilepath.startsWith(directory) &&
    TEMPORARY_FILENAME.test(temporaryFilepath.slice(directory.length))
  );
};

/**
 * The time limit for the wait for the page to settle when neither the
 * `flakiness.timeout` option nor the story sets one
 */
export type DefaultStabilityTimeout = {
  /** The limit in milliseconds */
  timeout: number;
  /**
   * How the limit was chosen, for the error a story that does not settle
   * fails with, e.g. "80% of the Vitest `hookTimeout` of 30000 ms"
   */
  basis: string;
  /**
   * The test runner's own timeout in milliseconds, of which `timeout` is a
   * share. A failure is diagnosed only in what is left of it, so that the
   * runner's timeout does not replace the error.
   */
  runnerTimeout?: number;
};

export type RetakeScreenshotTakeFn<T> = () => Promise<T>;
export type RetakeScreenshotHashFn<T> = (data: T) => Promise<string>;

/**
 * Retakes screenshot until two consecutive captures produce identical images.
 * Once `signal` aborts, no further capture is taken and it rejects with the signal's reason.
 * TODO: unit test
 */
export const retakeScreenshotIfNeeded = async <T>(
  take: RetakeScreenshotTakeFn<T>,
  hash: RetakeScreenshotHashFn<T>,
  options: Pick<RequiredDeep<ScreenshotFlakinessOptions>, 'retake'>,
  signal?: AbortSignal,
): Promise<T> => {
  if (!options.retake.enabled) {
    signal?.throwIfAborted();
    return await take();
  }

  let latest = '';
  for (let i = 0; i < options.retake.retries; i++) {
    signal?.throwIfAborted();
    const data = await take();
    const base64 = await hash(data);
    if (base64 === latest) {
      return data;
    } else {
      if (latest !== '') {
        await sleep(options.retake.interval);
      }
      latest = base64;
    }
  }

  throw new RetakeExceededError('Failed to capture stable screenshot');
};

/**
 * Adapter interface that bridges platform-specific implementations with core screenshot logic
 */
export type ScreenshotAdapter<
  Page,
  TContext,
  SContext extends ScreenshotContext,
> = {
  /**
   * Creates screenshot context from test framework context
   */
  createContext: (context: TContext) => SContext;

  /**
   * Extracts screenshot parameters from page and test context
   */
  getParameters: (
    page: Page,
    context: TContext,
  ) => Promise<ScreenshotParameters> | ScreenshotParameters;

  /**
   * Returns the keys of the story's whole `parameters` object, to report a
   * key that misspells `screenshot`. Without it, they are not checked.
   */
  getParameterKeys?: (
    page: Page,
    context: TContext,
  ) => Promise<string[]> | string[];

  /**
   * Resolves absolute filepath for screenshot output
   */
  resolveFilepath: (context: SContext) => Promise<string>;

  /**
   * Creates hash from screenshot data for duplicate detection
   */
  createHash: (data: any) => Promise<string>;

  /**
   * Returns whether the story's test already failed when the capture starts,
   * as when its play function threw or an assertion failed. Such a story is
   * not captured unless the `captureFailed` option is set. Without it, every
   * story is captured.
   */
  hasFailed?: (context: TContext) => boolean;

  /**
   * Returns a signal that aborts when the test framework gives up on the
   * current capture (e.g., the hook calling it timed out). Once it aborts,
   * the capture stops at the next step and writes nothing more.
   */
  getSignal?: (context: TContext) => AbortSignal | undefined;

  /**
   * Returns the default time limit for the wait for the page to settle,
   * shorter than the test runner's own timeout, so that a story that never
   * settles fails with `StabilityTimeoutError` naming it rather than with the
   * runner's timeout.
   */
  getDefaultStabilityTimeout: () => DefaultStabilityTimeout;

  /**
   * Waits for the page to finish loading and rendering before screenshot
   * capture. Rejecting with `MetricsTimeoutError`, or with a `RangeError` for
   * a metrics `retries` count below the minimum, lets the error name the story
   * and the setting.
   */
  waitForStable: (
    page: Page,
    context: SContext,
    options: WaitForStableOptions,
  ) => Promise<void>;

  /**
   * Takes actual screenshot with specified options and writes it to `filepath`.
   * `type` is the format named by the output path's extension, which
   * `filepath` does not carry when it is a temporary path (see `moveScreenshot`).
   * `viewport` carries the per-story viewport override, if any. `signal`
   * aborts when the test framework gives up on the capture; a take that goes
   * on after that changes the page of the next story, so it should stop.
   */
  takeScreenshot: (
    page: Page,
    filepath: string,
    options: RequiredDeep<ScreenshotImageOptions> & {
      type: ScreenshotImageType;
      viewport: ScreenshotViewportConfig | null;
      signal?: AbortSignal | undefined;
    },
  ) => Promise<any>;

  /**
   * Resolves with the images and fonts the last take found still loading in
   * the part of the page it showed, for a take that scrolls the page and so
   * starts loads (lazy images) after `waitForLoadingResources` ended. Read
   * once the takes passed, for the `unloadedResource` check. Without it, a
   * take is not checked for them.
   */
  readLoadingDuringTake?: () => Promise<string[]>;

  /**
   * Moves the image a take wrote at `from` to `to`, replacing any file there.
   * With it, every take writes to a temporary path next to the output path,
   * and only an image that passed the retake check is moved to the output
   * path. Without it, every take writes to the output path itself.
   */
  moveScreenshot?: (page: Page, from: string, to: string) => Promise<void>;

  /**
   * Removes the file at `filepath`, if any. Called with the output path when
   * a capture starts, so that an image from an earlier run does not stay
   * there when this capture fails, when its parameters are rejected, and
   * when a story is not captured because it already failed (see
   * `hasFailed`), and with the path a take wrote to (the
   * temporary path with `moveScreenshot`, the output path without it) when
   * the capture fails before its image is verified. Without it, a failed
   * capture leaves the output path as it was.
   */
  removeScreenshot?: (page: Page, filepath: string) => Promise<void>;

  /**
   * Creates hook that ends CSS animations at once and disables transitions during screenshot capture
   */
  createAnimationsHook: () => ScreenshotHook<Page, SContext>;

  /**
   * Creates hook that removes elements matching selector
   */
  createRemovalHook: (selector: string) => ScreenshotHook<Page, SContext>;

  /**
   * Creates hook that masks elements with colored overlays
   */
  createMaskingHook: (
    config: Required<ScreenshotMaskConfig>,
  ) => ScreenshotHook<Page, SContext>;

  /**
   * Returns whether the page accepts `color` as the background of a mask box.
   * Without it, a `mask` color is checked only to be a non-empty string.
   */
  isValidMaskColor?: (page: Page, color: string) => Promise<boolean> | boolean;

  /**
   * Returns whether the page parses `selector` as a CSS selector.
   * Without it, `mask` and `remove` selectors are checked only to be non-empty strings.
   */
  isValidSelector?: (
    page: Page,
    selector: string,
  ) => Promise<boolean> | boolean;

  /**
   * Counts the elements matching `selector`, to report a `mask` or `remove`
   * selector that matches nothing. Without it, selectors are not checked.
   */
  countElements?: (page: Page, selector: string) => Promise<number> | number;

  /**
   * Prints a warning where the test run shows it, once per run for the same message.
   */
  warn?: (message: string) => Promise<void> | void;

  /**
   * Reports a warning of a check (see `ScreenshotCheckName`) where the test
   * run shows it. How often a repeated message is shown is up to the adapter.
   * Without it, the message goes to `warn`.
   */
  reportWarning?: (
    warning: ScreenshotWarning<SContext>,
  ) => Promise<void> | void;

  /**
   * Returns the value of the `STORYCAP_STRICT` environment variable in the
   * test runner's process, read only when a check finds something.
   */
  readStrictEnvironment?: () =>
    | Promise<string | undefined>
    | string
    | undefined;

  /**
   * Waits up to `timeout` ms for images and web fonts in the page that are
   * still loading, and resolves with the ones still loading after it. Called
   * after `delay` and before the preCapture hooks while
   * `flakiness.network.enabled`, because an element that mounts after
   * `waitForStable` returns starts its requests too late for that wait.
   * Also called with a `timeout` of 0 only to list them: after the
   * preCapture hooks while `flakiness.network.enabled` is `false`, for the
   * `unloadedResource` check, and when a capture fails, for its diagnostics.
   */
  waitForLoadingResources?: (
    page: Page,
    options: { timeout: number; signal?: AbortSignal },
  ) => Promise<string[]>;

  /**
   * Runs `inspectCapture` in the page. Without it, a capture is not checked
   * for an empty render or for images and fonts that failed to load.
   */
  inspectCapture?: (page: Page) => Promise<CaptureContent>;

  /**
   * Diagnoses a capture that fails because its page does not settle or its
   * retakes never match. Without it, such a failure is reported as before.
   * Its `inspectPage` and `encodeFrame` also locate what differed in a
   * capture that matched only after a retake, whether or not `prepare`
   * turns diagnosing failures on.
   */
  diagnostics?: FailureDiagnosticsAdapter<Page, SContext>;

  /**
   * Writes a record of every capture, for comparing two runs. Without it, no
   * record is written.
   */
  records?: CaptureRecordsAdapter<Page, SContext>;

  /**
   * Prepares the capture environment before hooks run (e.g., adjust viewport/iframe).
   * Called before hooks.setup() so that all user hooks see the correct layout.
   * `viewport` carries the per-story viewport override, if any.
   */
  prepareCapture?: (
    page: Page,
    context: SContext,
    viewport: ScreenshotViewportConfig | null,
  ) => Promise<void>;

  /**
   * Restores the capture environment after the full capture flow completes.
   * Always called in a finally block to guarantee cleanup even on errors.
   */
  cleanupCapture?: (page: Page, context: SContext) => Promise<void>;

  /**
   * Resolves once a take still running after an abort has stopped and put the
   * page back, so that the teardown hooks see the page as the story left it.
   * Resolves at once when no take is running, and must not wait for long.
   */
  settleTake?: () => Promise<void>;
};

/**
 * Runs one capture step and settles with it, or rejects with the signal's
 * reason as soon as the signal aborts. The step itself keeps running, since a
 * browser command or a user hook cannot be cancelled; the loops inside the
 * steps check the signal so that nothing new starts after the abort.
 */
const runUntilAborted = async <T>(
  run: () => Promise<T> | T,
  signal: AbortSignal | undefined,
): Promise<T> => {
  if (signal == null) {
    return run();
  }
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(signal.reason);
    };
    // Listening before the step starts also catches an abort raised while it
    // runs synchronously.
    signal.addEventListener('abort', onAbort, { once: true });
    void new Promise<T>((settle) => {
      settle(run());
    })
      .then(resolve, reject)
      .finally(() => {
        signal.removeEventListener('abort', onAbort);
      });
  });
};

/**
 * Tells how to turn a check off for one story, for a warning that is expected.
 */
const turnOffHint = (check: ScreenshotCheckName): string =>
  ` If this is intended, set \`screenshot.checks.${check}\` to \`false\` in the story's parameters.`;

/**
 * Describes a `mask` or `remove` selector that matched no element. It is a
 * warning rather than an error, since some stories render the element only
 * under some conditions.
 */
const noMatchMessage = ({
  context,
  name,
  selector,
}: {
  context: ScreenshotContext;
  name: 'mask' | 'remove';
  selector: string;
}): string =>
  `The \`screenshot.${name}\` selector ${JSON.stringify(selector)} in ${describeStory(context)} matched no element, so nothing was ${name === 'mask' ? 'masked' : 'removed'}.${turnOffHint('unmatchedSelector')}`;

/**
 * Describes a `parameters.screenshot` key that storycap ignores but that is
 * close to one it reads.
 */
const misspelledKeyMessage = ({
  context,
  key,
  suggestion,
}: {
  context: ScreenshotContext;
  key: string;
  suggestion: string;
}): string =>
  `The \`screenshot.${key}\` parameter in ${describeStory(context)} is not one storycap reads, so it was ignored. Did you mean \`${suggestion}\`?${turnOffHint('misspelledKey')}`;

/**
 * Describes a key of the story's `parameters` that misspells `screenshot`,
 * whose settings storycap never sees.
 */
const misspelledParametersKeyMessage = ({
  context,
  key,
}: {
  context: ScreenshotContext;
  key: string;
}): string =>
  `The \`parameters.${key}\` key in ${describeStory(context)} is not one storycap reads, so the settings under it were ignored. Did you mean \`parameters.${SCREENSHOT_PARAMETERS_KEY}\`?${turnOffHint('misspelledKey')}`;

const MAX_LISTED_IN_WARNING = 5;

/**
 * Joins the first items, and counts the rest of `total`, which may be more
 * than `items` holds when the list was already cut
 */
const listForWarning = (items: string[], total = items.length): string => {
  const listed = items.slice(0, MAX_LISTED_IN_WARNING);
  return total > listed.length
    ? `${listed.join(', ')} and ${total - listed.length} more`
    : listed.join(', ');
};

const countOf = (count: number, singular: string, plural: string): string =>
  `${count} ${count === 1 ? singular : plural}`;

/**
 * Describes a capture of a page in which nothing was visible
 */
const emptyRenderMessage = ({
  context,
  root,
  elements,
}: {
  context: ScreenshotContext;
  root: string;
  elements: number;
}): string =>
  `The page of ${describeStory(context)} showed nothing visible when it was captured: \`${root}\` ${elements === 0 ? 'holds no element' : `holds ${countOf(elements, 'element', 'elements')}, but none shows anything (each has no size, is hidden, or has nothing but transparent paint)`}, so the image shows only the background. If the story should show something, look for data it is still waiting for or an error it caught.${turnOffHint('emptyRender')}`;

/**
 * Describes a capture taken with images or web fonts still loading or failed
 */
const unloadedResourceMessage = ({
  context,
  loading,
  scrolling,
  failed,
  network,
}: {
  context: ScreenshotContext;
  loading: string[];
  /** Still loading in a part of the page when the take scrolled and took it */
  scrolling: string[];
  failed: string[];
  network: { enabled: boolean; timeout: number };
}): string => {
  const parts = [
    ...(loading.length > 0
      ? [
          `${countOf(loading.length, 'image or font', 'images or fonts')} still loading ${network.enabled ? `after \`flakiness.network.timeout\` (${network.timeout} ms)` : 'and not waited for, since `flakiness.network.enabled` is `false`'}: ${listForWarning(loading)}`,
        ]
      : []),
    ...(scrolling.length > 0
      ? [
          `${countOf(scrolling.length, 'image or font', 'images or fonts')} still loading in a part of the page when the full-page capture took it (a lazy image, or an element rendered once the page is scrolled, starts loading only when the capture scrolls to it, after the wait before the first take): ${listForWarning(scrolling)}`,
        ]
      : []),
    ...(failed.length > 0
      ? [
          `${countOf(failed.length, 'image or font', 'images or fonts')} that failed to load: ${listForWarning(failed)}`,
        ]
      : []),
  ];
  return `The capture of ${describeStory(context)} was taken with ${parts.join(', and ')}, so the image may show them missing or text in a fallback font. Serve a response for each URL, fix it, or mock it in the story.${turnOffHint('unloadedResource')}`;
};

/**
 * Describes a capture in which two consecutive takes differed before two
 * matched, with where they differed when the frames were compared
 */
const flakyCaptureMessage = ({
  context,
  comparison,
}: {
  context: ScreenshotContext;
  comparison: FrameComparison | null;
}): string => {
  const where =
    comparison == null || comparison.regions.length === 0
      ? ''
      : ` in ${countOf(comparison.regionCount, 'region', 'regions')}: ${listForWarning(comparison.regions.map(describeRegion), comparison.regionCount)}`;
  return `The capture of ${describeStory(context)} passed only after a retake: two consecutive captures differed${where} before two matched, so another run may capture a different state. Make what is shown there the same in every capture (fixed data, a fixed date, no random values, no animation), wait for its final state in the play function, or hide it with the \`screenshot.mask\` parameter.${turnOffHint('flakyCapture')}`;
};

/**
 * A `flakiness` group (`metrics` or `retake`) as used for one story. Each key
 * may come from the story or the option independently, so the setting an
 * error points at is looked up key by key.
 */
type FlakinessFailure = {
  context: ScreenshotContext;
  retries: number;
  sourceOf: (
    key: 'enabled' | 'interval' | 'retries',
  ) => ScreenshotSettingSource;
};

const metricsTimeoutMessage = ({
  context,
  retries,
  sourceOf,
}: FlakinessFailure): string =>
  `Page metrics of ${describeStory(context)} did not settle in ${Math.ceil(retries)} readings, the count set by the ${describeSetting('flakiness.metrics.retries', sourceOf('retries'))}. If the story takes a while to settle, raise it; if it never settles, as with an endless animation or timer, set the ${describeSetting('flakiness.metrics.enabled', sourceOf('enabled'))} to \`false\` to rely on retake alone.`;

const retakeExceededMessage = ({
  context,
  retries,
  sourceOf,
}: FlakinessFailure): string =>
  `Could not capture a stable screenshot of ${describeStory(context)}: no two consecutive captures matched in ${Math.ceil(retries)} captures, the count set by the ${describeSetting('flakiness.retake.retries', sourceOf('retries'))}. If the story takes a while to settle, raise it or the ${describeSetting('flakiness.retake.interval', sourceOf('interval'))}; if a part of the story keeps changing, hide it with the \`screenshot.mask\` parameter or wait for it with the \`screenshot.delay\` parameter.`;

/**
 * The time limit for the wait for the page to settle, as used for one story,
 * and the settings an error about it points at
 */
type StabilityTimeLimit = {
  context: ScreenshotContext;
  timeout: number;
  source: ScreenshotSettingSource | { basis: string };
  metrics: { enabled: boolean; source: ScreenshotSettingSource };
  network: {
    enabled: boolean;
    timeout: number;
    source: ScreenshotSettingSource;
  };
};

const stabilityTimeoutMessage = (
  { context, timeout, source, metrics, network }: StabilityTimeLimit,
  loading: string[] = [],
): string => {
  const setting =
    typeof source === 'string'
      ? `the ${describeSetting('flakiness.timeout', source)}`
      : `the default of the \`flakiness.timeout\` option (${source.basis})`;
  const raise =
    typeof source === 'string'
      ? "raise it, keeping it below the test runner's timeout"
      : "set the `flakiness.timeout` option, or the `screenshot.flakiness.timeout` parameter for this story, to a larger value below the test runner's timeout";
  const remedies = [
    `If the story takes a while to settle, ${raise}`,
    ...(metrics.enabled
      ? [
          `if it never settles, as with an endless animation or timer, set the ${describeSetting('flakiness.metrics.enabled', metrics.source)} to \`false\` to rely on retake alone`,
        ]
      : []),
    // Below the limit, the wait for requests ends by itself with a warning.
    ...(network.enabled && network.timeout >= timeout
      ? [
          `if a request never finishes, set the ${describeSetting('flakiness.network.timeout', network.source)}, now ${network.timeout} ms, below the time limit to capture with a warning instead`,
        ]
      : []),
    ...(loading.length > 0
      ? [
          'if an image or font listed above never loads, fix its URL in the story or serve a response for it',
        ]
      : []),
  ];
  const stillLoading =
    loading.length > 0
      ? ` Still loading when the limit passed: ${loading.join(', ')}.`
      : '';
  return `The page of ${describeStory(context)} did not settle within ${timeout} ms, the time limit set by ${setting}.${stillLoading} ${remedies.join('; ')}.`;
};

// `setTimeout` fires at once for a delay above this.
const MAX_TIMER_DELAY = 2 ** 31 - 1;

// How long a check of the page in a time-limited step may take past the
// limit. Kept short: the runner's own timeout may follow soon after.
const PAGE_ANSWER_GRACE = 250;

// How long a page may take to answer while a failure is diagnosed, and to
// compare two frames, which decodes both images in the page.
const DIAGNOSTICS_ANSWER_TIMEOUT = 1000;
const DIAGNOSTICS_COMPARE_TIMEOUT = 5000;

// Watching and comparing end this long before the test runner's timeout:
// the margin takes the write, which is not cut short once started, and then
// throwing the error and restoring the page. Below `MINIMUM` diagnostics are
// not started, and the observation leaves `WORK` for reading and writing.
const DIAGNOSTICS_RUNNER_MARGIN = 500;
const DIAGNOSTICS_MINIMUM_TIME = 500;
const DIAGNOSTICS_WORK_TIME = 400;
// Kept from the comparison's budget for writing the files.
const DIAGNOSTICS_WRITE_TIME = 200;

// How long the page may take to answer the check of a passed capture.
const CAPTURE_CHECK_TIMEOUT = 1000;
// How long locating the elements where two takes of a passed capture differed
// may take, and how long past that the comparison may take to answer.
const RETAKE_COMPARE_BUDGET = 1000;
const RETAKE_COMPARE_GRACE = 500;

/**
 * Runs one capture step like `runUntilAborted`, with a signal that also
 * aborts once `timeout` ms pass, and rejects with `onTimeout()` then. The
 * step receives that signal, so its loops stop at their next check.
 */
const runWithinTimeLimit = async <T>({
  run,
  timeout,
  signal,
  onTimeout,
}: {
  run: (signal: AbortSignal) => Promise<T>;
  timeout: number;
  signal: AbortSignal | undefined;
  onTimeout: () => Error;
}): Promise<T> => {
  const limit = new AbortController();
  const timer = setTimeout(
    () => {
      limit.abort(onTimeout());
    },
    Math.min(timeout, MAX_TIMER_DELAY),
  );
  const combined =
    signal == null ? limit.signal : AbortSignal.any([signal, limit.signal]);
  try {
    return await runUntilAborted(() => run(combined), combined);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Wraps the hook at `index` in the `hooks` option so that an error it throws
 * names the hook, the phase, and the story, and keeps the error as `cause`.
 * The phases are called on `hook` itself, so a hook that reads `this` works.
 */
const nameHookErrors = <Page, Context extends ScreenshotContext>(
  hook: ScreenshotHook<Page, Context>,
  index: number,
): ScreenshotHook<Page, Context> => {
  const run = async (
    phase: keyof ScreenshotHook<Page, Context>,
    context: Context,
    call: () => Promise<void> | undefined,
  ): Promise<void> => {
    try {
      await call();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(
        `\`hooks[${index}].${phase}\` threw in ${describeStory(context)}: ${reason}`,
        { cause: error },
      );
    }
  };
  return {
    setup: (page, context) =>
      run('setup', context, () => hook.setup?.(page, context)),
    preCapture: (page, context) =>
      run('preCapture', context, () => hook.preCapture?.(page, context)),
    postCapture: (page, context, filepath) =>
      run('postCapture', context, () =>
        hook.postCapture?.(page, context, filepath),
      ),
    teardown: (page, context) =>
      run('teardown', context, () => hook.teardown?.(page, context)),
  };
};

/**
 * Creates screenshot function that orchestrates the complete capture workflow with hooks and options
 * TODO: unit test
 */
export const createScreenshotFunction = <
  Page,
  TestContext,
  Context extends ScreenshotContext,
>(
  adapter: ScreenshotAdapter<Page, TestContext, Context>,
) => {
  const capture = async ({
    page,
    context,
    opts,
    ctx,
    signal,
    diagnosing,
    calledAt,
    recorder,
  }: {
    page: Page;
    context: TestContext;
    opts: ResolvedScreenshotOptions<Page, Context>;
    ctx: Context;
    signal: AbortSignal | undefined;
    diagnosing: Promise<boolean>;
    /** When `screenshot()` was called, as `performance.now()` */
    calledAt: number;
    recorder: CaptureRecorder;
  }): Promise<void> => {
    const rawParams = await adapter.getParameters(page, context);
    const {
      isValidMaskColor,
      isValidSelector,
      countElements,
      removeScreenshot,
    } = adapter;
    await validateScreenshotParameters({
      parameters: rawParams,
      context: ctx,
      isValidMaskColor:
        isValidMaskColor && ((color) => isValidMaskColor(page, color)),
      isValidSelector:
        isValidSelector && ((selector) => isValidSelector(page, selector)),
    }).catch(async (error: unknown) => {
      // The story fails, so its image goes as with any other failure. A valid
      // `skip: true` is checked alone and never gets here.
      await adapter
        .resolveFilepath(ctx)
        .then((filepath) => removeScreenshot?.(page, filepath))
        .catch((removeError: unknown) => {
          console.error(
            `Failed to remove the screenshot of ${describeStory(ctx)} after its parameters were rejected:`,
            removeError,
          );
        });
      throw error;
    });
    const params = resolveScreenshotParameters(rawParams);

    if (params.skip) {
      return;
    }

    // Removed before anything else can fail, rather than when the capture
    // fails: a hook timeout gives no chance to remove it afterwards, as when
    // the page of the last story in a test file is already gone. Only a
    // verified image of this capture is put back at this path.
    const filepath = await adapter.resolveFilepath(ctx);
    await removeScreenshot?.(page, filepath);
    signal?.throwIfAborted();

    let strict: Promise<boolean> | undefined;
    const isStrict = (): Promise<boolean> => {
      strict ??= Promise.resolve(adapter.readStrictEnvironment?.()).then(
        (value) => parseEnvironmentFlag(value) ?? opts.strict,
      );
      return strict;
    };
    const report = async (
      check: ScreenshotCheckName,
      message: string,
    ): Promise<void> => {
      if (params.checks?.[check] === false) {
        return;
      }
      if (STRICT_SCREENSHOT_CHECK_NAMES.includes(check) && (await isStrict())) {
        throw new ScreenshotCheckError(
          `${message} Strict mode (the \`strict\` option or ${STRICT_ENVIRONMENT_VARIABLE}) turns this warning into a failure.`,
        );
      }
      if (adapter.reportWarning != null) {
        await adapter.reportWarning({ check, message, story: ctx });
      } else {
        await adapter.warn?.(message);
      }
    };

    for (const key of Object.keys(rawParams ?? {})) {
      const suggestion = findMisspelledParameterName(key);
      if (suggestion != null) {
        await report(
          'misspelledKey',
          misspelledKeyMessage({ context: ctx, key, suggestion }),
        );
      }
    }
    const parameterKeys =
      (await adapter.getParameterKeys?.(page, context)) ?? [];
    for (const key of parameterKeys.filter(isMisspelledParametersKey)) {
      await report(
        'misspelledKey',
        misspelledParametersKeyMessage({ context: ctx, key }),
      );
    }

    const flakiness = mergeFlakinessParameters(
      opts.flakiness,
      params.flakiness,
    );
    const metricsFailure: FlakinessFailure = {
      context: ctx,
      retries: flakiness.metrics.retries,
      sourceOf: (key) =>
        key !== 'interval' && params.flakiness?.metrics?.[key] != null
          ? 'parameter'
          : 'option',
    };
    const retakeFailure: FlakinessFailure = {
      context: ctx,
      retries: flakiness.retake.retries,
      sourceOf: (key) =>
        params.flakiness?.retake?.[key] != null ? 'parameter' : 'option',
    };
    if (flakiness.retake.enabled) {
      validateFlakinessRetries({ group: 'retake', ...retakeFailure });
    }
    validateNetworkOptions({
      network: flakiness.network,
      context: ctx,
      sourceOf: (key) =>
        params.flakiness?.network?.[key] != null ? 'parameter' : 'option',
    });
    let timeoutSetting: Pick<StabilityTimeLimit, 'timeout' | 'source'>;
    if (flakiness.timeout == null) {
      const { timeout, basis } = adapter.getDefaultStabilityTimeout();
      timeoutSetting = { timeout, source: { basis } };
    } else {
      const source = params.flakiness?.timeout != null ? 'parameter' : 'option';
      validateStabilityTimeout({
        timeout: flakiness.timeout,
        context: ctx,
        source,
      });
      timeoutSetting = { timeout: flakiness.timeout, source };
    }
    const timeLimit: StabilityTimeLimit = {
      context: ctx,
      ...timeoutSetting,
      metrics: {
        enabled: flakiness.metrics.enabled,
        source: metricsFailure.sourceOf('enabled'),
      },
      network: {
        enabled: flakiness.network.enabled,
        timeout: flakiness.network.timeout,
        source:
          params.flakiness?.network?.timeout != null ? 'parameter' : 'option',
      },
    };

    const builtInHooks: ScreenshotHook<Page, Context>[] = [
      adapter.createAnimationsHook(),
    ];

    const { remove } = params;
    if (remove != null) {
      if (countElements != null) {
        // The removal hook runs in setup and again in preCapture, so an
        // element that renders late is removed too; counting before both
        // keeps the first removal from hiding a match.
        let matched = false;
        const count = async (p: Page) => {
          matched ||= (await countElements(p, remove)) > 0;
        };
        builtInHooks.push({
          setup: count,
          preCapture: async (p, c) => {
            await count(p);
            if (!matched) {
              await report(
                'unmatchedSelector',
                noMatchMessage({
                  context: c,
                  name: 'remove',
                  selector: remove,
                }),
              );
            }
          },
        });
      }
      builtInHooks.push(adapter.createRemovalHook(remove));
    }

    // The mask reads element positions once in its preCapture, so only that
    // phase runs after the user hooks: a layout change they make there would
    // otherwise leave the overlay where the element used to be. Its other
    // phases keep their place, so overlays are gone before user postCapture.
    const maskHook: ScreenshotHook<Page, Context> =
      params.mask != null ? adapter.createMaskingHook(params.mask) : {};
    const { preCapture: placeMask, ...maskOtherPhases } = maskHook;

    builtInHooks.push(maskOtherPhases);
    const userHooks = opts.hooks.map((hook, index) =>
      nameHookErrors(hook, index),
    );
    const hooks = [...builtInHooks, ...userHooks];

    const { mask } = params;
    if (mask != null && countElements != null) {
      hooks.push({
        preCapture: async (p, c) => {
          if ((await countElements(p, mask.selector)) === 0) {
            await report(
              'unmatchedSelector',
              noMatchMessage({
                context: c,
                name: 'mask',
                selector: mask.selector,
              }),
            );
          }
        },
      });
    }
    if (placeMask != null) {
      hooks.push({
        preCapture: async (p, c) => {
          await placeMask(p, c);
          // An abort runs teardown without waiting for the mask, which may
          // still have been measuring, so boxes added after it are removed here.
          if (signal?.aborted) {
            await maskOtherPhases.teardown?.(p, c);
          }
        },
      });
    }
    const step = <T>(run: () => Promise<T> | T): Promise<T> =>
      runUntilAborted(run, signal);

    // Lists the images and fonts still loading when the time limit passed, or
    // `null` when the page does not answer within a short grace, as when its
    // main thread never yields.
    const listLoadingResources = async (): Promise<string[] | null> => {
      const check = adapter.waitForLoadingResources;
      if (check == null) {
        return [];
      }
      return runWithinTimeLimit({
        run: (checkSignal) => check(page, { timeout: 0, signal: checkSignal }),
        timeout: PAGE_ANSWER_GRACE,
        signal,
        onTimeout: () => new Error('The page did not answer'),
      }).catch(() => null);
    };

    const { diagnostics } = adapter;
    const checks = (check: ScreenshotCheckName): boolean =>
      params.checks?.[check] !== false;

    // Reads what the checks of a passed capture report: whether the page
    // shows anything, and the images and fonts still loading (`loading`, or
    // listed now when `null`) or failed. Resolves `null` when no check needs
    // it or the page cannot be read, since a check never fails a capture.
    const inspectContent = async (
      loading: string[] | null,
    ): Promise<{
      empty: CaptureContent['empty'];
      failed: string[];
      loading: string[];
      origin: string;
    } | null> => {
      if (!checks('emptyRender') && !checks('unloadedResource')) {
        return null;
      }
      const { inspectCapture } = adapter;
      try {
        const [content, listed] = await Promise.all([
          inspectCapture == null
            ? null
            : runWithinTimeLimit({
                run: () => inspectCapture(page),
                timeout: CAPTURE_CHECK_TIMEOUT,
                signal,
                onTimeout: () =>
                  new Error(
                    `The page did not answer within ${CAPTURE_CHECK_TIMEOUT} ms`,
                  ),
              }),
          loading ?? (checks('unloadedResource') ? listLoadingResources() : []),
        ]);
        // Shortened as capture records shorten them: without the page's
        // origin, whose port differs between the projects of one run, the
        // same warning of each project is listed once.
        const url = (value: string) =>
          normalizeUrl(value, content?.origin ?? '');
        const failed = [
          ...(content?.images ?? [])
            .filter((image) => imageState(image) === 'broken')
            .map((image) => url(image.url)),
          ...(content?.fonts ?? [])
            .filter((font) => font.status === 'error')
            .map((font) => `font "${font.family}"`),
        ];
        return {
          empty: content?.empty ?? null,
          failed: [...new Set(failed)],
          loading: (listed ?? []).map(url),
          origin: content?.origin ?? '',
        };
      } catch (error) {
        if (signal?.aborted) {
          throw error;
        }
        console.error(
          `Could not check the capture of ${describeStory(ctx)} for an empty page or images and fonts not loaded:`,
          error,
        );
        // What the wait before preCapture found still loading is reported
        // anyway, as it was before this check read the page.
        return loading == null || loading.length === 0
          ? null
          : {
              empty: null,
              failed: [],
              loading: loading.map((value) => normalizeUrl(value, '')),
              origin: '',
            };
      }
    };

    // Locates where two takes of a capture that matched only after a retake
    // differed, or resolves `null` when they cannot be compared in the time
    // left before the test runner's timeout.
    const compareRetakenFrames = async ({
      frames: pair,
      type,
      scale,
      fullPage,
    }: {
      frames: unknown[];
      type: ScreenshotImageType;
      scale: 'css' | 'device';
      fullPage: boolean;
    }): Promise<FrameComparison | null> => {
      if (diagnostics == null || pair.length < 2) {
        return null;
      }
      const { runnerTimeout } = adapter.getDefaultStabilityTimeout();
      const left =
        runnerTimeout == null
          ? Number.POSITIVE_INFINITY
          : calledAt +
            runnerTimeout -
            DIAGNOSTICS_RUNNER_MARGIN -
            performance.now();
      const budget = Math.floor(
        Math.min(RETAKE_COMPARE_BUDGET, left - RETAKE_COMPARE_GRACE),
      );
      if (budget < DIAGNOSTICS_WRITE_TIME) {
        return null;
      }
      try {
        const comparison = await runWithinTimeLimit({
          run: () =>
            diagnostics.inspectPage(page, {
              type: 'compare',
              frames: pair.map((frame) => diagnostics.encodeFrame(frame)),
              mime: `image/${type}`,
              scale,
              fullPage,
              budget,
            }),
          timeout: budget + RETAKE_COMPARE_GRACE,
          signal,
          onTimeout: () => new Error('The frames were not compared in time'),
        });
        return comparison as FrameComparison;
      } catch (error) {
        if (signal?.aborted) {
          throw error;
        }
        return null;
      }
    };

    // Watches the page after a failure, writes what it saw, and returns the
    // summary to append to the error, or `''` when nothing was written.
    const diagnose = async (
      error: { name: string; message: string },
      retakeFrames?: {
        frames: unknown[];
        type: ScreenshotImageType;
        scale: 'css' | 'device';
        fullPage: boolean;
      },
    ): Promise<string> => {
      if (diagnostics == null || !(await diagnosing)) {
        return '';
      }
      const { runnerTimeout } = adapter.getDefaultStabilityTimeout();
      const left =
        runnerTimeout == null
          ? Number.POSITIVE_INFINITY
          : calledAt +
            runnerTimeout -
            DIAGNOSTICS_RUNNER_MARGIN -
            performance.now();
      const tooLate = `\nNo diagnostics were recorded: too little of the test runner's ${runnerTimeout} ms timeout was left to watch the page. Leave more time between \`flakiness.timeout\` and the runner's timeout to get them.`;
      if (left < DIAGNOSTICS_MINIMUM_TIME) {
        return tooLate;
      }
      const duration = Math.min(
        FAILURE_OBSERVATION_DURATION,
        Math.floor(left - DIAGNOSTICS_WORK_TIME),
      );
      const outOfTime = new Error('out of time');
      const deadline = performance.now() + left;
      try {
        const recorded = await step(() =>
          runWithinTimeLimit({
            run: (limit) =>
              recordFailure({
                diagnostics,
                error,
                retakeFrames,
                duration,
                limit,
                deadline,
                // Read from the clock as well as the signal: in the browser
                // package the page's work runs on the test's own thread, and
                // a long comparison holds back the timer that aborts.
                checkTime: () => {
                  limit.throwIfAborted();
                  if (performance.now() >= deadline) {
                    throw outOfTime;
                  }
                },
              }),
            timeout: left,
            signal,
            onTimeout: () => outOfTime,
          }),
        );
        // Not time-limited: `recordFailure` returns only before the
        // deadline, and a write given up on half-way would leave the error
        // naming a report that is not all there.
        const [reportPath] = await step(() =>
          diagnostics.write(page, ctx, recorded.files),
        );
        return `\n${summarizeFailureDiagnostics(recorded.report, reportPath ?? '')}`;
      } catch (diagnosticsError) {
        if (diagnosticsError === outOfTime) {
          return tooLate;
        }
        // After an abort the next story may already be rendering, and the
        // test runner reports its own timeout.
        if (!signal?.aborted) {
          console.error(
            `Failed to record the failure diagnostics of ${describeStory(ctx)}:`,
            diagnosticsError,
          );
        }
        return '';
      }
    };

    const recordFailure = async ({
      diagnostics,
      error,
      retakeFrames,
      duration,
      limit,
      deadline,
      checkTime,
    }: {
      diagnostics: FailureDiagnosticsAdapter<Page, Context>;
      error: { name: string; message: string };
      retakeFrames:
        | {
            frames: unknown[];
            type: ScreenshotImageType;
            scale: 'css' | 'device';
            fullPage: boolean;
          }
        | undefined;
      duration: number;
      /** Aborts when the story's signal does or the time left runs out */
      limit: AbortSignal;
      /** When the time left runs out, as `performance.now()` */
      deadline: number;
      /** Throws once the signal aborted or the time left ran out */
      checkTime: () => void;
    }): Promise<{
      report: FailureDiagnostics<Context>;
      files: FailureDiagnosticsFile[];
    }> => {
      const errors: string[] = [];
      // Resolves `undefined` when the page does not answer in time, as when
      // its main thread never yields, and records why.
      const ask = async <T>(
        what: string,
        run: () => Promise<T>,
        timeout: number,
      ): Promise<T | undefined> =>
        runWithinTimeLimit({
          run,
          timeout,
          signal: limit,
          onTimeout: () => new Error(`no answer within ${timeout} ms`),
        }).catch((askError: unknown) => {
          if (limit.aborted) {
            throw askError;
          }
          errors.push(
            `${what}: ${askError instanceof Error ? askError.message : String(askError)}`,
          );
          return undefined;
        });
      const inspect = <R extends InspectPageRequest>(
        what: string,
        request: R,
        timeout = DIAGNOSTICS_ANSWER_TIMEOUT,
      ) =>
        ask(
          what,
          async () =>
            (await diagnostics.inspectPage(
              page,
              request,
            )) as InspectPageResult<R>,
          timeout,
        );
      const readMetrics = () =>
        ask(
          'Page metrics',
          () => diagnostics.readMetrics(page),
          DIAGNOSTICS_ANSWER_TIMEOUT,
        );

      const started = await inspect('Changes to the page', { type: 'start' });
      const answers = started !== undefined;
      // A page that does not answer is not watched, so that a page whose
      // main thread never yields does not push the error past the runner's
      // timeout.
      const watched = answers ? duration : 0;
      const before = answers ? await readMetrics() : undefined;
      await sleep(watched);
      checkTime();
      // Read before anything else runs in the page, since reading layout
      // there would count as a change.
      const after = before == null ? before : await readMetrics();
      let activity: PageActivity | undefined;
      let loading: string[] = [];
      let comparison: FrameComparison | undefined;
      if (answers) {
        activity = await inspect('Changes to the page', { type: 'finish' });
        const listed = await listLoadingResources();
        if (listed == null) {
          errors.push(
            'Images and fonts still loading: the page did not answer',
          );
        }
        loading = listed ?? [];
      } else {
        errors.push(
          'The page was not inspected further, since it did not answer.',
        );
      }

      const files: FailureDiagnosticsFile[] = [];
      let retake: FailureDiagnostics<Context>['retake'] = null;
      if (retakeFrames != null && retakeFrames.frames.length >= 2) {
        const encoded = retakeFrames.frames
          .slice(-2)
          .map((frame) => diagnostics.encodeFrame(frame));
        const extension =
          retakeFrames.type === 'jpeg' ? 'jpg' : retakeFrames.type;
        const names = encoded.map(
          (_, index) => `frame-${index + 1}.${extension}`,
        );
        if (answers) {
          checkTime();
          comparison = await inspect(
            'Comparison of the last two captures',
            {
              type: 'compare',
              frames: encoded,
              mime: `image/${retakeFrames.type}`,
              scale: retakeFrames.scale,
              fullPage: retakeFrames.fullPage,
              budget: Math.floor(
                Math.min(
                  DIAGNOSTICS_COMPARE_TIMEOUT,
                  deadline - performance.now() - DIAGNOSTICS_WRITE_TIME,
                ),
              ),
            },
            DIAGNOSTICS_COMPARE_TIMEOUT,
          );
        }
        if (comparison?.elementsComplete === false) {
          errors.push(
            'Elements at the differing regions: not looked up in every region, since the comparison ran out of time',
          );
        }
        retake = { frames: names, comparison: comparison ?? null };
        files.push(
          ...encoded.map((content, index): FailureDiagnosticsFile => ({
            name: names[index] ?? '',
            content,
            encoding: 'base64',
          })),
        );
      }

      const report: FailureDiagnostics<Context> = {
        story: ctx,
        error: { name: error.name, message: error.message },
        observation: {
          duration: watched,
          answered: answers,
          metrics:
            before == null || after == null
              ? null
              : STABLE_METRIC_NAMES.map((name) => ({
                  name,
                  before: before[name] ?? 0,
                  after: after[name] ?? 0,
                })),
          mutations: activity?.mutations ?? [],
          mutationCount: activity?.mutationCount ?? 0,
          animations: activity?.animations ?? [],
          loading,
          requests: diagnostics.getPendingRequests(),
          errors,
        },
        retake,
      };
      const written: FailureDiagnosticsFile[] = [
        {
          name: FAILURE_REPORT_FILENAME,
          content: renderFailureDiagnosticsMarkdown(report),
          encoding: 'utf8',
        },
        {
          name: 'report.json',
          content: `${JSON.stringify(report, null, 2)}\n`,
          encoding: 'utf8',
        },
        ...files,
      ];
      checkTime();
      return { report, files: written };
    };

    const processor = createHookProcessor(hooks, signal);
    // Teardown runs in reverse, so listing the built-in hooks last runs them
    // first: they only remove nodes, while a user teardown may wait on browser
    // commands and, after an abort, the next story may already be rendering.
    // The user hooks wait for a take that the abort stopped, which holds the
    // page scrolled and its fixed elements moved until it has restored them.
    // The built-in hooks and the restore after them do not wait: the next
    // story's own preparation must not overtake the restore.
    const settleTakeHook: ScreenshotHook<Page, Context> = {
      teardown: async () => {
        await adapter.settleTake?.().catch(() => {});
      },
    };
    const teardownProcessor = createHookProcessor([
      ...userHooks,
      settleTakeHook,
      ...builtInHooks,
    ]);
    let prepared: Promise<void> = Promise.resolve();
    let failed = false;
    // Reported once the postCapture and teardown hooks have passed too, so
    // that a story that fails reports none of them.
    const warnings: [ScreenshotCheckName, string][] = [];

    try {
      // Runs before the hooks so that mask positions and user hooks read the
      // layout dimensions the screenshot will actually be taken at.
      prepared = Promise.resolve(
        adapter.prepareCapture?.(page, ctx, params.viewport),
      );
      await step(() => prepared);

      await step(() => processor.setup(page, ctx));

      // The wait for images and fonts before preCapture shares these
      // deadlines with `waitForStable`, so a resource that never loads holds
      // the story for `flakiness.network.timeout` once, not twice, and the
      // time limit bounds both waits together.
      const waitStart = performance.now();
      const networkDeadline = waitStart + flakiness.network.timeout;
      const stabilityDeadline = waitStart + timeLimit.timeout;
      await runWithinTimeLimit({
        run: (limitSignal) =>
          adapter.waitForStable(page, ctx, {
            metrics: flakiness.metrics,
            network: flakiness.network,
            signal: limitSignal,
          }),
        timeout: timeLimit.timeout,
        signal,
        onTimeout: () =>
          new StabilityTimeoutError(stabilityTimeoutMessage(timeLimit)),
      }).catch(async (error: unknown) => {
        recorder.time('stable', waitStart);
        if (error instanceof StabilityTimeoutError) {
          const message = stabilityTimeoutMessage(
            timeLimit,
            (await listLoadingResources()) ?? [],
          );
          throw new StabilityTimeoutError(
            message + (await diagnose({ name: error.name, message })),
          );
        }
        // The adapter checks the count only where metrics are read (Chromium),
        // and its errors know neither the story nor where the count is set.
        if (error instanceof RangeError && flakiness.metrics.enabled) {
          validateFlakinessRetries({ group: 'metrics', ...metricsFailure });
        }
        if (error instanceof MetricsTimeoutError) {
          const message = metricsTimeoutMessage(metricsFailure);
          throw new MetricsTimeoutError(
            message + (await diagnose({ name: error.name, message })),
          );
        }
        throw error;
      });
      recorder.time('stable', waitStart);

      const { delay } = params;
      if (delay != null) {
        const delayStart = performance.now();
        await step(() => sleep(delay));
        recorder.time('delay', delayStart);
      }

      // Images and fonts still loading when the capture is taken, or `null`
      // when they are listed only right before it
      let stillLoading: string[] | null = null;

      // After `delay`, which does not count against the timeout, and before
      // preCapture, whose masks are placed for the layout as it is then.
      const { waitForLoadingResources } = adapter;
      if (flakiness.network.enabled && waitForLoadingResources != null) {
        const now = performance.now();
        const networkLeft = networkDeadline + (delay ?? 0) - now;
        const stabilityLeft = stabilityDeadline + (delay ?? 0) - now;
        // The check returns by itself at `timeout`; the time limit here only
        // catches a page that stops answering. A slow last check near the
        // limit is told apart from that by asking the page once more.
        const loading = await runWithinTimeLimit({
          run: (checkSignal) =>
            waitForLoadingResources(page, {
              timeout: Math.max(0, Math.min(networkLeft, stabilityLeft)),
              signal: checkSignal,
            }),
          timeout: Math.max(0, stabilityLeft) + PAGE_ANSWER_GRACE,
          signal,
          onTimeout: () =>
            new StabilityTimeoutError(stabilityTimeoutMessage(timeLimit)),
        }).catch(async (error: unknown) => {
          recorder.time('loadingResources', now);
          if (!(error instanceof StabilityTimeoutError)) {
            throw error;
          }
          const recheck = await listLoadingResources();
          if (recheck == null) {
            throw new StabilityTimeoutError(
              error.message +
                (await diagnose({ name: error.name, message: error.message })),
            );
          }
          return recheck;
        });
        recorder.time('loadingResources', now);
        // Ended by the time limit rather than by `flakiness.network.timeout`,
        // which would only warn.
        if (loading.length > 0 && stabilityLeft < networkLeft) {
          const message = stabilityTimeoutMessage(timeLimit, loading);
          throw new StabilityTimeoutError(
            message +
              (await diagnose({ name: 'StabilityTimeoutError', message })),
          );
        }
        stillLoading = loading;
      }

      await step(() => processor.preCapture(page, ctx));

      // Read before the takes, so that it describes the page they show; it
      // is reported only once the capture has passed.
      const content = await inspectContent(stillLoading);

      // Read from the output path: the temporary path a take may write to
      // ends in `.tmp`.
      const type = getScreenshotImageType(filepath) ?? 'png';

      const imageOptions = {
        ...opts.image,
        ...(params.fullPage != null && { fullPage: params.fullPage }),
        ...(params.omitBackground != null && {
          omitBackground: params.omitBackground,
        }),
        ...(params.scale != null && { scale: params.scale }),
      };

      // The last three takes: the last two differ when the retakes never
      // match, and the two before the last differ when they matched only
      // after a retake.
      let frames: unknown[] = [];
      let takes = 0;
      const retake = (path: string) =>
        retakeScreenshotIfNeeded(
          async () => {
            const takeStart = performance.now();
            const data: unknown = await adapter.takeScreenshot(page, path, {
              ...imageOptions,
              type,
              viewport: params.viewport,
              signal,
            });
            recorder.countCapture(takeStart);
            frames = [...frames.slice(-2), data];
            takes += 1;
            return data;
          },
          adapter.createHash,
          flakiness,
          signal,
        );

      const { moveScreenshot } = adapter;
      // A failed retake is diagnosed only after the step, so that the image
      // it took is removed first and the diagnostics go elsewhere.
      const reportRetakeFailure = async (error: unknown): Promise<never> => {
        if (!(error instanceof RetakeExceededError)) {
          throw error;
        }
        const message = retakeExceededMessage(retakeFailure);
        throw new RetakeExceededError(
          message +
            (await diagnose(
              { name: error.name, message },
              {
                frames,
                type,
                scale: imageOptions.scale,
                fullPage: imageOptions.fullPage !== false,
              },
            )),
        );
      };
      // Without a move, every take writes to the output path itself, and a
      // failed capture removes what it wrote there.
      const takeFilepath =
        moveScreenshot == null ? filepath : createTemporaryFilepath(filepath);
      // One step, so that after an abort the image is removed only once the
      // take in flight has written it.
      await step(async () => {
        try {
          await retake(takeFilepath);
          if (moveScreenshot != null) {
            signal?.throwIfAborted();
            await moveScreenshot(page, takeFilepath, filepath);
          }
        } catch (error) {
          await removeScreenshot?.(page, takeFilepath).catch(
            (removeError: unknown) => {
              console.error(
                `Failed to remove the unverified screenshot "${takeFilepath}" for ${describeStory(ctx)}:`,
                removeError,
              );
            },
          );
          throw error;
        }
      }).catch(reportRetakeFailure);
      // The capture succeeded, and its earlier diagnostics are gone.
      await diagnosing;
      // Before the postCapture hooks, which may change the page.
      await recorder.readPage();

      if (content?.empty != null) {
        warnings.push([
          'emptyRender',
          emptyRenderMessage({ context: ctx, ...content.empty }),
        ]);
      }
      const loading = content?.loading ?? [];
      const failedToLoad = content?.failed ?? [];
      // Read from the last take, whose image is the one kept.
      const scrolling = checks('unloadedResource')
        ? ((await adapter.readLoadingDuringTake?.().catch(() => [])) ?? [])
            .map((value) => normalizeUrl(value, content?.origin ?? ''))
            .filter((value) => !loading.includes(value))
        : [];
      if (
        loading.length > 0 ||
        scrolling.length > 0 ||
        failedToLoad.length > 0
      ) {
        warnings.push([
          'unloadedResource',
          unloadedResourceMessage({
            context: ctx,
            loading,
            scrolling: [...new Set(scrolling)],
            failed: failedToLoad,
            network: flakiness.network,
          }),
        ]);
      }
      // Two takes match at once; more mean that two consecutive ones differed.
      // Compared before the postCapture hooks, which may change the page.
      if (flakiness.retake.enabled && takes > 2 && checks('flakyCapture')) {
        warnings.push([
          'flakyCapture',
          flakyCaptureMessage({
            context: ctx,
            comparison: await compareRetakenFrames({
              frames: frames.slice(-3, -1),
              type,
              scale: imageOptions.scale,
              fullPage: imageOptions.fullPage !== false,
            }),
          }),
        ]);
      }

      await step(() => processor.postCapture(page, ctx, filepath));
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      // Reached as soon as the signal aborts, without waiting for the step in
      // flight (prepare excepted): a late teardown or restore would undo the
      // page of the next story.
      const tornDown = teardownProcessor
        .teardown(page, ctx)
        .catch((error: unknown) => {
          // Throwing here would replace the error that made the capture fail.
          if (!failed) {
            throw error;
          }
          console.error(
            `Teardown hooks failed for ${describeStory(ctx)} after its capture failed:`,
            error,
          );
        });
      // Marks a rejection as handled while the restore runs; it is still
      // thrown by the `await` below.
      void tornDown.catch(() => {});
      try {
        // After an abort the next story may already be rendering, so a slow
        // user teardown must not hold back the restore.
        if (!signal?.aborted) {
          await tornDown;
        }
      } finally {
        // A restore that overtakes a prepare still in flight finds nothing
        // to undo, and the prepare would then leave the page resized.
        await prepared.catch(() => {});
        await adapter.cleanupCapture?.(page, ctx);
      }
      await tornDown;
    }
    // An abort during the teardown hooks means the story failed on its
    // timeout. These checks never throw in strict mode, so a warning that
    // cannot be sent must not fail a capture whose image is written.
    if (signal?.aborted) {
      return;
    }
    for (const [check, message] of warnings) {
      await report(check, message).catch((error: unknown) => {
        console.error(
          `Could not report a warning for ${describeStory(ctx)}:`,
          error,
        );
      });
    }
  };

  return async (
    page: Page,
    context: TestContext,
    options: ScreenshotOptions<Page, Context> = {},
  ): Promise<void> => {
    const calledAt = performance.now();
    const opts = resolveScreenshotOptions(options);
    // A signal that is already aborted belongs to an earlier failure of this
    // test (its own timeout, a cancelled run), not to this call. Honoring it
    // would stop the capture `captureFailed` asks for of a story that timed
    // out. Read before the first wait, so that this call's own timeout during
    // that wait is not taken for an earlier one.
    const providedSignal = adapter.getSignal?.(context);
    const signal = providedSignal?.aborted ? undefined : providedSignal;

    const ctx = adapter.createContext(context);
    // Started before the parameters are read, so that a story that failed in
    // its test, is now skipped, or is rejected by validation keeps no report
    // either; it runs alongside the capture, so a story that captures spends
    // no time on it.
    const { diagnostics } = adapter;
    const runnerTimeout =
      adapter.records == null
        ? undefined
        : adapter.getDefaultStabilityTimeout().runnerTimeout;
    const recorder = createCaptureRecorder({
      records: adapter.records,
      page,
      story: ctx,
      calledAt,
      deadline:
        runnerTimeout == null
          ? Number.POSITIVE_INFINITY
          : calledAt + runnerTimeout - DIAGNOSTICS_RUNNER_MARGIN,
      signal,
      describe: describeStory(ctx),
    });
    if (!opts.captureFailed && adapter.hasFailed?.(context) === true) {
      // The story fails, so an image from an earlier run must not pass for
      // this run's result, unless the story is not captured at all. Nothing
      // here throws: test-runner would report it in place of the story's error.
      const removingImage = (async () => {
        const failedParams = await Promise.resolve(
          adapter.getParameters(page, context),
        ).catch(() => null);
        if (failedParams?.skip === true) {
          return;
        }
        await adapter
          .resolveFilepath(ctx)
          .then((filepath) => adapter.removeScreenshot?.(page, filepath))
          .catch((removeError: unknown) => {
            console.error(
              `Failed to remove the screenshot of ${describeStory(ctx)} after its test failed:`,
              removeError,
            );
          });
      })();
      // The earlier failure report goes even for a skipped story, as it does
      // on the capture path; a log about removing it would only bury the
      // story's own error.
      await Promise.all([
        diagnostics?.prepare(ctx).catch(() => {}),
        removingImage,
      ]);
      await recorder.write({ status: 'testFailed' });
      return;
    }
    const diagnosing: Promise<boolean> =
      diagnostics == null
        ? Promise.resolve(false)
        : diagnostics.prepare(ctx).catch((error: unknown) => {
            console.error(
              `Failed to remove the earlier failure diagnostics of ${describeStory(ctx)}:`,
              error,
            );
            return false;
          });
    let failure: { error: unknown } | null = null;
    try {
      await capture({
        page,
        context,
        opts,
        ctx,
        signal,
        diagnosing,
        calledAt,
        recorder,
      });
    } catch (error) {
      failure = { error };
      throw error;
    } finally {
      await diagnosing;
      await recorder.write({ failed: failure != null, error: failure?.error });
    }
  };
};
