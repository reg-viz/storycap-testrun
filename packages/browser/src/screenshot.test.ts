import { resolveScreenshotFilename } from '@storycap-testrun/internal';
import { describe, test, expect, vi, beforeEach } from 'vitest';
import type { TestContext } from 'vitest';
import type { BrowserPage, commands } from 'vitest/browser';
import type { createAnimationsHook } from './hooks/animation';
import type { createMaskingHook } from './hooks/masking';
import type { createRemovalHook } from './hooks/removal';
import type { BrowserScreenshotHook } from './hooks/types';
import {
  createBrowserScreenshotAdapter,
  screenshot,
  toSafeFilename,
} from './screenshot';
import type { waitForStable } from './wait-for-stable';

type Commands = typeof commands;
type SetupHook = NonNullable<BrowserScreenshotHook['setup']>;

// Mock the Vitest browser commands
vi.mock('vitest/browser', () => ({
  commands: {
    resolveScreenshotFilepath: vi
      .fn<Commands['resolveScreenshotFilepath']>()
      .mockResolvedValue('/test/screenshot.png'),
    __storycap_takeScreenshot: vi
      .fn<Commands['__storycap_takeScreenshot']>()
      .mockResolvedValue('base64-screenshot-data'),
    __storycap_prepareViewport: vi
      .fn<Commands['__storycap_prepareViewport']>()
      .mockResolvedValue(undefined),
    __storycap_restoreViewport: vi
      .fn<Commands['__storycap_restoreViewport']>()
      .mockResolvedValue(undefined),
    __storycap_resetPointer: vi
      .fn<Commands['__storycap_resetPointer']>()
      .mockResolvedValue(undefined),
    __storycap_warn: vi
      .fn<Commands['__storycap_warn']>()
      .mockResolvedValue(undefined),
  },
}));

// Mock the hook modules
vi.mock('./hooks/animation', () => ({
  createAnimationsHook: vi
    .fn<typeof createAnimationsHook>()
    .mockReturnValue({ setup: vi.fn<SetupHook>() }),
}));

vi.mock('./hooks/removal', () => ({
  createRemovalHook: vi
    .fn<typeof createRemovalHook>()
    .mockReturnValue({ setup: vi.fn<SetupHook>() }),
}));

vi.mock('./hooks/masking', () => ({
  createMaskingHook: vi
    .fn<typeof createMaskingHook>()
    .mockReturnValue({ setup: vi.fn<SetupHook>() }),
}));

vi.mock('./wait-for-stable', () => ({
  waitForStable: vi.fn<typeof waitForStable>().mockResolvedValue(undefined),
}));

// Mock crypto.subtle for hash function
Object.defineProperty(global, 'window', {
  value: {
    crypto: {
      subtle: {
        digest: vi.fn<SubtleCrypto['digest']>().mockImplementation(() => {
          const buffer = new ArrayBuffer(32);
          const view = new Uint8Array(buffer);
          view.fill(0x42); // Fill with 0x42 for consistent hash
          return Promise.resolve(buffer);
        }),
      },
    },
  },
  configurable: true,
});

Object.defineProperty(global, 'atob', {
  value: vi.fn<typeof atob>().mockImplementation((data: string) => {
    return Buffer.from(data, 'base64').toString('binary');
  }),
  configurable: true,
});

describe('createBrowserScreenshotAdapter', () => {
  type TestContextWithStory = TestContext & {
    story: {
      id: string;
      storyName: string;
      parameters: Record<string, any>;
    };
  };

  let mockPage: BrowserPage;
  let mockContext: TestContextWithStory;

  beforeEach(() => {
    vi.clearAllMocks();

    mockPage = {
      screenshot: vi
        .fn<() => Promise<{ base64: string }>>()
        .mockResolvedValue({ base64: 'base64screenshot' }),
    } as any;

    mockContext = {
      story: {
        id: 'button--primary',
        storyName: 'Primary Button',
        parameters: {
          screenshot: { delay: 100 },
        },
      },
      task: {
        name: 'The Primary',
        file: {
          name: 'Button.stories.tsx',
        },
      },
    } as any;
  });

  test('should create context correctly', () => {
    const adapter = createBrowserScreenshotAdapter();
    const context = adapter.createContext(mockContext);

    expect(context).toEqual({
      id: 'button--primary',
      name: 'Primary Button',
      file: 'Button.stories.tsx',
      displayName: 'The Primary',
    });
  });

  // `resolveScreenshotFilename` substitutes keys in order, so a placeholder
  // inside an earlier value is substituted again; the display name is free
  // text and must come last to be written as it is.
  test('puts the display name last, so placeholders in it are kept', () => {
    const adapter = createBrowserScreenshotAdapter();
    const context = adapter.createContext({
      ...mockContext,
      task: { ...mockContext.task, name: 'Shows [id] [name] [file] $&' },
    } as any);

    expect(Object.keys(context).at(-1)).toBe('displayName');
    expect(
      resolveScreenshotFilename(
        { dir: '/out', file: '[name]/[displayName].png' },
        context,
      ),
    ).toBe('Primary Button/Shows [id] [name] [file] $&.png');
  });

  test('takes the display name from a top-level test whose suite is the file', () => {
    const file = { name: 'Button.stories.tsx' };
    const adapter = createBrowserScreenshotAdapter();
    const context = adapter.createContext({
      ...mockContext,
      task: { name: 'The Primary', file, suite: file },
    } as any);

    expect(context.displayName).toBe('The Primary');
  });

  // Storybook's Vitest transform puts a story with `.test()` children in a
  // suite named after the story plus two spaces.
  test.each(['base story', 'reaches state A'])(
    'takes the display name of a CSF Next story from its suite in the %s test',
    (testName) => {
      const file = { name: 'Button.stories.tsx' };
      const adapter = createBrowserScreenshotAdapter();
      const context = adapter.createContext({
        ...mockContext,
        task: {
          name: testName,
          file,
          suite: { name: 'My Display/Name  ', file, suite: file },
        },
      } as any);

      expect(context.displayName).toBe('My Display_Name');
    },
  );

  test('removes only the two spaces Storybook adds to the suite name', () => {
    const file = { name: 'Button.stories.tsx' };
    const adapter = createBrowserScreenshotAdapter();
    const context = adapter.createContext({
      ...mockContext,
      task: {
        name: 'base story',
        file,
        suite: { name: ' Padded  ', file, suite: file },
      },
    } as any);

    expect(context.displayName).toBe(' Padded');
  });

  test('uses the test name when its suite name does not end in two spaces', () => {
    const file = { name: 'Button.stories.tsx' };
    const adapter = createBrowserScreenshotAdapter();
    const context = adapter.createContext({
      ...mockContext,
      task: {
        name: 'The Primary',
        file,
        suite: { name: 'group', file, suite: file },
      },
    } as any);

    expect(context.displayName).toBe('The Primary');
  });

  test('should get parameters from story', () => {
    const adapter = createBrowserScreenshotAdapter();
    const parameters = adapter.getParameters(mockPage, mockContext);

    expect(parameters).toEqual({ delay: 100 });
  });

  test('should return empty object when no screenshot parameters', () => {
    const contextWithoutParams = {
      ...mockContext,
      story: {
        ...mockContext.story,
        parameters: {},
      },
    };

    const adapter = createBrowserScreenshotAdapter();
    const parameters = adapter.getParameters(mockPage, contextWithoutParams);

    expect(parameters).toEqual({});
  });

  test('should resolve filepath using commands', async () => {
    const { commands } = await import('vitest/browser');
    const adapter = createBrowserScreenshotAdapter();
    const context = {
      id: 'test-id',
      name: 'test-name',
      displayName: 'Test Name',
      file: 'test.ts',
    };

    const filepath = await adapter.resolveFilepath(context);

    expect(commands.resolveScreenshotFilepath).toHaveBeenCalledWith(context);
    expect(filepath).toBe('/test/screenshot.png');
  });

  test('should create hash from base64 data', async () => {
    const adapter = createBrowserScreenshotAdapter();
    const testData = 'dGVzdGRhdGE='; // 'testdata' in base64

    const hash = await adapter.createHash(testData);

    expect(global.atob).toHaveBeenCalledWith(testData);
    expect(global.window.crypto.subtle.digest).toHaveBeenCalledWith(
      'SHA-256',
      expect.any(Uint8Array),
    );
    expect(hash).toBe(
      '4242424242424242424242424242424242424242424242424242424242424242',
    );
  });

  test('should wait for stable using waitForStable', async () => {
    const { waitForStable } = await import('./wait-for-stable.js');
    const adapter = createBrowserScreenshotAdapter();
    const context = {
      id: 'test-id',
      name: 'test-name',
      displayName: 'Test Name',
      file: 'test.ts',
    };
    const options = { enabled: true, retries: 100 };

    await adapter.waitForStable(mockPage, context, options);

    expect(waitForStable).toHaveBeenCalledWith(context, options);
  });

  test('should take the signal from the Vitest test context', () => {
    const controller = new AbortController();
    const adapter = createBrowserScreenshotAdapter();

    const signal = adapter.getSignal?.({
      ...mockContext,
      signal: controller.signal,
    });

    expect(signal).toBe(controller.signal);
  });

  test('should take screenshot via browser command', async () => {
    const { commands } = await import('vitest/browser');
    const adapter = createBrowserScreenshotAdapter();
    const filepath = '/test/screenshot.png';
    const options = {
      fullPage: true,
      omitBackground: false,
      scale: 'device' as const,
      type: 'png' as const,
      viewport: null,
    };

    const result = await adapter.takeScreenshot(mockPage, filepath, options);

    expect(commands.__storycap_takeScreenshot).toHaveBeenCalledWith(filepath, {
      fullPage: true,
      omitBackground: false,
      scale: 'device',
      type: 'png',
      viewport: null,
    });
    expect(result).toBe('base64-screenshot-data');
  });

  test('should take JPEG screenshot via browser command', async () => {
    const { commands } = await import('vitest/browser');
    const adapter = createBrowserScreenshotAdapter();
    const filepath = '/test/screenshot.jpg';
    const options = {
      fullPage: false,
      omitBackground: true,
      scale: 'css' as const,
      type: 'jpeg' as const,
      viewport: null,
    };

    await adapter.takeScreenshot(mockPage, filepath, options);

    expect(commands.__storycap_takeScreenshot).toHaveBeenCalledWith(filepath, {
      fullPage: false,
      omitBackground: true,
      scale: 'css',
      type: 'jpeg',
      viewport: null,
    });
  });

  test('should forward per-story viewport override to browser commands', async () => {
    const { commands } = await import('vitest/browser');
    const adapter = createBrowserScreenshotAdapter();
    const context = {
      id: 'test-id',
      name: 'test-name',
      displayName: 'Test Name',
      file: 'test.ts',
    };
    const viewport = { height: 800 };

    await adapter.prepareCapture?.(mockPage, context, viewport);

    expect(commands.__storycap_prepareViewport).toHaveBeenCalledWith(viewport);

    await adapter.takeScreenshot(mockPage, '/test/screenshot.png', {
      fullPage: true,
      omitBackground: false,
      scale: 'device',
      type: 'png',
      viewport,
    });

    expect(commands.__storycap_takeScreenshot).toHaveBeenCalledWith(
      '/test/screenshot.png',
      {
        fullPage: true,
        omitBackground: false,
        scale: 'device',
        type: 'png',
        viewport,
      },
    );
  });

  // happy-dom accepts any value in `CSS.supports`, so only the property
  // checked is asserted here.
  test('should check the mask color as a background', () => {
    const supports = vi.fn<typeof CSS.supports>().mockReturnValue(false);
    vi.stubGlobal('CSS', { supports });
    const adapter = createBrowserScreenshotAdapter();

    expect(adapter.isValidMaskColor?.(mockPage, 'not-a-color')).toBe(false);
    expect(supports).toHaveBeenCalledWith('background', 'not-a-color');
    vi.unstubAllGlobals();
  });

  test.each([
    { selector: '.a > b', valid: true },
    { selector: '[data-testid="x"]', valid: true },
    { selector: '[[', valid: false },
  ])('should check the selector $selector', ({ selector, valid }) => {
    const adapter = createBrowserScreenshotAdapter();

    expect(adapter.isValidSelector?.(mockPage, selector)).toBe(valid);
  });

  test('should count the elements matching a selector', () => {
    const adapter = createBrowserScreenshotAdapter();
    document.body.innerHTML = '<div class="a"></div><div class="a"></div>';

    expect(adapter.countElements?.(mockPage, '.a')).toBe(2);
    expect(adapter.countElements?.(mockPage, '.typo')).toBe(0);
  });

  test('should send warnings to the plugin', async () => {
    const { commands } = await import('vitest/browser');
    const adapter = createBrowserScreenshotAdapter();

    await adapter.warn?.('a warning');

    expect(commands.__storycap_warn).toHaveBeenCalledWith('a warning');
  });

  test('should accept viewport overrides at the size limits', async () => {
    const { commands } = await import('vitest/browser');
    const adapter = createBrowserScreenshotAdapter();
    const context = {
      id: 'test-id',
      name: 'test-name',
      displayName: 'Test Name',
      file: 'test.ts',
    };
    const viewport = { width: 1, height: 10_000_000 };

    await adapter.prepareCapture?.(mockPage, context, viewport);

    expect(commands.__storycap_prepareViewport).toHaveBeenCalledWith(viewport);
  });

  test('should not forward a null viewport override to the browser command', async () => {
    const { commands } = await import('vitest/browser');
    const adapter = createBrowserScreenshotAdapter();
    const context = {
      id: 'test-id',
      name: 'test-name',
      displayName: 'Test Name',
      file: 'test.ts',
    };

    await adapter.prepareCapture?.(mockPage, context, null);

    // Vitest 5 throws on a `null` first argument while probing for a Locator,
    // so the resolved `viewport: null` default must not reach the command.
    expect(commands.__storycap_prepareViewport).toHaveBeenCalledTimes(1);
    expect(commands.__storycap_prepareViewport).toHaveBeenCalledWith();
  });

  test('should return hook creation functions', async () => {
    const { createAnimationsHook } = await import('./hooks/animation.js');
    const { createRemovalHook } = await import('./hooks/removal.js');
    const { createMaskingHook } = await import('./hooks/masking.js');

    const adapter = createBrowserScreenshotAdapter();

    expect(adapter.createAnimationsHook).toBe(createAnimationsHook);
    expect(adapter.createRemovalHook).toBe(createRemovalHook);
    expect(adapter.createMaskingHook).toBe(createMaskingHook);
  });
});

describe('toSafeFilename', () => {
  test.each([
    ['🎉 party', '🎉 party'],
    ['a/b', 'a_b'],
    ['a\\b', 'a_b'],
    ['../../escaped', '.._.._escaped'],
    ['..', '__'],
    ['.', '_'],
    ['...', '...'],
    ['<x>:"|?*', '_x______'],
    ['tab\there\nnull\u0000', 'tab_here_null_'],
    ['Price $& [name]', 'Price $& [name]'],
  ])('%j becomes %j', (input, expected) => {
    expect(toSafeFilename(input)).toBe(expected);
  });
});

describe('screenshot', () => {
  const createStoryContext = (parameters: Record<string, any> = {}) =>
    Object.assign(() => {}, {
      story: {
        id: 'hover--b-no-hover',
        storyName: 'B No Hover',
        parameters,
      },
      task: { name: 'B No Hover', file: { name: 'HoverLeak.stories.jsx' } },
    }) as unknown as TestContext;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('moves the pointer away after the capture, not before it', async () => {
    const { commands } = await import('vitest/browser');

    await screenshot({} as BrowserPage, createStoryContext());

    expect(commands.__storycap_resetPointer).toHaveBeenCalledTimes(1);
    const [takeOrder] = vi.mocked(commands.__storycap_takeScreenshot).mock
      .invocationCallOrder;
    const [restoreOrder] = vi.mocked(commands.__storycap_restoreViewport).mock
      .invocationCallOrder;
    const [resetOrder] = vi.mocked(commands.__storycap_resetPointer).mock
      .invocationCallOrder;
    expect(resetOrder).toBeGreaterThan(takeOrder!);
    expect(resetOrder).toBeGreaterThan(restoreOrder!);
  });

  test('moves the pointer away for a skipped story too', async () => {
    const { commands } = await import('vitest/browser');

    await screenshot(
      {} as BrowserPage,
      createStoryContext({ screenshot: { skip: true } }),
    );

    expect(commands.__storycap_takeScreenshot).not.toHaveBeenCalled();
    expect(commands.__storycap_resetPointer).toHaveBeenCalledTimes(1);
  });

  test('moves the pointer away when the capture fails', async () => {
    const { commands } = await import('vitest/browser');
    vi.mocked(commands.__storycap_takeScreenshot).mockRejectedValueOnce(
      new Error('capture failed'),
    );

    await expect(
      screenshot({} as BrowserPage, createStoryContext()),
    ).rejects.toThrow('capture failed');
    expect(commands.__storycap_resetPointer).toHaveBeenCalledTimes(1);
  });

  test('a failed reset keeps the capture error', async () => {
    const { commands } = await import('vitest/browser');
    vi.mocked(commands.__storycap_takeScreenshot).mockRejectedValueOnce(
      new Error('capture failed'),
    );
    vi.mocked(commands.__storycap_resetPointer).mockRejectedValueOnce(
      new Error('reset failed'),
    );

    await expect(
      screenshot({} as BrowserPage, createStoryContext()),
    ).rejects.toThrow('capture failed');
  });
});
