import {
  createScreenshotFunction,
  type ScreenshotAdapter,
  type ScreenshotViewportConfig,
} from '@storycap-testrun/internal';
import type { TestContext } from 'vitest';
import type { BrowserPage } from 'vitest/browser';
import { commands } from 'vitest/browser';
import type { BrowserScreenshotContext } from './context';
import { createAnimationsHook } from './hooks/animation';
import { createMaskingHook } from './hooks/masking';
import { createRemovalHook } from './hooks/removal';
import type { BrowserScreenshotOptions } from './options';
import type {
  PrepareViewportParams,
  PrepareViewportResult,
  ResetPointerParams,
  ResetPointerResult,
  ResolveScreenshotFilepathParams,
  ResolveScreenshotFilepathResult,
  RestoreViewportParams,
  RestoreViewportResult,
  TakeScreenshotParams,
  TakeScreenshotResult,
} from './vitest-plugin';
import { waitForStable } from './wait-for-stable';

declare module 'vitest/browser' {
  interface BrowserCommands {
    resolveScreenshotFilepath: (
      ...params: ResolveScreenshotFilepathParams
    ) => ResolveScreenshotFilepathResult;
    __storycap_takeScreenshot: (
      ...params: TakeScreenshotParams
    ) => TakeScreenshotResult;
    __storycap_prepareViewport: (
      ...params: PrepareViewportParams
    ) => PrepareViewportResult;
    __storycap_restoreViewport: (
      ...params: RestoreViewportParams
    ) => RestoreViewportResult;
    __storycap_resetPointer: (
      ...params: ResetPointerParams
    ) => ResetPointerResult;
  }
}

type TestContextWithStory = TestContext & {
  story: {
    id: string;
    storyName: string;
    parameters: Record<string, any>;
  };
};

/**
 * Validates that test context contains Storybook story information
 */
function assertTestContextWithStory(
  context: unknown,
): asserts context is TestContextWithStory {
  if (context == null || typeof context !== 'function') {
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

// Chromium's Emulation.setDeviceMetricsOverride rejects sizes above this.
const MAX_VIEWPORT_DIMENSION = 10_000_000;

/**
 * Rejects a per-story viewport override that Playwright cannot apply, so the
 * error names the story and its parameter instead of a protocol message.
 */
function assertValidViewportOverride(
  viewport: ScreenshotViewportConfig,
  context: BrowserScreenshotContext,
): void {
  for (const key of ['width', 'height'] as const) {
    const value: unknown = viewport[key];
    if (value == null) {
      continue;
    }
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < 1 ||
      value > MAX_VIEWPORT_DIMENSION
    ) {
      throw new Error(
        `Invalid \`screenshot.viewport.${key}\` parameter in story "${context.name}" (${context.id}): expected an integer from 1 to ${MAX_VIEWPORT_DIMENSION}, got ${typeof value === 'number' ? String(value) : JSON.stringify(value)}.`,
      );
    }
  }
}

/**
 * Creates screenshot adapter for Vitest browser environment with Storybook integration
 * TODO: unit test
 */
export const createBrowserScreenshotAdapter = (): ScreenshotAdapter<
  BrowserPage,
  TestContextWithStory,
  BrowserScreenshotContext
> => ({
  createContext: (context) => ({
    id: context.story.id,
    file: context.task.file.name,
    name: context.story.storyName,
  }),

  getParameters: (_, context) => context.story.parameters?.['screenshot'] ?? {},

  // Vitest aborts it when the hook calling `screenshot()` times out, and then
  // renders the next story while this capture would still be running.
  getSignal: (context) => context.signal,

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
    await waitForStable(context, options);
  },

  takeScreenshot: async (_page, filepath, options) => {
    return commands.__storycap_takeScreenshot(filepath, {
      fullPage: options.fullPage,
      omitBackground: options.omitBackground,
      scale: options.scale,
      type: options.type,
      viewport: options.viewport,
    });
  },

  prepareCapture: async (_page, context, viewport) => {
    // Vitest 5 checks whether the first command argument is a Locator with
    // `'selector' in args[0]`, which throws on `null`. Send no argument when
    // there is no per-story override instead of forwarding the `null` default.
    if (viewport == null) {
      await commands.__storycap_prepareViewport();
      return;
    }
    assertValidViewportOverride(viewport, context);
    await commands.__storycap_prepareViewport(viewport);
  },

  cleanupCapture: async () => {
    await commands.__storycap_restoreViewport();
  },

  createAnimationsHook,
  createRemovalHook,
  createMaskingHook,
});

/**
 * Captures screenshot in Vitest browser environment using Storybook test context
 */
export const screenshot = async (
  page: BrowserPage,
  context: TestContext,
  options: BrowserScreenshotOptions = {},
): Promise<void> => {
  assertTestContextWithStory(context);

  const adapter = createBrowserScreenshotAdapter();
  const fn = createScreenshotFunction(adapter);

  // Vitest keeps the real mouse where the last story left it, and the next
  // story on the page renders under it. Resetting after the capture rather
  // than before keeps a hover that this story's own play function set up.
  try {
    await fn(page, context, options);
  } catch (error) {
    // A failed reset must not hide why the capture itself failed.
    await commands.__storycap_resetPointer().catch(() => {});
    throw error;
  }
  await commands.__storycap_resetPointer();
};
