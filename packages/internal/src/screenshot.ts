import type { ScreenshotContext } from './context';
import { RetakeExceededError } from './error';
import type { ScreenshotHook } from './hook';
import { createHookProcessor } from './hook';
import type {
  ScreenshotParameters,
  ScreenshotMaskConfig,
  ScreenshotViewportConfig,
} from './parameters';
import { resolveScreenshotParameters } from './parameters';
import { sleep, type RequiredDeep } from './utility';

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
 * Combined configuration for handling screenshot flakiness through metrics and retakes
 */
export type ScreenshotFlakinessOptions = {
  metrics?: ScreenshotMetricsOptions;
  retake?: ScreenshotRetakeOptions;
};

/**
 * Complete configuration options for screenshot operations
 */
export type ScreenshotOptions<Page, Context extends ScreenshotContext> = {
  flakiness?: ScreenshotFlakinessOptions;
  hooks?: ScreenshotHook<Page, Context>[];
  image?: ScreenshotImageOptions;
};

/**
 * Screenshot options with all defaults applied
 */
export type ResolvedScreenshotOptions<
  Page,
  Context extends ScreenshotContext,
> = RequiredDeep<ScreenshotOptions<Page, Context>>;

const defaultPartialScreenshotOptions = {
  flakiness: {
    metrics: {
      enabled: true,
      retries: 1000,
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
      retake: {
        ...defaultPartialScreenshotOptions.flakiness?.retake,
        ...options.flakiness?.retake,
      },
    },
    image: {
      ...defaultPartialScreenshotOptions.image,
      ...options.image,
    },
  };
};

// Retake returns once two consecutive captures hash the same.
const MIN_RETAKE_RETRIES = 2;

/**
 * Rejects a retake count that can never get two equal captures, so the error
 * names the minimum and how to turn retake off instead of every capture failing
 * with `RetakeExceededError`.
 */
const assertValidRetakeOptions = (
  retake: RequiredDeep<ScreenshotRetakeOptions>,
): void => {
  // The retake loop runs `Math.ceil(retries)` times, so 1.5 still works.
  if (retake.enabled && !(Math.ceil(retake.retries) >= MIN_RETAKE_RETRIES)) {
    throw new RangeError(
      `\`flakiness.retake.retries\` must be ${MIN_RETAKE_RETRIES} or more, got ${retake.retries}. Retake compares two consecutive captures, so it needs at least ${MIN_RETAKE_RETRIES}. To capture once without comparing, set \`flakiness.retake.enabled\` to \`false\`.`,
    );
  }
};

/**
 * Rejects a `mask` without a selector, so the error names the story and its
 * `mask` instead of the selector engine failing with "The provided selector is empty".
 * Checks the value after Storybook merged meta and story parameters, so untyped
 * story files that split an object `mask` between meta and story keep working.
 */
const assertValidMask = ({
  context,
  raw,
  mask,
}: {
  context: ScreenshotContext;
  raw: ScreenshotParameters['mask'];
  mask: ScreenshotMaskConfig | null;
}): void => {
  // Story files are often plain JS, so `selector` may not be a string at all.
  const selector: unknown = mask?.selector;
  if (
    mask != null &&
    (typeof selector !== 'string' || selector.trim() === '')
  ) {
    const hint =
      typeof raw === 'object'
        ? " Storybook merges a story's `mask` object with an object `mask` from the meta, but replaces a string one, so give the object its own `selector`."
        : '';
    throw new TypeError(
      `Invalid \`screenshot.mask\` parameter in story "${context.name}" (${context.id}): expected a non-empty selector, got ${JSON.stringify(raw)}.${hint} To turn off an inherited mask, set \`mask: null\`.`,
    );
  }
};

/**
 * Resolves screenshot filename by substituting context placeholders or calling function
 * TODO: unit test
 */
export const resolveScreenshotFilename = <Context extends ScreenshotContext>(
  output: Required<ScreenshotOutputOptions<Context>>,
  context: Context,
): string => {
  if (typeof output.file === 'string') {
    return Object.entries(context).reduce(
      (acc, [key, value]) => acc.replaceAll(`[${key}]`, value),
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
  options: RequiredDeep<ScreenshotFlakinessOptions>,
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
   * Resolves absolute filepath for screenshot output
   */
  resolveFilepath: (context: SContext) => Promise<string>;

  /**
   * Creates hash from screenshot data for duplicate detection
   */
  createHash: (data: any) => Promise<string>;

  /**
   * Returns a signal that aborts when the test framework gives up on the
   * current capture (e.g., the hook calling it timed out). Once it aborts,
   * the capture stops at the next step and writes nothing more.
   */
  getSignal?: (context: TContext) => AbortSignal | undefined;

  /**
   * Waits for page metrics to stabilize before screenshot capture
   */
  waitForStable: (
    page: Page,
    context: SContext,
    options: { enabled: boolean; retries: number; signal?: AbortSignal },
  ) => Promise<void>;

  /**
   * Takes actual screenshot with specified options.
   * `viewport` carries the per-story viewport override, if any.
   */
  takeScreenshot: (
    page: Page,
    filepath: string,
    options: RequiredDeep<ScreenshotImageOptions> & {
      type: ScreenshotImageType;
      viewport: ScreenshotViewportConfig | null;
    },
  ) => Promise<any>;

  /**
   * Creates hook that disables animations during screenshot capture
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
  return async (
    page: Page,
    context: TestContext,
    options: ScreenshotOptions<Page, Context> = {},
  ): Promise<void> => {
    const ctx = adapter.createContext(context);
    const opts = resolveScreenshotOptions(options);
    const rawParams = await adapter.getParameters(page, context);
    const params = resolveScreenshotParameters(rawParams);

    if (params.skip) {
      return;
    }

    assertValidRetakeOptions(opts.flakiness.retake);
    assertValidMask({ context: ctx, raw: rawParams.mask, mask: params.mask });

    const builtInHooks: ScreenshotHook<Page, Context>[] = [
      adapter.createAnimationsHook(),
    ];

    if (params.remove != null) {
      builtInHooks.push(adapter.createRemovalHook(params.remove));
    }

    // The mask reads element positions once in its preCapture, so only that
    // phase runs after the user hooks: a layout change they make there would
    // otherwise leave the overlay where the element used to be. Its other
    // phases keep their place, so overlays are gone before user postCapture.
    const maskHook: ScreenshotHook<Page, Context> =
      params.mask != null ? adapter.createMaskingHook(params.mask) : {};
    const { preCapture: placeMask, ...maskOtherPhases } = maskHook;

    builtInHooks.push(maskOtherPhases);
    const hooks = [...builtInHooks, ...opts.hooks];

    // A signal that is already aborted belongs to an earlier failure of this
    // test (its own timeout, a cancelled run), not to this call; honoring it
    // would stop capturing failed stories, which were always captured.
    const providedSignal = adapter.getSignal?.(context);
    const signal = providedSignal?.aborted ? undefined : providedSignal;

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

    const processor = createHookProcessor(hooks, signal);
    // Teardown runs in reverse, so listing the built-in hooks last runs them
    // first: they only remove nodes, while a user teardown may wait on browser
    // commands and, after an abort, the next story may already be rendering.
    const teardownProcessor = createHookProcessor([
      ...opts.hooks,
      ...builtInHooks,
    ]);
    let prepared: Promise<void> = Promise.resolve();
    let failed = false;

    try {
      // Runs before the hooks so that mask positions and user hooks read the
      // layout dimensions the screenshot will actually be taken at.
      prepared = Promise.resolve(
        adapter.prepareCapture?.(page, ctx, params.viewport),
      );
      await step(() => prepared);

      await step(() => processor.setup(page, ctx));

      await step(() =>
        adapter.waitForStable(page, ctx, {
          ...opts.flakiness.metrics,
          ...(signal != null && { signal }),
        }),
      );

      const { delay } = params;
      if (delay != null) {
        await step(() => sleep(delay));
      }

      await step(() => processor.preCapture(page, ctx));

      const filepath = await step(() => adapter.resolveFilepath(ctx));
      const type = getScreenshotImageType(filepath) ?? 'png';

      const imageOptions = {
        ...opts.image,
        ...(params.fullPage != null && { fullPage: params.fullPage }),
        ...(params.omitBackground != null && {
          omitBackground: params.omitBackground,
        }),
        ...(params.scale != null && { scale: params.scale }),
      };

      await step(() =>
        retakeScreenshotIfNeeded(
          async () => {
            return adapter.takeScreenshot(page, filepath, {
              ...imageOptions,
              type,
              viewport: params.viewport,
            });
          },
          adapter.createHash,
          opts.flakiness,
          signal,
        ),
      );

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
            `Teardown hooks failed for story "${ctx.name}" (${ctx.id}) after its capture failed:`,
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
  };
};
