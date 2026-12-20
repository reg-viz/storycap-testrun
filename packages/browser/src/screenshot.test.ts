import { resolveScreenshotFilename } from '@storycap-testrun/internal';
import { afterEach, describe, test, expect, vi, beforeEach } from 'vitest';
import type { TestContext } from 'vitest';
import type { BrowserPage, commands } from 'vitest/browser';
import type { createAnimationsHook } from './hooks/animation';
import type { createMaskingHook } from './hooks/masking';
import type { createRemovalHook } from './hooks/removal';
import type { BrowserScreenshotHook } from './hooks/types';
import { getPointer, type trackPointer } from './pointer';
import {
  createBrowserScreenshotAdapter,
  getStorybookViewport,
  getDefaultStabilityTimeout,
  screenshot,
  toSafeFilename,
} from './screenshot';
import type {
  readMetrics,
  waitForLoadingResources,
  waitForStable,
} from './wait-for-stable';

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
    __storycap_moveScreenshot: vi
      .fn<Commands['__storycap_moveScreenshot']>()
      .mockResolvedValue(undefined),
    __storycap_removeScreenshot: vi
      .fn<Commands['__storycap_removeScreenshot']>()
      .mockResolvedValue(undefined),
    __storycap_readLoadingDuringTake: vi
      .fn<Commands['__storycap_readLoadingDuringTake']>()
      .mockResolvedValue([]),
    __storycap_abortScreenshot: vi
      .fn<Commands['__storycap_abortScreenshot']>()
      .mockResolvedValue(undefined),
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
    __storycap_reportWarning: vi
      .fn<Commands['__storycap_reportWarning']>()
      .mockResolvedValue(undefined),
    __storycap_readStrictEnvironment: vi
      .fn<Commands['__storycap_readStrictEnvironment']>()
      .mockResolvedValue('1'),
    __storycap_prepareDiagnostics: vi
      .fn<Commands['__storycap_prepareDiagnostics']>()
      .mockResolvedValue(true),
    __storycap_writeDiagnostics: vi
      .fn<Commands['__storycap_writeDiagnostics']>()
      .mockResolvedValue([]),
    __storycap_readRepeatEnvironment: vi
      .fn<Commands['__storycap_readRepeatEnvironment']>()
      .mockResolvedValue({ repeat: undefined, cpuSlowdown: undefined }),
    __storycap_prepareRepeat: vi
      .fn<Commands['__storycap_prepareRepeat']>()
      .mockResolvedValue([]),
    __storycap_writeRepeatReport: vi
      .fn<Commands['__storycap_writeRepeatReport']>()
      .mockResolvedValue([]),
    __storycap_prepareRecord: vi
      .fn<Commands['__storycap_prepareRecord']>()
      .mockResolvedValue(false),
    __storycap_writeRecord: vi
      .fn<Commands['__storycap_writeRecord']>()
      .mockResolvedValue(''),
  },
  server: { config: { hookTimeout: 30_000 }, browser: 'chromium' },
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

vi.mock('./pointer', () => ({
  trackPointer: vi.fn<typeof trackPointer>(),
  getPointer: vi.fn<typeof getPointer>().mockReturnValue(null),
}));

vi.mock('./wait-for-stable', () => ({
  readMetrics: vi.fn<typeof readMetrics>().mockResolvedValue(null),
  waitForStable: vi.fn<typeof waitForStable>().mockResolvedValue(undefined),
  waitForLoadingResources: vi
    .fn<typeof waitForLoadingResources>()
    .mockResolvedValue([]),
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

// The `window` above is a stand-in without a frame size of its own.
const setFrameSize = (width: number, height: number) => {
  Object.assign(window, { innerWidth: width, innerHeight: height });
};
const clearFrameSize = () => {
  Reflect.deleteProperty(window, 'innerWidth');
  Reflect.deleteProperty(window, 'innerHeight');
};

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
      testName: '',
    });
  });

  // `resolveScreenshotFilename` substitutes keys in order, so a placeholder
  // inside an earlier value is substituted again; the display name and the
  // test name are free text and must come after the other keys.
  test('puts the display name and the test name last', () => {
    const adapter = createBrowserScreenshotAdapter();
    const context = adapter.createContext(mockContext);

    expect(Object.keys(context)).toEqual([
      'id',
      'file',
      'name',
      'displayName',
      'testName',
    ]);
  });

  test('keeps placeholders written in the display name', () => {
    const adapter = createBrowserScreenshotAdapter();
    const context = adapter.createContext({
      ...mockContext,
      task: { ...mockContext.task, name: 'Shows [id] [name] [file] $&' },
    } as any);

    expect(
      resolveScreenshotFilename(
        { dir: '/out', file: '[name]/[displayName].png' },
        context,
      ),
    ).toBe('Primary Button/Shows [id] [name] [file] $&.png');
  });

  test('keeps placeholders written in a test name', () => {
    const file = { name: 'Button.stories.tsx' };
    const adapter = createBrowserScreenshotAdapter();
    const context = adapter.createContext({
      ...mockContext,
      task: {
        name: 'Shows [id] [name] [file] $&',
        file,
        suite: { name: 'The Primary  ', file, suite: file },
        meta: { storyId: 'button--primary:shows-id-name-file' },
      },
    } as any);

    expect(
      resolveScreenshotFilename(
        { dir: '/out', file: '[name]/[displayName]/[testName].png' },
        context,
      ),
    ).toBe(
      'Primary Button/Shows [id] [name] [file] $&/The Primary/Shows [id] [name] [file] $&.png',
    );
  });

  describe('a CSF Next story with `.test()` children', () => {
    const file = { name: 'Button.stories.tsx' };
    const createStoryTestContext = (name: string, storyId: string) =>
      ({
        ...mockContext,
        task: {
          name,
          file,
          suite: { name: 'The Primary  ', file, suite: file },
          meta: { storyId },
        },
      }) as any;

    test('names a child test after the export name and the test name', () => {
      const adapter = createBrowserScreenshotAdapter();
      const context = adapter.createContext(
        createStoryTestContext(
          'reaches state A',
          'button--primary:reaches-state-a',
        ),
      );

      expect(context).toEqual({
        id: 'button--primary',
        name: 'Primary Button/reaches state A',
        file: 'Button.stories.tsx',
        displayName: 'The Primary',
        testName: 'reaches state A',
      });
    });

    test('keeps the story name in the base test', () => {
      const adapter = createBrowserScreenshotAdapter();
      const context = adapter.createContext(
        createStoryTestContext('base story', 'button--primary'),
      );

      expect(context.name).toBe('Primary Button');
      expect(context.testName).toBe('');
    });

    test.each([
      ['reaches/state B', 'reaches_state B'],
      ['../escaped', '.._escaped'],
      ['..', '__'],
    ])(
      'makes the test name %j safe for a file name as %j',
      (name, expected) => {
        const adapter = createBrowserScreenshotAdapter();
        const context = adapter.createContext(
          createStoryTestContext(name, 'button--primary:slug'),
        );

        expect(context.testName).toBe(expected);
        expect(context.name).toBe(`Primary Button/${expected}`);
      },
    );

    test('does not read a story id that only starts with this one as a child', () => {
      const adapter = createBrowserScreenshotAdapter();
      const context = adapter.createContext(
        createStoryTestContext('Primary Large', 'button--primary-large'),
      );

      expect(context.testName).toBe('');
    });
  });

  describe('takeScreenshot', () => {
    const imageOptions = {
      fullPage: true,
      omitBackground: false,
      scale: 'css',
      type: 'png',
      viewport: null,
    } as const;

    test('asks the plugin to stop the take when the signal aborts, and not after the take ended', async () => {
      const { commands } = await import('vitest/browser');
      const controller = new AbortController();
      let finish = () => {};
      vi.mocked(commands.__storycap_takeScreenshot).mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            finish = () => resolve('done');
          }),
      );
      const adapter = createBrowserScreenshotAdapter();

      const taking = adapter.takeScreenshot(mockPage, '/tmp/.storycap-1.tmp', {
        ...imageOptions,
        signal: controller.signal,
      });
      controller.abort();
      finish();
      await taking;
      expect(commands.__storycap_abortScreenshot).toHaveBeenCalledWith(
        '/tmp/.storycap-1.tmp',
      );

      vi.mocked(commands.__storycap_abortScreenshot).mockClear();
      const ended = new AbortController();
      await adapter.takeScreenshot(mockPage, '/tmp/.storycap-2.tmp', {
        ...imageOptions,
        signal: ended.signal,
      });
      ended.abort();
      expect(commands.__storycap_abortScreenshot).not.toHaveBeenCalled();
    });

    test('readLoadingDuringTake asks the plugin about the file of the last take', async () => {
      const { commands } = await import('vitest/browser');
      const adapter = createBrowserScreenshotAdapter();
      await expect(adapter.readLoadingDuringTake?.()).resolves.toEqual([]);
      expect(commands.__storycap_readLoadingDuringTake).not.toHaveBeenCalled();
      await adapter.takeScreenshot(
        mockPage,
        '/tmp/.storycap-1.tmp',
        imageOptions,
      );
      await adapter.takeScreenshot(
        mockPage,
        '/tmp/.storycap-2.tmp',
        imageOptions,
      );
      vi.mocked(
        commands.__storycap_readLoadingDuringTake,
      ).mockResolvedValueOnce(['/lazy.png']);

      await expect(adapter.readLoadingDuringTake?.()).resolves.toEqual([
        '/lazy.png',
      ]);
      expect(commands.__storycap_readLoadingDuringTake).toHaveBeenCalledWith(
        '/tmp/.storycap-2.tmp',
      );
    });

    test('settleTake waits for the take the abort stopped, and for no longer than a second', async () => {
      const { commands } = await import('vitest/browser');
      const adapter = createBrowserScreenshotAdapter();
      await adapter.settleTake?.();

      const controller = new AbortController();
      let stopTake = (_error: Error) => {};
      vi.mocked(commands.__storycap_takeScreenshot).mockImplementationOnce(
        () =>
          new Promise<string>((_resolve, reject) => {
            stopTake = reject;
          }),
      );
      const taking = adapter
        .takeScreenshot(mockPage, '/tmp/.storycap-1.tmp', {
          ...imageOptions,
          signal: controller.signal,
        })
        .catch(() => {});
      let settled = false;
      const settling = adapter.settleTake?.().then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);

      stopTake(new Error('aborted'));
      await settling;
      await taking;
      expect(settled).toBe(true);

      vi.useFakeTimers();
      try {
        vi.mocked(commands.__storycap_takeScreenshot).mockImplementationOnce(
          () => new Promise<string>(() => {}),
        );
        void adapter.takeScreenshot(mockPage, '/tmp/.storycap-2.tmp', {
          ...imageOptions,
        });
        const stuck = adapter.settleTake?.();
        await vi.advanceTimersByTimeAsync(1000);
        await expect(stuck).resolves.toBeUndefined();
      } finally {
        vi.useRealTimers();
      }
    });

    test('does not start a take once the signal has aborted', async () => {
      const { commands } = await import('vitest/browser');
      const controller = new AbortController();
      controller.abort(new Error('timed out'));
      const adapter = createBrowserScreenshotAdapter();

      await expect(
        adapter.takeScreenshot(mockPage, '/tmp/.storycap-1.tmp', {
          ...imageOptions,
          signal: controller.signal,
        }),
      ).rejects.toThrow('timed out');
      expect(commands.__storycap_takeScreenshot).not.toHaveBeenCalled();
    });
  });

  test('has no test name when the task has no story id', () => {
    const adapter = createBrowserScreenshotAdapter();
    const context = adapter.createContext({
      ...mockContext,
      task: { ...mockContext.task, meta: {} },
    } as any);

    expect(context.name).toBe('Primary Button');
    expect(context.testName).toBe('');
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
      testName: '',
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
      testName: '',
      file: 'test.ts',
    };
    const options = {
      metrics: { enabled: true, retries: 100 },
      network: {
        enabled: true,
        quietPeriod: 500,
        timeout: 10_000,
        minimumWait: true,
      },
    };

    await adapter.waitForStable(mockPage, context, options);

    expect(waitForStable).toHaveBeenCalledWith(
      context,
      options,
      expect.any(Function),
    );
  });

  test('should diagnose failures through the plugin, with the requests the last wait left in flight', async () => {
    const { waitForStable } = await import('./wait-for-stable.js');
    const { commands } = await import('vitest/browser');
    vi.mocked(waitForStable).mockImplementationOnce(
      async (_context, _options, recordPendingRequests) => {
        recordPendingRequests?.(['https://example.test/api']);
      },
    );
    const adapter = createBrowserScreenshotAdapter();
    const diagnostics = adapter.diagnostics!;
    const context = {
      id: 'test-id',
      name: 'test-name',
      displayName: 'Test Name',
      testName: '',
      file: 'test.ts',
    };
    const files = [
      { name: 'report.md', content: '#', encoding: 'utf8' as const },
    ];

    expect(diagnostics.getPendingRequests()).toBeNull();
    await adapter.waitForStable(mockPage, context, {
      metrics: { enabled: true, retries: 100 },
      network: {
        enabled: true,
        quietPeriod: 500,
        timeout: 10_000,
        minimumWait: true,
      },
    });
    expect(diagnostics.getPendingRequests()).toEqual([
      'https://example.test/api',
    ]);

    await expect(diagnostics.prepare(context)).resolves.toBe(true);
    expect(commands.__storycap_prepareDiagnostics).toHaveBeenCalledWith(
      context,
    );
    await diagnostics.write(mockPage, context, files);
    expect(commands.__storycap_writeDiagnostics).toHaveBeenCalledWith(
      context,
      files,
    );
    expect(diagnostics.encodeFrame('base64-data')).toBe('base64-data');
  });

  test.each([
    { result: undefined, expected: false },
    { result: { state: 'run' }, expected: false },
    { result: { state: 'pass' }, expected: false },
    { result: { state: 'fail' }, expected: true },
  ])(
    'should report a failure from the task state ($result)',
    ({ result, expected }) => {
      const adapter = createBrowserScreenshotAdapter();

      const failed = adapter.hasFailed?.({
        ...mockContext,
        task: { ...mockContext.task, result },
      } as TestContextWithStory);

      expect(failed).toBe(expected);
    },
  );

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
      pointer: null,
      omitBackground: false,
      scale: 'device',
      type: 'png',
      viewport: null,
    });
    expect(result).toBe('base64-screenshot-data');
  });

  test('should pass where the mouse is to the take command', async () => {
    const { commands } = await import('vitest/browser');
    const adapter = createBrowserScreenshotAdapter();
    vi.mocked(getPointer).mockReturnValueOnce({ x: 640, y: 420 });

    await adapter.takeScreenshot(mockPage, '/test/screenshot.png', {
      fullPage: true,
      omitBackground: false,
      scale: 'device',
      type: 'png',
      viewport: null,
    });

    expect(commands.__storycap_takeScreenshot).toHaveBeenLastCalledWith(
      '/test/screenshot.png',
      expect.objectContaining({ pointer: { x: 640, y: 420 } }),
    );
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
      pointer: null,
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
      testName: '',
      file: 'test.ts',
    };
    const viewport = { height: 800 };

    await adapter.prepareCapture?.(mockPage, context, viewport);

    expect(commands.__storycap_prepareViewport).toHaveBeenCalledWith({
      viewport,
      storybookViewport: null,
    });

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
        pointer: null,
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
    const warning = {
      check: 'unmatchedSelector' as const,
      message: 'a warning',
      story: {
        id: 'test-id',
        name: 'test-name',
        displayName: 'Test name',
        testName: '',
        file: 'test.ts',
      },
    };

    await adapter.reportWarning?.(warning);

    expect(commands.__storycap_reportWarning).toHaveBeenCalledWith(warning);
  });

  test('should read strict mode from the plugin', async () => {
    const adapter = createBrowserScreenshotAdapter();

    await expect(adapter.readStrictEnvironment?.()).resolves.toBe('1');
  });

  test('should accept viewport overrides at the size limits', async () => {
    const { commands } = await import('vitest/browser');
    const adapter = createBrowserScreenshotAdapter();
    const context = {
      id: 'test-id',
      name: 'test-name',
      displayName: 'Test Name',
      testName: '',
      file: 'test.ts',
    };
    const viewport = { width: 1, height: 10_000_000 };

    await adapter.prepareCapture?.(mockPage, context, viewport);

    expect(commands.__storycap_prepareViewport).toHaveBeenCalledWith({
      viewport,
      storybookViewport: null,
    });
  });

  test('should not send a null viewport override as the first argument', async () => {
    const { commands } = await import('vitest/browser');
    const adapter = createBrowserScreenshotAdapter();
    const context = {
      id: 'test-id',
      name: 'test-name',
      displayName: 'Test Name',
      testName: '',
      file: 'test.ts',
    };

    await adapter.prepareCapture?.(mockPage, context, null);

    // Vitest 5 throws on a `null` first argument while probing for a Locator,
    // so the resolved `viewport: null` default must travel inside an object.
    expect(commands.__storycap_prepareViewport).toHaveBeenCalledTimes(1);
    expect(commands.__storycap_prepareViewport).toHaveBeenCalledWith({
      viewport: null,
      storybookViewport: null,
    });
  });

  test('should forward the Storybook viewport it was created with', async () => {
    const { commands } = await import('vitest/browser');
    const storybookViewport = { width: 320, height: 568 };
    const adapter = createBrowserScreenshotAdapter({ storybookViewport });
    const context = {
      id: 'test-id',
      name: 'test-name',
      displayName: 'Test Name',
      testName: '',
      file: 'test.ts',
    };

    await adapter.prepareCapture?.(mockPage, context, { width: 500 });

    expect(commands.__storycap_prepareViewport).toHaveBeenCalledWith({
      viewport: { width: 500 },
      storybookViewport,
    });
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

describe('getStorybookViewport', () => {
  const story = (
    parameters: Record<string, any>,
    globals?: Record<string, any>,
  ) => ({
    id: 'probe--story',
    storyName: 'Story',
    parameters,
    ...(globals != null && { globals }),
  });

  beforeEach(() => {
    setFrameSize(320, 568);
  });

  afterEach(() => {
    clearFrameSize();
  });

  test.each([
    ['a viewport global', story({}, { viewport: { value: 'mobile1' } })],
    [
      'a default viewport parameter',
      story({ viewport: { defaultViewport: 'tablet' } }),
    ],
  ])('reads the frame size for %s', (_, input) => {
    expect(getStorybookViewport(input)).toEqual({ width: 320, height: 568 });
  });

  // addon-vitest keeps its 1200x900 default frame for a viewport name it does
  // not know, and its Storybook 11 version ignores `defaultViewport`.
  test.each([
    ['a viewport name Storybook does not know', {}, { value: 'unknown' }],
    ['a default viewport parameter it ignores', { defaultViewport: 'tablet' }],
  ])('returns null for %s', (_, viewport, global?: object) => {
    setFrameSize(1200, 900);

    expect(
      getStorybookViewport(
        story({ viewport }, global == null ? undefined : { viewport: global }),
      ),
    ).toBeNull();
  });

  test.each([
    ['no viewport', story({})],
    ['an empty viewport global', story({}, { viewport: { value: '' } })],
    ['a viewport global that is a string', story({}, { viewport: 'mobile1' })],
    [
      'a disabled viewport parameter',
      story(
        { viewport: { disable: true, defaultViewport: 'tablet' } },
        { viewport: { value: 'mobile1' } },
      ),
    ],
    [
      'a viewport parameter disabled with `disabled`',
      story(
        { viewport: { disabled: true } },
        { viewport: { value: 'mobile1' } },
      ),
    ],
    ['parameters that are missing', { ...story({}), parameters: undefined }],
  ])('returns null for %s', (_, input) => {
    expect(getStorybookViewport(input as any)).toBeNull();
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

describe('getDefaultStabilityTimeout', () => {
  test('should take 80% of the Vitest hookTimeout the adapter reads', () => {
    expect(
      createBrowserScreenshotAdapter().getDefaultStabilityTimeout(),
    ).toEqual({
      timeout: 24_000,
      basis: '80% of the Vitest `hookTimeout` of 30000 ms',
      runnerTimeout: 30_000,
    });
  });

  test.each([
    { hookTimeout: 10_000, timeout: 8000 },
    { hookTimeout: 1001, timeout: 800 },
  ])(
    'should take $timeout ms for a hookTimeout of $hookTimeout ms',
    ({ hookTimeout, timeout }) => {
      expect(getDefaultStabilityTimeout(hookTimeout).timeout).toBe(timeout);
    },
  );

  test.each([0, -1, Number.POSITIVE_INFINITY])(
    'should fall back to 80% of the Vitest default for a hookTimeout of %o, which sets no limit',
    (hookTimeout) => {
      expect(getDefaultStabilityTimeout(hookTimeout)).toEqual({
        timeout: 24_000,
        basis: `80% of the 30000 ms default Vitest \`hookTimeout\`, since the configured \`hookTimeout\` of ${hookTimeout} sets no limit`,
      });
    },
  );
});

describe('screenshot', () => {
  const createStoryContext = (
    parameters: Record<string, any> = {},
    task: Record<string, unknown> = {},
  ) =>
    Object.assign(() => {}, {
      story: {
        id: 'hover--b-no-hover',
        storyName: 'B No Hover',
        parameters,
      },
      task: {
        name: 'B No Hover',
        file: { name: 'HoverLeak.stories.jsx' },
        ...task,
      },
    }) as unknown as TestContext;

  beforeEach(async () => {
    vi.clearAllMocks();
    // Records are off unless a test turns them on; clearAllMocks keeps that.
    const { commands } = await import('vitest/browser');
    vi.mocked(commands.__storycap_prepareRecord).mockResolvedValue(false);
  });

  // Vitest's own test context is a function object.
  test('accepts a test context that is a plain object', async () => {
    const { commands } = await import('vitest/browser');
    const context = { ...createStoryContext() } as TestContext;

    await screenshot({} as BrowserPage, context);

    expect(commands.__storycap_takeScreenshot).toHaveBeenCalled();
  });

  test.each([null, undefined, 'context'])(
    'rejects %j as the test context',
    async (context) => {
      await expect(
        screenshot({} as BrowserPage, context as unknown as TestContext),
      ).rejects.toThrow('The test context is not an object.');
    },
  );

  test('sends the frame size of a story that sets a Storybook viewport', async () => {
    const { commands } = await import('vitest/browser');
    setFrameSize(320, 568);
    const context = createStoryContext();
    Object.assign((context as any).story, {
      globals: { viewport: { value: 'mobile1', isRotated: false } },
    });

    try {
      await screenshot({} as BrowserPage, context);
    } finally {
      clearFrameSize();
    }

    expect(commands.__storycap_prepareViewport).toHaveBeenCalledWith({
      viewport: null,
      storybookViewport: { width: 320, height: 568 },
    });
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

  test('does not capture a story whose test failed, unless captureFailed is set', async () => {
    const { commands } = await import('vitest/browser');
    const context = createStoryContext();
    Object.assign(context.task, { result: { state: 'fail' } });

    await screenshot({} as BrowserPage, context);

    expect(commands.__storycap_takeScreenshot).not.toHaveBeenCalled();
    expect(commands.__storycap_resetPointer).toHaveBeenCalledTimes(1);

    await screenshot({} as BrowserPage, context, { captureFailed: true });

    expect(commands.__storycap_takeScreenshot).toHaveBeenCalled();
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

  describe('the layout option', () => {
    const bodyClassAtCapture = async () => {
      const { commands } = await import('vitest/browser');
      let className: string | undefined;
      vi.mocked(commands.__storycap_takeScreenshot).mockImplementationOnce(
        async () => {
          className = document.body.className;
          return 'base64-screenshot-data';
        },
      );
      return () => className;
    };

    afterEach(() => {
      document.body.className = '';
    });

    test('lays the story out by its layout parameter only while it is captured', async () => {
      const captured = await bodyClassAtCapture();

      await screenshot(
        {} as BrowserPage,
        createStoryContext({ layout: 'centered' }),
        { layout: true },
      );

      expect(captured()).toBe('sb-show-main sb-main-centered');
      expect(document.body.className).toBe('');
    });

    test('leaves the page as it is when off', async () => {
      const captured = await bodyClassAtCapture();

      await screenshot(
        {} as BrowserPage,
        createStoryContext({ layout: 'centered' }),
      );

      expect(captured()).toBe('');
    });

    test('undoes the layout when the capture fails', async () => {
      const { commands } = await import('vitest/browser');
      vi.mocked(commands.__storycap_takeScreenshot).mockRejectedValueOnce(
        new Error('capture failed'),
      );

      await expect(
        screenshot({} as BrowserPage, createStoryContext(), { layout: true }),
      ).rejects.toThrow('capture failed');
      expect(document.body.className).toBe('');
    });
  });

  describe('a test that runs concurrently', () => {
    const file = { name: 'HoverLeak.stories.jsx' };

    test.each([
      ['the test is concurrent', { concurrent: true }],
      [
        'the suite holding the test is concurrent',
        { suite: { name: 'B No Hover  ', concurrent: true, suite: file } },
      ],
    ])('fails without capturing when %s', async (_, task) => {
      const { commands } = await import('vitest/browser');

      await expect(
        screenshot({} as BrowserPage, createStoryContext({}, task)),
      ).rejects.toThrow(
        'Cannot capture story "B No Hover" (hover--b-no-hover): its test runs concurrently with other tests in the same file, and those stories render into one shared page, so every screenshot would show whichever story rendered last. Run the Storybook tests in sequence: do not pass `--sequence.concurrent`, and set `sequence.concurrent` to `false` in the Vitest project that runs them (Vitest 4 reads it only from the root config).',
      );
      expect(commands.resolveScreenshotFilepath).not.toHaveBeenCalled();
      expect(commands.__storycap_takeScreenshot).not.toHaveBeenCalled();
      expect(commands.__storycap_prepareDiagnostics).toHaveBeenCalledTimes(1);
      expect(commands.__storycap_prepareRecord).toHaveBeenCalledTimes(1);
    });

    test('fails with the same error when removing the earlier report fails', async () => {
      const { commands } = await import('vitest/browser');
      vi.mocked(commands.__storycap_prepareDiagnostics).mockRejectedValueOnce(
        new Error('disk gone'),
      );

      await expect(
        screenshot(
          {} as BrowserPage,
          createStoryContext({}, { concurrent: true }),
        ),
      ).rejects.toThrow(/^Cannot capture story "B No Hover"/);
    });

    test('captures a test whose suites are not concurrent', async () => {
      const { commands } = await import('vitest/browser');

      await screenshot(
        {} as BrowserPage,
        createStoryContext(
          {},
          { concurrent: false, suite: { name: 'group', suite: file } },
        ),
      );

      expect(commands.__storycap_takeScreenshot).toHaveBeenCalled();
    });
  });

  describe('without the storycap plugin', () => {
    const names = [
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
    ] as const;
    type Name = (typeof names)[number];
    let saved: Partial<Record<Name, unknown>>;

    beforeEach(async () => {
      const { commands } = await import('vitest/browser');
      const record = commands as unknown as Record<Name, unknown>;
      saved = Object.fromEntries(names.map((name) => [name, record[name]]));
      for (const name of names) {
        delete record[name];
      }
    });

    afterEach(async () => {
      const { commands } = await import('vitest/browser');
      Object.assign(commands, saved);
    });

    test('names the plugin and where to add it', async () => {
      await expect(
        screenshot({} as BrowserPage, createStoryContext()),
      ).rejects.toThrow(
        'Cannot capture story "B No Hover" (hover--b-no-hover): the storycap Vitest plugin is not registered in this Vitest project, so its browser commands (`resolveScreenshotFilepath`, `__storycap_takeScreenshot`, `__storycap_moveScreenshot`, `__storycap_abortScreenshot`, `__storycap_removeScreenshot`, `__storycap_readLoadingDuringTake`, `__storycap_prepareViewport`, `__storycap_restoreViewport`, `__storycap_resetPointer`, `__storycap_warn`, `__storycap_reportWarning`, `__storycap_readStrictEnvironment`, `__storycap_prepareDiagnostics`, `__storycap_writeDiagnostics`, `__storycap_readRepeatEnvironment`, `__storycap_prepareRepeat`, `__storycap_writeRepeatReport`) do not exist. Add `storycap()` from \'@storycap-testrun/browser/vitest-plugin\' to the `plugins` of the Vitest project that runs the Storybook tests.',
      );
    });
  });

  describe('a call the hook does not wait for', () => {
    const createFinishableContext = () => {
      const handlers: (() => void)[] = [];
      const controller = new AbortController();
      const context = Object.assign(createStoryContext(), {
        signal: controller.signal,
        onTestFinished: (handler: () => void) => {
          handlers.push(handler);
        },
      });
      const finish = () => {
        for (const handler of handlers) {
          handler();
        }
      };
      return { context, controller, finish };
    };

    test('fails the test when it finishes during the capture', async () => {
      const { context, finish } = createFinishableContext();

      const capture = screenshot({} as BrowserPage, context);

      expect(finish).toThrow(
        'Cannot capture story "B No Hover" (hover--b-no-hover): `screenshot()` was still running when the test finished, because the hook that calls it does not wait for it. The next story renders while it captures, so its image is missing or shows another story. Await it, or return its promise from the hook: `afterEach(async (context) => { await screenshot(page, context); })`.',
      );
      await capture;
    });

    test('passes when the capture ended before the test finished', async () => {
      const { context, finish } = createFinishableContext();

      await screenshot({} as BrowserPage, context);

      expect(finish).not.toThrow();
    });

    test('passes when the capture failed before the test finished', async () => {
      const { commands } = await import('vitest/browser');
      vi.mocked(commands.__storycap_takeScreenshot).mockRejectedValueOnce(
        new Error('capture failed'),
      );
      const { context, finish } = createFinishableContext();

      await expect(screenshot({} as BrowserPage, context)).rejects.toThrow(
        'capture failed',
      );
      expect(finish).not.toThrow();
    });

    test('leaves a hook timeout to Vitest', async () => {
      const { context, controller, finish } = createFinishableContext();

      const capture = screenshot({} as BrowserPage, context);
      controller.abort(new Error('Hook timed out'));

      expect(finish).not.toThrow();
      await capture.catch(() => {});
    });

    test('stops when the hook times out while the repeat setting is read', async () => {
      const { commands } = await import('vitest/browser');
      const { context, controller } = createFinishableContext();
      const timeout = new Error('Hook timed out');
      vi.mocked(
        commands.__storycap_readRepeatEnvironment,
      ).mockImplementationOnce(async () => {
        controller.abort(timeout);
        return { repeat: undefined, cpuSlowdown: undefined };
      });

      await expect(screenshot({} as BrowserPage, context)).rejects.toBe(
        timeout,
      );
      expect(commands.__storycap_takeScreenshot).not.toHaveBeenCalled();
      expect(commands.__storycap_moveScreenshot).not.toHaveBeenCalled();
      // The image and report of an earlier run go, as when a capture starts.
      expect(commands.__storycap_removeScreenshot).toHaveBeenCalledWith(
        expect.stringMatching(/\.png$/),
      );
      expect(commands.__storycap_prepareDiagnostics).toHaveBeenCalled();
      expect(commands.__storycap_prepareRecord).toHaveBeenCalled();
    });

    test('captures when Vitest refuses to register the check', async () => {
      const { commands } = await import('vitest/browser');
      const context = Object.assign(createStoryContext(), {
        onTestFinished: () => {
          throw new Error('Cannot call "onTestFinished" inside a test hook.');
        },
      });

      await screenshot({} as BrowserPage, context);

      expect(commands.__storycap_takeScreenshot).toHaveBeenCalled();
    });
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

  test('removes the record of a captured story when the reset after it fails', async () => {
    const { commands } = await import('vitest/browser');
    vi.mocked(commands.__storycap_prepareRecord).mockResolvedValue(true);
    vi.mocked(commands.__storycap_resetPointer).mockRejectedValueOnce(
      new Error('reset failed'),
    );

    await expect(
      screenshot({} as BrowserPage, createStoryContext()),
    ).rejects.toThrow('reset failed');

    const prepares = vi.mocked(commands.__storycap_prepareRecord).mock
      .invocationCallOrder;
    const [write] = vi.mocked(commands.__storycap_writeRecord).mock
      .invocationCallOrder;
    expect(prepares.at(-1)).toBeGreaterThan(write!);
  });

  test('captures repeatedly into the diagnostics directory when STORYCAP_REPEAT is set', async () => {
    const { commands } = await import('vitest/browser');
    vi.mocked(commands.__storycap_readRepeatEnvironment).mockResolvedValueOnce({
      repeat: '2',
      cpuSlowdown: undefined,
    });
    vi.mocked(commands.__storycap_prepareRepeat).mockResolvedValueOnce([
      '/diagnostics/capture-01.png',
      '/diagnostics/capture-02.png',
    ]);
    const context = createStoryContext();
    const run = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    Object.assign((context as any).story, { run });

    await screenshot({} as BrowserPage, context);

    expect(run).toHaveBeenCalledTimes(1);
    expect(commands.resolveScreenshotFilepath).not.toHaveBeenCalled();
    expect(
      vi
        .mocked(commands.__storycap_moveScreenshot)
        .mock.calls.map(([, to]) => to),
    ).toEqual(['/diagnostics/capture-01.png', '/diagnostics/capture-02.png']);
    expect(commands.__storycap_warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'Repeated capture of story "B No Hover" (hover--b-no-hover): all 2 captures are identical',
      ),
    );
  });

  test('removes the earlier record before a repeated capture and again when it fails', async () => {
    const { commands } = await import('vitest/browser');
    vi.mocked(commands.__storycap_prepareRecord).mockResolvedValue(true);
    vi.mocked(commands.__storycap_readRepeatEnvironment).mockResolvedValueOnce({
      repeat: '2',
      cpuSlowdown: undefined,
    });
    vi.mocked(commands.__storycap_prepareRepeat).mockResolvedValueOnce([
      '/diagnostics/capture-01.png',
      '/diagnostics/capture-02.png',
    ]);
    const context = createStoryContext();
    const run = vi
      .fn<() => Promise<void>>()
      .mockRejectedValue(new Error('render failed'));
    Object.assign((context as any).story, { run });

    await expect(screenshot({} as BrowserPage, context)).rejects.toThrow(
      'render failed',
    );

    const prepares = vi.mocked(commands.__storycap_prepareRecord).mock
      .invocationCallOrder;
    const repeats = vi.mocked(commands.__storycap_prepareRepeat).mock
      .invocationCallOrder;
    const writes = vi.mocked(commands.__storycap_writeRecord).mock
      .invocationCallOrder;
    expect(prepares[0]).toBeLessThan(repeats[0]!);
    // The first capture wrote a `captured` record before the second failed.
    expect(writes).toHaveLength(1);
    expect(prepares.at(-1)).toBeGreaterThan(writes[0]!);
  });

  test('removes the earlier record when the repeat settings are invalid', async () => {
    const { commands } = await import('vitest/browser');
    vi.mocked(commands.__storycap_readRepeatEnvironment).mockResolvedValueOnce({
      repeat: 'many',
      cpuSlowdown: undefined,
    });

    await expect(
      screenshot({} as BrowserPage, createStoryContext()),
    ).rejects.toThrow('STORYCAP_REPEAT="many" is not a number of captures.');

    expect(commands.__storycap_prepareRecord).toHaveBeenCalledTimes(1);
    expect(commands.__storycap_takeScreenshot).not.toHaveBeenCalled();
  });

  test('moves only a verified image to the output path', async () => {
    const { commands } = await import('vitest/browser');

    await screenshot({} as BrowserPage, createStoryContext());

    const takes = vi.mocked(commands.__storycap_takeScreenshot).mock.calls;
    expect(takes).toHaveLength(2);
    const [temporary] = takes[0]!;
    expect(temporary).toMatch(/^\/test\/\.storycap-[a-z0-9]+\.tmp$/);
    expect(takes[1]![0]).toBe(temporary);
    expect(takes[0]![1]).toMatchObject({ type: 'png' });
    expect(commands.__storycap_moveScreenshot).toHaveBeenCalledWith(
      temporary,
      '/test/screenshot.png',
    );
    // Only the image an earlier run left at the output path, before the takes.
    expect(commands.__storycap_removeScreenshot).toHaveBeenCalledTimes(1);
    expect(commands.__storycap_removeScreenshot).toHaveBeenCalledWith(
      '/test/screenshot.png',
    );
    expect(
      vi.mocked(commands.__storycap_removeScreenshot).mock
        .invocationCallOrder[0],
    ).toBeLessThan(
      vi.mocked(commands.__storycap_takeScreenshot).mock
        .invocationCallOrder[0]!,
    );
  });

  test('removes the image instead when the capture fails', async () => {
    const { commands } = await import('vitest/browser');
    vi.mocked(commands.__storycap_takeScreenshot)
      .mockResolvedValueOnce('base64-screenshot-data')
      .mockRejectedValueOnce(new Error('capture failed'));

    await expect(
      screenshot({} as BrowserPage, createStoryContext()),
    ).rejects.toThrow('capture failed');

    const [temporary] = vi.mocked(commands.__storycap_takeScreenshot).mock
      .calls[0]!;
    expect(commands.__storycap_moveScreenshot).not.toHaveBeenCalled();
    expect(commands.__storycap_removeScreenshot).toHaveBeenCalledWith(
      temporary,
    );
  });
});
