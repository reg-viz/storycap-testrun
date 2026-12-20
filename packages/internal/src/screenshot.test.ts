import path from 'node:path';
import { describe, test, expect, vi, beforeEach } from 'vitest';
import type { ScreenshotContext } from './context';
import {
  MetricsTimeoutError,
  RetakeExceededError,
  ScreenshotCheckError,
  StabilityTimeoutError,
} from './error';
import type { FailureDiagnosticsAdapter } from './failure-diagnostics';
import type { ScreenshotHook } from './hook';
import type { FrameComparison, PageActivity } from './inspect-page';
import type {
  ScreenshotFlakinessParameters,
  ScreenshotParameters,
} from './parameters';
import {
  resolveScreenshotOptions,
  resolveScreenshotFilename,
  resolveScreenshotFilepath,
  retakeScreenshotIfNeeded,
  createScreenshotFunction,
  getScreenshotImageType,
  isTemporaryScreenshotFilepath,
  warnIfUnsupportedImageExtension,
  type ScreenshotOptions,
  type ScreenshotAdapter,
} from './screenshot';
import { sleep } from './utility';

type SetupHook = NonNullable<
  ScreenshotHook<unknown, ScreenshotContext>['setup']
>;

describe('resolveScreenshotOptions', () => {
  test.each([
    {
      input: {},
      expected: {
        captureFailed: false,
        flakiness: {
          metrics: { enabled: true, retries: 1000 },
          network: {
            enabled: true,
            quietPeriod: 500,
            timeout: 10_000,
            minimumWait: true,
          },
          retake: { enabled: true, interval: 100, retries: 10 },
        },
        hooks: [],
        image: { fullPage: true, omitBackground: false, scale: 'device' },
        strict: false,
      },
    },
    {
      input: { hooks: [{ setup: vi.fn<SetupHook>() }] },
      expected: {
        captureFailed: false,
        flakiness: {
          metrics: { enabled: true, retries: 1000 },
          network: {
            enabled: true,
            quietPeriod: 500,
            timeout: 10_000,
            minimumWait: true,
          },
          retake: { enabled: true, interval: 100, retries: 10 },
        },
        hooks: [{ setup: expect.any(Function) }],
        image: { fullPage: true, omitBackground: false, scale: 'device' },
        strict: false,
      },
    },
    {
      input: {
        flakiness: { metrics: { enabled: false }, retake: { retries: 5 } },
        image: { fullPage: false, scale: 'css' as const },
      },
      expected: {
        captureFailed: false,
        flakiness: {
          metrics: { enabled: false, retries: 1000 },
          network: {
            enabled: true,
            quietPeriod: 500,
            timeout: 10_000,
            minimumWait: true,
          },
          retake: { enabled: true, interval: 100, retries: 5 },
        },
        hooks: [],
        image: { fullPage: false, omitBackground: false, scale: 'css' },
        strict: false,
      },
    },
  ])('should resolve options correctly', ({ input, expected }) => {
    const result = resolveScreenshotOptions(
      input as ScreenshotOptions<any, any>,
    );
    expect(result).toEqual(expected);
  });
});

describe('resolveScreenshotFilename', () => {
  const mockContext = {
    id: 'story-123',
    name: 'example',
    file: 'test.stories.tsx',
  };

  test('should substitute placeholders in string filename', () => {
    const output = { dir: '/test', file: '[id]/[name].png' };
    const result = resolveScreenshotFilename(output, mockContext);
    expect(result).toBe('story-123/example.png');
  });

  test('should handle multiple same placeholders', () => {
    const output = { dir: '/test', file: '[name]-[name].png' };
    const result = resolveScreenshotFilename(output, mockContext);
    expect(result).toBe('example-example.png');
  });

  test('should throw on a placeholder the context does not have, listing the supported ones', () => {
    const output = { dir: '/test', file: '[title]/[name].png' };
    expect(() => resolveScreenshotFilename(output, mockContext)).toThrow(
      new Error(
        'Unknown placeholder [title] in `output.file` "[title]/[name].png". Supported placeholders: [id], [name], [file]. To write brackets literally, pass a function as `output.file`.',
      ),
    );
  });

  test('should list each unknown placeholder once', () => {
    const output = {
      dir: '/test',
      file: '[title]/[Name]-[title]/[display-name].png',
    };
    expect(() => resolveScreenshotFilename(output, mockContext)).toThrow(
      'Unknown placeholders [title], [Name], [display-name] in `output.file`',
    );
  });

  test.each(['[file]/[name].png', '[id] [name].png', 'a[]b/[name].png'])(
    'should not throw on %j, which has only known placeholders',
    (file) => {
      expect(() =>
        resolveScreenshotFilename({ dir: '/test', file }, mockContext),
      ).not.toThrow();
    },
  );

  test('should not read brackets in different path segments as a placeholder', () => {
    const output = { dir: '/test', file: 'a[x/y]b/[name].png' };
    const result = resolveScreenshotFilename(output, mockContext);
    expect(result).toBe('a[x/y]b/example.png');
  });

  test('should check the template, not a value holding brackets', () => {
    const output = { dir: '/test', file: '[file]/[name].png' };
    const result = resolveScreenshotFilename(output, {
      ...mockContext,
      file: 'app/[slug]/Page.stories.tsx',
    });
    expect(result).toBe('app/[slug]/Page.stories.tsx/example.png');
  });

  test('should not check the result of a function filename', () => {
    const output = { dir: '/test', file: () => '[title]/example.png' };
    const result = resolveScreenshotFilename(output, mockContext);
    expect(result).toBe('[title]/example.png');
  });

  test.each(["It$'s", 'Cost $$', 'Price $&', 'a$`b'])(
    'should insert %j without reading `$` as a replacement pattern',
    (name) => {
      const output = { dir: '/test', file: '[name].png' };
      const result = resolveScreenshotFilename(output, {
        ...mockContext,
        name,
      });
      expect(result).toBe(`${name}.png`);
    },
  );

  test('should substitute a placeholder inside an earlier value, as before', () => {
    const output = { dir: '/test', file: '[file]/[name].png' };
    const result = resolveScreenshotFilename(output, {
      id: 'story-123',
      file: 'src/app/[name]/Page.stories.tsx',
      name: 'Primary',
    });
    expect(result).toBe('src/app/Primary/Page.stories.tsx/Primary.png');
  });

  test('should not substitute a placeholder inside a later value', () => {
    const output = { dir: '/test', file: '[name]/[id].png' };
    const result = resolveScreenshotFilename(output, {
      ...mockContext,
      name: 'Shows [id]',
    });
    expect(result).toBe('Shows [id]/story-123.png');
  });

  test('should call function filename with context', () => {
    const fileFn = vi
      .fn<(context: ScreenshotContext) => string>()
      .mockReturnValue('custom-filename.png');
    const output = { dir: '/test', file: fileFn };
    const result = resolveScreenshotFilename(output, mockContext);

    expect(fileFn).toHaveBeenCalledWith(mockContext);
    expect(result).toBe('custom-filename.png');
  });
});

describe('resolveScreenshotFilepath', () => {
  const context = { id: 'story-123', name: 'Primary', file: 'a.stories.tsx' };

  test('joins the resolved file to dir', () => {
    const output = { dir: '/out', file: '[file]/[name].png' };
    expect(resolveScreenshotFilepath(output, context, path.posix)).toBe(
      '/out/a.stories.tsx/Primary.png',
    );
  });

  test('nests an absolute file under dir', () => {
    const output = { dir: '/out', file: () => '/abs/Primary.png' };
    expect(resolveScreenshotFilepath(output, context, path.posix)).toBe(
      '/out/abs/Primary.png',
    );
  });

  test.each([
    ['a `..` segment in a placeholder value', '[file]/[name].png', '../x'],
    ['a `..` segment in the template', '../[name].png', 'a.stories.tsx'],
    ['a value that climbs above dir', '[file]/[name].png', 'a/../../x'],
    ['a file that resolves to dir itself', '[file]', '.'],
  ])('throws on %s', (_, file, value) => {
    expect(() =>
      resolveScreenshotFilepath(
        { dir: '/out', file },
        { ...context, file: value },
        path.posix,
      ),
    ).toThrow('falls outside `output.dir` "/out"');
  });

  test('names the joined path, the resolved file and the story', () => {
    expect(() =>
      resolveScreenshotFilepath(
        { dir: '/out/shots', file: '[file]/[name].png' },
        { ...context, file: '../a.stories.tsx' },
        path.posix,
      ),
    ).toThrow(
      new Error(
        'Screenshot path "/out/a.stories.tsx/Primary.png" falls outside `output.dir` "/out/shots": `output.file` resolved to "../a.stories.tsx/Primary.png" for story "story-123", which is not a file inside `output.dir`. A `..` segment in the template or in a placeholder value (such as a story title or a test file outside the project root), a Windows drive letter, or an empty file name causes this. Pass a function as `output.file` that returns a relative path inside `output.dir`.',
      ),
    );
  });

  test.each(['..a/[name].png', 'a../[name].png', '[name]..png'])(
    'allows %j, whose dots are not a `..` segment',
    (file) => {
      expect(() =>
        resolveScreenshotFilepath({ dir: '/out', file }, context, path.posix),
      ).not.toThrow();
    },
  );

  test('resolves a relative dir against the working directory', () => {
    const output = { dir: 'shots', file: '[name]/../../x.png' };
    expect(() =>
      resolveScreenshotFilepath(output, context, path.posix),
    ).toThrow('falls outside `output.dir` "shots"');
  });

  test('checks Windows paths with backslashes', () => {
    const output = { dir: 'C:\\out', file: '[file]\\[name].png' };
    expect(resolveScreenshotFilepath(output, context, path.win32)).toBe(
      'C:\\out\\a.stories.tsx\\Primary.png',
    );
    expect(() =>
      resolveScreenshotFilepath(
        output,
        { ...context, file: '..\\x' },
        path.win32,
      ),
    ).toThrow('falls outside `output.dir`');
  });

  test('throws on a Windows path with a drive letter, which cannot be nested', () => {
    const output = { dir: 'C:\\out', file: () => 'D:\\tmp\\Primary.png' };
    expect(() =>
      resolveScreenshotFilepath(output, context, path.win32),
    ).toThrow('falls outside `output.dir` "C:\\\\out"');
  });
});

describe('getScreenshotImageType', () => {
  test.each([
    ['/out/story.png', 'png'],
    ['/out/story.PNG', 'png'],
    ['/out/story.jpg', 'jpeg'],
    ['/out/story.JPG', 'jpeg'],
    ['/out/story.JpEg', 'jpeg'],
    ['/out/story.jfif', 'jpeg'],
    ['/out/story.webp', 'webp'],
    ['/out/story.WebP', 'webp'],
    ['C:\\out\\story.jpg', 'jpeg'],
    ['/out/story.gif', null],
    ['/out/story', null],
    ['/out.jpg/story', null],
    ['C:\\out.jpg\\story', null],
    ['/out/.jpg', 'jpeg'],
  ])('%s -> %s', (filepath, expected) => {
    expect(getScreenshotImageType(filepath)).toBe(expected);
  });
});

describe('isTemporaryScreenshotFilepath', () => {
  test.each([
    ['/out/.storycap-k3j9x0ab.tmp', '/out/A.png', true],
    ['C:\\out\\.storycap-k3j9x0ab.tmp', 'C:\\out\\A.png', true],
    ['.storycap-k3j9x0ab.tmp', 'A.png', true],
    ['/out/.storycap-.tmp', '/out/A.png', false],
    ['/out/.storycap-k3j9x0ab.tmp', '/out/sub/A.png', false],
    ['/out/sub/.storycap-k3j9x0ab.tmp', '/out/A.png', false],
    ['/out/.storycap-x/../../leak.tmp', '/out/A.png', false],
    ['/out/A.png.k3j9x0ab.tmp', '/out/A.png', false],
    ['/out/A.png', '/out/A.png', false],
  ])('%s for %s is %s', (temporary, filepath, expected) => {
    expect(isTemporaryScreenshotFilepath(temporary, filepath)).toBe(expected);
  });

  test('checks only the shape without an output path', () => {
    expect(isTemporaryScreenshotFilepath('/out/.storycap-k3j9x0ab.tmp')).toBe(
      true,
    );
    expect(isTemporaryScreenshotFilepath('/out/A.png')).toBe(false);
  });
});

describe('warnIfUnsupportedImageExtension', () => {
  // The flag is per module copy, so this must stay the only test in this file
  // that calls it.
  test('warns once, for the first path naming no supported format', () => {
    const warn = warnIfUnsupportedImageExtension;
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      warn('/out/a.png');
      warn('/out/b.JPG');
      warn('/out/c.webp');
      expect(consoleWarn).not.toHaveBeenCalled();

      warn('/out/d.gif');
      warn('/out/e');
      expect(consoleWarn).toHaveBeenCalledTimes(1);
      expect(consoleWarn.mock.calls[0]![0]).toContain('"/out/d.gif"');
      expect(consoleWarn.mock.calls[0]![0]).toContain('PNG');
    } finally {
      consoleWarn.mockRestore();
    }
  });
});

describe('retakeScreenshotIfNeeded', () => {
  let takeFn: ReturnType<typeof vi.fn<() => Promise<string>>>;
  let hashFn: ReturnType<typeof vi.fn<(data: string) => Promise<string>>>;

  beforeEach(() => {
    takeFn = vi.fn<() => Promise<string>>();
    hashFn = vi.fn<(data: string) => Promise<string>>();
  });

  test('should return immediately when retake is disabled', async () => {
    const mockData = 'screenshot-data';
    takeFn.mockResolvedValue(mockData);

    const options = {
      retake: { enabled: false, interval: 100, retries: 10 },
      metrics: { enabled: true, retries: 1000 },
    };

    const result = await retakeScreenshotIfNeeded(takeFn, hashFn, options);

    expect(result).toBe(mockData);
    expect(takeFn).toHaveBeenCalledTimes(1);
    expect(hashFn).not.toHaveBeenCalled();
  });

  test('should return on first attempt when hashes match', async () => {
    const mockData = 'screenshot-data';
    takeFn.mockResolvedValue(mockData);
    hashFn.mockResolvedValue('hash123');

    const options = {
      retake: { enabled: true, interval: 100, retries: 10 },
      metrics: { enabled: true, retries: 1000 },
    };

    const result = await retakeScreenshotIfNeeded(takeFn, hashFn, options);

    expect(result).toBe(mockData);
    expect(takeFn).toHaveBeenCalledTimes(2);
    expect(hashFn).toHaveBeenCalledTimes(2);
  });

  test('should retry until stable when hashes differ', async () => {
    const mockData = 'screenshot-data';
    takeFn.mockResolvedValue(mockData);
    hashFn
      .mockResolvedValueOnce('hash1')
      .mockResolvedValueOnce('hash2')
      .mockResolvedValueOnce('hash2');

    const options = {
      retake: { enabled: true, interval: 10, retries: 10 },
      metrics: { enabled: true, retries: 1000 },
    };

    const result = await retakeScreenshotIfNeeded(takeFn, hashFn, options);

    expect(result).toBe(mockData);
    expect(takeFn).toHaveBeenCalledTimes(3);
    expect(hashFn).toHaveBeenCalledTimes(3);
  });

  test('should throw RetakeExceededError when retries exhausted', async () => {
    const mockData = 'screenshot-data';
    takeFn.mockResolvedValue(mockData);

    // Each call should return a different hash to simulate unstable screenshots
    let callCount = 0;
    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    hashFn.mockImplementation(() => Promise.resolve(`hash${++callCount}`));

    const options = {
      retake: { enabled: true, interval: 10, retries: 2 },
      metrics: { enabled: true, retries: 1000 },
    };

    await expect(
      retakeScreenshotIfNeeded(takeFn, hashFn, options),
    ).rejects.toThrow(RetakeExceededError);

    expect(takeFn).toHaveBeenCalledTimes(2);
  });

  test('should take no further capture once the signal aborts', async () => {
    const controller = new AbortController();
    const reason = new Error('aborted');
    takeFn.mockImplementation(async () => {
      controller.abort(reason);
      return 'screenshot-data';
    });
    hashFn.mockResolvedValue('hash123');

    const options = {
      retake: { enabled: true, interval: 10, retries: 10 },
      metrics: { enabled: true, retries: 1000 },
    };

    await expect(
      retakeScreenshotIfNeeded(takeFn, hashFn, options, controller.signal),
    ).rejects.toBe(reason);

    expect(takeFn).toHaveBeenCalledTimes(1);
  });
});

describe('createScreenshotFunction', () => {
  type MockPage = { id: string };
  type MockTestContext = { testId: string };
  type MockScreenshotContext = ScreenshotContext & { testId: string };
  type Adapter = ScreenshotAdapter<
    MockPage,
    MockTestContext,
    MockScreenshotContext
  >;
  type Hook = ScreenshotHook<MockPage, MockScreenshotContext>;
  type SetupHook = NonNullable<Hook['setup']>;

  let mockAdapter: Adapter;

  beforeEach(() => {
    mockAdapter = {
      createContext: vi.fn<Adapter['createContext']>().mockReturnValue({
        id: 'test-id',
        name: 'test-name',
        testId: 'context-test',
      }),
      getParameters: vi.fn<Adapter['getParameters']>().mockResolvedValue({}),
      resolveFilepath: vi
        .fn<Adapter['resolveFilepath']>()
        .mockResolvedValue('/test/screenshot.png'),
      createHash: vi
        .fn<Adapter['createHash']>()
        .mockResolvedValue('stable-hash'),
      waitForStable: vi
        .fn<Adapter['waitForStable']>()
        .mockResolvedValue(undefined),
      getDefaultStabilityTimeout: vi
        .fn<Adapter['getDefaultStabilityTimeout']>()
        .mockReturnValue({ timeout: 12_000, basis: 'the test default' }),
      takeScreenshot: vi
        .fn<Adapter['takeScreenshot']>()
        .mockResolvedValue('screenshot-data'),
      createAnimationsHook: vi
        .fn<Adapter['createAnimationsHook']>()
        .mockReturnValue({ setup: vi.fn<SetupHook>() }),
      createRemovalHook: vi
        .fn<Adapter['createRemovalHook']>()
        .mockReturnValue({ setup: vi.fn<SetupHook>() }),
      createMaskingHook: vi
        .fn<Adapter['createMaskingHook']>()
        .mockReturnValue({ setup: vi.fn<SetupHook>() }),
    };
  });

  test('should run cleanupCapture when prepareCapture rejects', async () => {
    const cleanupCapture = vi
      .fn<NonNullable<Adapter['cleanupCapture']>>()
      .mockResolvedValue(undefined);
    mockAdapter.prepareCapture = vi
      .fn<NonNullable<Adapter['prepareCapture']>>()
      .mockRejectedValue(new Error('prepare failed'));
    mockAdapter.cleanupCapture = cleanupCapture;

    const screenshotFn = createScreenshotFunction(mockAdapter);

    await expect(
      screenshotFn({ id: 'page-1' }, { testId: 'test-1' }),
    ).rejects.toThrow('prepare failed');

    expect(cleanupCapture).toHaveBeenCalledTimes(1);
    expect(mockAdapter.waitForStable).not.toHaveBeenCalled();
    expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
  });

  test.each([
    {
      flakiness: { retake: { retries: 0 } },
      message:
        'Invalid `flakiness.retake.retries` option in story "test-name" (test-id): expected 2 or more, got 0. Retake compares two consecutive captures, so it needs at least 2. To capture once without comparing, set the `flakiness.retake.enabled` option to `false`.',
    },
    {
      flakiness: { retake: { retries: 1 } },
      message:
        'Invalid `flakiness.retake.retries` option in story "test-name" (test-id): expected 2 or more, got 1.',
    },
    {
      flakiness: { retake: { retries: Number.NaN } },
      message:
        'Invalid `flakiness.retake.retries` option in story "test-name" (test-id): expected 2 or more, got NaN.',
    },
    {
      flakiness: { network: { timeout: Number.NaN } },
      message:
        'Invalid `flakiness.network.timeout` option in story "test-name" (test-id): expected a number of milliseconds, 0 or more, got NaN.',
    },
  ])(
    'should reject $flakiness before any capture step runs',
    async ({ flakiness, message }) => {
      const prepareCapture = vi
        .fn<NonNullable<Adapter['prepareCapture']>>()
        .mockResolvedValue(undefined);
      mockAdapter.prepareCapture = prepareCapture;

      const screenshotFn = createScreenshotFunction(mockAdapter);

      const result = screenshotFn(
        { id: 'page-1' },
        { testId: 'test-1' },
        { flakiness },
      );
      await expect(result).rejects.toThrow(RangeError);
      await expect(result).rejects.toThrow(message);

      expect(prepareCapture).not.toHaveBeenCalled();
      expect(mockAdapter.waitForStable).not.toHaveBeenCalled();
      expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
    },
  );

  test('should not reject a small retake count for a skipped story', async () => {
    mockAdapter.getParameters = vi
      .fn<NonNullable<Adapter['getParameters']>>()
      .mockResolvedValue({ skip: true });

    const screenshotFn = createScreenshotFunction(mockAdapter);

    await screenshotFn(
      { id: 'page-1' },
      { testId: 'test-1' },
      { flakiness: { retake: { retries: 1 } } },
    );

    expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
  });

  // The mock waitForStable never reads metrics, like the adapters outside
  // Chromium, so a small metrics count must not stop the capture.
  test.each([
    { retake: { retries: 2 }, metrics: { retries: 10 } },
    { retake: { retries: 1.5 } },
    { retake: { enabled: false, retries: 0 } },
    { metrics: { retries: 5 } },
    { metrics: { enabled: false, retries: 0 } },
    { network: { enabled: false, timeout: Number.NaN } },
  ])('should accept flakiness options %o', async (flakiness) => {
    const screenshotFn = createScreenshotFunction(mockAdapter);

    await screenshotFn({ id: 'page-1' }, { testId: 'test-1' }, { flakiness });

    expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
  });

  describe('when the story sets parameters.screenshot.flakiness', () => {
    const run = async (
      flakiness: ScreenshotFlakinessParameters | null,
      options: ScreenshotOptions<MockPage, MockScreenshotContext>['flakiness'],
    ) => {
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({ flakiness });
      const screenshotFn = createScreenshotFunction(mockAdapter);
      await screenshotFn(
        { id: 'page-1' },
        { testId: 'test-1' },
        options == null ? {} : { flakiness: options },
      );
    };

    test('should merge metrics over the option key by key', async () => {
      await run({ metrics: { enabled: false } }, { metrics: { retries: 50 } });

      expect(mockAdapter.waitForStable).toHaveBeenCalledWith(
        { id: 'page-1' },
        expect.anything(),
        {
          metrics: { enabled: false, retries: 50 },
          network: {
            enabled: true,
            quietPeriod: 500,
            timeout: 10_000,
            minimumWait: true,
          },
          signal: expect.any(AbortSignal),
        },
      );
    });

    test('should merge retake over the option key by key', async () => {
      const hashes = ['a', 'b', 'b'];
      mockAdapter.createHash = vi
        .fn<Adapter['createHash']>()
        .mockImplementation(async () => hashes.shift() ?? 'b');

      // Two captures that differ use up the story's 2 retries, so it fails
      // before the third capture that the option's 5 would have allowed.
      await expect(
        run(
          { retake: { retries: 2 } },
          { retake: { retries: 5, interval: 0 } },
        ),
      ).rejects.toThrow(RetakeExceededError);
      expect(mockAdapter.takeScreenshot).toHaveBeenCalledTimes(2);
    });

    test('should keep the option for keys set to null', async () => {
      await run(
        { metrics: { enabled: null, retries: null }, retake: null },
        { metrics: { enabled: false, retries: 50 } },
      );

      expect(mockAdapter.waitForStable).toHaveBeenCalledWith(
        { id: 'page-1' },
        expect.anything(),
        {
          metrics: { enabled: false, retries: 50 },
          network: {
            enabled: true,
            quietPeriod: 500,
            timeout: 10_000,
            minimumWait: true,
          },
          signal: expect.any(AbortSignal),
        },
      );
    });

    test('should merge network over the option key by key', async () => {
      await run(
        { network: { timeout: 2000, quietPeriod: null } },
        { network: { quietPeriod: 100, minimumWait: false } },
      );

      expect(mockAdapter.waitForStable).toHaveBeenCalledWith(
        { id: 'page-1' },
        expect.anything(),
        {
          metrics: { enabled: true, retries: 1000 },
          network: {
            enabled: true,
            quietPeriod: 100,
            timeout: 2000,
            minimumWait: false,
          },
          signal: expect.any(AbortSignal),
        },
      );
    });

    test('should reject a merged network timeout the option makes invalid', async () => {
      await expect(
        run(
          { network: { enabled: true } },
          { network: { enabled: false, timeout: Number.NaN } },
        ),
      ).rejects.toThrow(
        'Invalid `flakiness.network.timeout` option in story "test-name" (test-id): expected a number of milliseconds, 0 or more, got NaN.',
      );
      expect(mockAdapter.waitForStable).not.toHaveBeenCalled();
    });

    test('should wait for loading images and fonts once, before preCapture', async () => {
      const preCapture = vi.fn<NonNullable<Hook['preCapture']>>();
      const waitForLoadingResources = vi
        .fn<NonNullable<Adapter['waitForLoadingResources']>>()
        .mockResolvedValue([]);
      mockAdapter.waitForLoadingResources = waitForLoadingResources;
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({});

      await createScreenshotFunction(mockAdapter)(
        { id: 'page-1' },
        { testId: 'test-1' },
        { flakiness: { network: { timeout: 2000 } }, hooks: [{ preCapture }] },
      );

      expect(waitForLoadingResources).toHaveBeenCalledTimes(1);
      const [wait] = waitForLoadingResources.mock.invocationCallOrder;
      const [pre] = preCapture.mock.invocationCallOrder;
      const [take] = vi.mocked(mockAdapter.takeScreenshot).mock
        .invocationCallOrder;
      expect(wait).toBeLessThan(pre ?? 0);
      expect(wait).toBeLessThan(take ?? 0);
      const timeout = waitForLoadingResources.mock.calls[0]?.[1].timeout;
      expect(timeout).toBeGreaterThan(0);
      expect(timeout).toBeLessThanOrEqual(2000);
    });

    test('should only list, not wait for, loading images and fonts when the story turns network off', async () => {
      const waitForLoadingResources = vi
        .fn<NonNullable<Adapter['waitForLoadingResources']>>()
        .mockResolvedValue([]);
      mockAdapter.waitForLoadingResources = waitForLoadingResources;

      await run({ network: { enabled: false } }, undefined);

      expect(waitForLoadingResources).toHaveBeenCalledTimes(1);
      expect(waitForLoadingResources).toHaveBeenCalledWith(
        { id: 'page-1' },
        expect.objectContaining({ timeout: 0 }),
      );
      expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
    });

    test('should warn when images or fonts are still loading at the timeout', async () => {
      const warn = vi.fn<NonNullable<Adapter['warn']>>();
      mockAdapter.warn = warn;
      mockAdapter.waitForLoadingResources = vi
        .fn<NonNullable<Adapter['waitForLoadingResources']>>()
        .mockResolvedValue(['http://127.0.0.1/a.png', 'font "Late"']);

      await run(null, { network: { timeout: 2000 } });

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        'The capture of story "test-name" (test-id) was taken with 2 images or fonts still loading after `flakiness.network.timeout` (2000 ms): http://127.0.0.1/a.png, font "Late", so the image may show them missing or text in a fallback font. Serve a response for each URL, fix it, or mock it in the story. If this is intended, set `screenshot.checks.unloadedResource` to `false` in the story\'s parameters.',
      );
      expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
    });

    test('should share the timeout with waitForStable, so a resource that never loads holds the story once', async () => {
      mockAdapter.waitForStable = vi
        .fn<Adapter['waitForStable']>()
        .mockImplementation(
          () => new Promise((resolve) => setTimeout(resolve, 30)),
        );
      const waitForLoadingResources = vi
        .fn<NonNullable<Adapter['waitForLoadingResources']>>()
        .mockResolvedValue([]);
      mockAdapter.waitForLoadingResources = waitForLoadingResources;

      await run(null, { network: { timeout: 10 } });

      expect(waitForLoadingResources.mock.calls[0]?.[1].timeout).toBe(0);
    });

    test('should not count delay against the timeout', async () => {
      const waitForLoadingResources = vi
        .fn<NonNullable<Adapter['waitForLoadingResources']>>()
        .mockResolvedValue([]);
      mockAdapter.waitForLoadingResources = waitForLoadingResources;
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({ delay: 200 });

      await createScreenshotFunction(mockAdapter)(
        { id: 'page-1' },
        { testId: 'test-1' },
        { flakiness: { network: { timeout: 1000 } } },
      );

      expect(
        waitForLoadingResources.mock.calls[0]?.[1].timeout,
      ).toBeGreaterThan(900);
    });

    describe('time limit on the wait for the page to settle', () => {
      const neverSettles = () => {
        mockAdapter.waitForStable = vi
          .fn<Adapter['waitForStable']>()
          .mockReturnValue(new Promise<void>(() => {}));
      };

      test('should fail with the default limit, naming the story and the options', async () => {
        neverSettles();
        mockAdapter.getDefaultStabilityTimeout = vi
          .fn<Adapter['getDefaultStabilityTimeout']>()
          .mockReturnValue({ timeout: 20, basis: '80% of a test runner' });
        const teardown = vi.fn<NonNullable<Hook['teardown']>>();

        const result = createScreenshotFunction(mockAdapter)(
          { id: 'page-1' },
          { testId: 'test-1' },
          { hooks: [{ teardown }] },
        );

        await expect(result).rejects.toThrow(StabilityTimeoutError);
        await expect(result).rejects.toThrow(
          'The page of story "test-name" (test-id) did not settle within 20 ms, the time limit set by the default of the `flakiness.timeout` option (80% of a test runner). If the story takes a while to settle, set the `flakiness.timeout` option, or the `screenshot.flakiness.timeout` parameter for this story, to a larger value below the test runner\'s timeout; if it never settles, as with an endless animation or timer, set the `flakiness.metrics.enabled` option to `false` to rely on retake alone; if a request never finishes, set the `flakiness.network.timeout` option, now 10000 ms, below the time limit to capture with a warning instead.',
        );
        // The wait sees the abort, so its loops stop.
        const waitSignal = vi.mocked(mockAdapter.waitForStable).mock
          .calls[0]?.[2].signal;
        expect(waitSignal?.reason).toBeInstanceOf(StabilityTimeoutError);
        expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
        expect(teardown).toHaveBeenCalledTimes(1);
      });

      test('should use the option over the default', async () => {
        neverSettles();

        const result = run(null, { timeout: 20 });

        await expect(result).rejects.toThrow(
          "did not settle within 20 ms, the time limit set by the `flakiness.timeout` option. If the story takes a while to settle, raise it, keeping it below the test runner's timeout; if it never settles,",
        );
        expect(mockAdapter.getDefaultStabilityTimeout).not.toHaveBeenCalled();
      });

      test('should name the parameters the story sets, and leave out what it turns off', async () => {
        neverSettles();

        const result = run(
          {
            timeout: 20,
            metrics: { enabled: false },
            network: { timeout: 50 },
          },
          { timeout: 5000 },
        );

        await expect(result).rejects.toThrow(
          'The page of story "test-name" (test-id) did not settle within 20 ms, the time limit set by the `screenshot.flakiness.timeout` parameter. If the story takes a while to settle, raise it, keeping it below the test runner\'s timeout; if a request never finishes, set the `screenshot.flakiness.network.timeout` parameter, now 50 ms, below the time limit to capture with a warning instead.',
        );
      });

      test('should not point at the network timeout when it already ends below the limit', async () => {
        neverSettles();

        const result = run(null, {
          timeout: 20,
          network: { timeout: 10 },
        });

        await expect(result).rejects.toThrow(
          'to `false` to rely on retake alone.',
        );
      });

      test('should list the images and fonts still loading when the limit passed', async () => {
        neverSettles();
        const waitForLoadingResources = vi
          .fn<NonNullable<Adapter['waitForLoadingResources']>>()
          .mockResolvedValue(['font "Hang"']);
        mockAdapter.waitForLoadingResources = waitForLoadingResources;

        const result = run(null, { timeout: 20 });

        await expect(result).rejects.toThrow(
          'the time limit set by the `flakiness.timeout` option. Still loading when the limit passed: font "Hang". If the story',
        );
        await expect(result).rejects.toThrow(
          'with a warning instead; if an image or font listed above never loads, fix its URL in the story or serve a response for it.',
        );
        expect(waitForLoadingResources).toHaveBeenCalledWith(
          { id: 'page-1' },
          expect.objectContaining({ timeout: 0 }),
        );
      });

      test('should capture a story that settles within the limit', async () => {
        mockAdapter.waitForStable = vi
          .fn<Adapter['waitForStable']>()
          .mockImplementation(
            () => new Promise((resolve) => setTimeout(resolve, 10)),
          );

        await run(null, { timeout: 1000 });

        expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
      });

      test('should bound the wait for loading images and fonts too, failing when it ends there', async () => {
        const waitForLoadingResources = vi
          .fn<NonNullable<Adapter['waitForLoadingResources']>>()
          .mockResolvedValue(['http://127.0.0.1/a.png']);
        mockAdapter.waitForLoadingResources = waitForLoadingResources;

        const result = run(null, {
          timeout: 500,
          network: { timeout: 10_000 },
        });

        await expect(result).rejects.toThrow(StabilityTimeoutError);
        await expect(result).rejects.toThrow(
          'did not settle within 500 ms, the time limit set by the `flakiness.timeout` option. Still loading when the limit passed: http://127.0.0.1/a.png. If the story',
        );
        const timeout = waitForLoadingResources.mock.calls[0]?.[1].timeout;
        expect(timeout).toBeGreaterThan(0);
        expect(timeout).toBeLessThanOrEqual(500);
        expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
      });

      test('should fail when the check for loading images and fonts stops answering', async () => {
        mockAdapter.waitForLoadingResources = vi
          .fn<NonNullable<Adapter['waitForLoadingResources']>>()
          .mockReturnValue(new Promise<string[]>(() => {}));

        await expect(run(null, { timeout: 20 })).rejects.toThrow(
          StabilityTimeoutError,
        );
        expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
      });

      test('should capture when only one slow check overran the limit and nothing is loading', async () => {
        mockAdapter.waitForLoadingResources = vi
          .fn<NonNullable<Adapter['waitForLoadingResources']>>()
          .mockReturnValueOnce(
            new Promise((resolve) => setTimeout(() => resolve([]), 500)),
          )
          .mockResolvedValue([]);

        await run(null, { timeout: 20 });

        expect(mockAdapter.waitForLoadingResources).toHaveBeenCalledTimes(2);
        expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
      });

      test.each([0, Number.NaN, '1000'])(
        'should reject a %o option before waiting',
        async (timeout) => {
          await expect(
            run(null, { timeout: timeout as number }),
          ).rejects.toThrow(
            `Invalid \`flakiness.timeout\` option in story "test-name" (test-id): expected a number of milliseconds, more than 0, got ${typeof timeout === 'string' ? `"${timeout}"` : timeout}.`,
          );
          expect(mockAdapter.waitForStable).not.toHaveBeenCalled();
        },
      );
    });

    test('should capture once when the story turns retake off', async () => {
      mockAdapter.createHash = vi
        .fn<Adapter['createHash']>()
        .mockImplementation(async () => String(Math.random()));

      await run({ retake: { enabled: false } }, undefined);

      expect(mockAdapter.takeScreenshot).toHaveBeenCalledTimes(1);
    });

    test.each([
      {
        flakiness: { retake: { retries: 1 } },
        options: undefined,
        message:
          'Invalid `screenshot.flakiness.retake.retries` parameter in story "test-name" (test-id): expected 2 or more, got 1. Retake compares two consecutive captures, so it needs at least 2. To capture once without comparing, set the `flakiness.retake.enabled` option to `false`.',
      },
      // The option's count is checked as merged with the story's value too.
      // The error points at the option for the count and at the story for
      // `enabled`, since the story's value is the one in effect.
      {
        flakiness: { retake: { enabled: true } },
        options: { retake: { enabled: false, retries: 0 } },
        message:
          'Invalid `flakiness.retake.retries` option in story "test-name" (test-id): expected 2 or more, got 0. Retake compares two consecutive captures, so it needs at least 2. To capture once without comparing, set the `screenshot.flakiness.retake.enabled` parameter to `false`.',
      },
    ])(
      'should reject the merged retake count $flakiness over $options',
      async ({ flakiness, options, message }) => {
        await expect(run(flakiness, options)).rejects.toThrow(message);
        expect(mockAdapter.waitForStable).not.toHaveBeenCalled();
        expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
      },
    );

    test.each([
      {
        flakiness: { metrics: { retries: 5 } },
        options: undefined,
        message:
          'Invalid `screenshot.flakiness.metrics.retries` parameter in story "test-name" (test-id): expected 10 or more, got 5. Metrics monitoring needs 10 readings to confirm that even a static page is stable. To skip metrics monitoring, set the `flakiness.metrics.enabled` option to `false`.',
      },
      {
        flakiness: { metrics: { enabled: true } },
        options: { metrics: { retries: 5 } },
        message:
          'Invalid `flakiness.metrics.retries` option in story "test-name" (test-id): expected 10 or more, got 5. Metrics monitoring needs 10 readings to confirm that even a static page is stable. To skip metrics monitoring, set the `screenshot.flakiness.metrics.enabled` parameter to `false`.',
      },
    ])(
      'should name the story when the adapter rejects metrics count $flakiness over $options',
      async ({ flakiness, options, message }) => {
        mockAdapter.waitForStable = vi
          .fn<Adapter['waitForStable']>()
          .mockImplementation(async (_page, _context, { metrics }) => {
            if (metrics.retries < 10) {
              throw new RangeError('too few readings');
            }
          });

        const result = run(flakiness, options);
        await expect(result).rejects.toThrow(RangeError);
        await expect(result).rejects.toThrow(message);
        expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
      },
    );

    test.each([
      { metrics: { retries: 50 } },
      // Metrics are not read while they are off, so a small count is not
      // what the RangeError is about.
      { metrics: { enabled: false, retries: 5 } },
    ])(
      'should pass on a RangeError that is not about the metrics count with %o',
      async (flakiness) => {
        const error = new RangeError('Invalid array length');
        mockAdapter.waitForStable = vi
          .fn<Adapter['waitForStable']>()
          .mockRejectedValue(error);

        await expect(run(flakiness, undefined)).rejects.toBe(error);
      },
    );

    test.each([
      {
        flakiness: { metrics: { retries: 20 } },
        options: undefined,
        message:
          'Page metrics of story "test-name" (test-id) did not settle in 20 readings, the count set by the `screenshot.flakiness.metrics.retries` parameter. If the story takes a while to settle, raise it; if it never settles, as with an endless animation or timer, set the `flakiness.metrics.enabled` option to `false` to rely on retake alone.',
      },
      {
        flakiness: null,
        options: undefined,
        message:
          'Page metrics of story "test-name" (test-id) did not settle in 1000 readings, the count set by the `flakiness.metrics.retries` option. If the story takes a while to settle, raise it; if it never settles, as with an endless animation or timer, set the `flakiness.metrics.enabled` option to `false` to rely on retake alone.',
      },
      {
        flakiness: { metrics: { enabled: true } },
        options: { metrics: { enabled: false, retries: 30 } },
        message:
          'did not settle in 30 readings, the count set by the `flakiness.metrics.retries` option. If the story takes a while to settle, raise it; if it never settles, as with an endless animation or timer, set the `screenshot.flakiness.metrics.enabled` parameter to `false` to rely on retake alone.',
      },
    ])(
      'should name the story and the count when metrics never settle with $flakiness',
      async ({ flakiness, options, message }) => {
        mockAdapter.waitForStable = vi
          .fn<Adapter['waitForStable']>()
          .mockRejectedValue(new MetricsTimeoutError('timed out'));

        const result = run(flakiness, options);
        await expect(result).rejects.toThrow(MetricsTimeoutError);
        await expect(result).rejects.toThrow(message);
      },
    );

    test.each([
      {
        flakiness: { retake: { retries: 3 } },
        options: { retake: { interval: 0 } },
        message:
          'Could not capture a stable screenshot of story "test-name" (test-id): no two consecutive captures matched in 3 captures, the count set by the `screenshot.flakiness.retake.retries` parameter. If the story takes a while to settle, raise it or the `flakiness.retake.interval` option; if a part of the story keeps changing, hide it with the `screenshot.mask` parameter or wait for it with the `screenshot.delay` parameter.',
      },
      {
        flakiness: null,
        options: { retake: { retries: 2.5, interval: 0 } },
        message:
          'Could not capture a stable screenshot of story "test-name" (test-id): no two consecutive captures matched in 3 captures, the count set by the `flakiness.retake.retries` option. If the story takes a while to settle, raise it or the `flakiness.retake.interval` option;',
      },
      {
        flakiness: { retake: { interval: 0 } },
        options: { retake: { retries: 3 } },
        message:
          'no two consecutive captures matched in 3 captures, the count set by the `flakiness.retake.retries` option. If the story takes a while to settle, raise it or the `screenshot.flakiness.retake.interval` parameter;',
      },
    ])(
      'should name the story and the count when retake never matches with $flakiness over $options',
      async ({ flakiness, options, message }) => {
        mockAdapter.createHash = vi
          .fn<Adapter['createHash']>()
          .mockImplementation(async () => String(Math.random()));

        const result = run(flakiness, options);
        await expect(result).rejects.toThrow(RetakeExceededError);
        await expect(result).rejects.toThrow(message);
        expect(mockAdapter.takeScreenshot).toHaveBeenCalledTimes(3);
      },
    );

    test('should accept a small option count that the story turns off', async () => {
      await run({ retake: { enabled: false } }, { retake: { retries: 1 } });

      expect(mockAdapter.takeScreenshot).toHaveBeenCalledTimes(1);
    });

    test('should reject a value of the wrong type before any capture step', async () => {
      await expect(
        run({ retake: { retries: '3' } } as never, undefined),
      ).rejects.toThrow(
        'Invalid `screenshot.flakiness.retake.retries` parameter in story "test-name" (test-id): expected a number, got "3".',
      );
      expect(mockAdapter.waitForStable).not.toHaveBeenCalled();
    });
  });

  test('should skip screenshot when parameters.skip is true', async () => {
    mockAdapter.getParameters = vi
      .fn<NonNullable<Adapter['getParameters']>>()
      .mockResolvedValue({ skip: true });

    const screenshotFn = createScreenshotFunction(mockAdapter);
    const mockPage = { id: 'page-1' };
    const mockContext = { testId: 'test-1' };

    await screenshotFn(mockPage, mockContext);

    expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
    expect(mockAdapter.resolveFilepath).not.toHaveBeenCalled();
  });

  describe('when the story failed before the capture', () => {
    beforeEach(() => {
      mockAdapter.hasFailed = vi
        .fn<NonNullable<Adapter['hasFailed']>>()
        .mockReturnValue(true);
    });

    test('should not capture it or touch the page', async () => {
      const prepareCapture = vi
        .fn<NonNullable<Adapter['prepareCapture']>>()
        .mockResolvedValue(undefined);
      const cleanupCapture = vi
        .fn<NonNullable<Adapter['cleanupCapture']>>()
        .mockResolvedValue(undefined);
      mockAdapter.prepareCapture = prepareCapture;
      mockAdapter.cleanupCapture = cleanupCapture;
      const setup = vi.fn<SetupHook>();

      const screenshotFn = createScreenshotFunction(mockAdapter);
      const mockContext = { testId: 'test-1' };

      await screenshotFn({ id: 'page-1' }, mockContext, {
        hooks: [{ setup }],
      });

      expect(mockAdapter.hasFailed).toHaveBeenCalledWith(mockContext);
      expect(prepareCapture).not.toHaveBeenCalled();
      expect(setup).not.toHaveBeenCalled();
      expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
      expect(cleanupCapture).not.toHaveBeenCalled();
    });

    test('should capture it with captureFailed', async () => {
      const screenshotFn = createScreenshotFunction(mockAdapter);

      await screenshotFn(
        { id: 'page-1' },
        { testId: 'test-1' },
        { captureFailed: true },
      );

      expect(mockAdapter.takeScreenshot).toHaveBeenCalledWith(
        { id: 'page-1' },
        '/test/screenshot.png',
        expect.objectContaining({ type: 'png' }),
      );
    });
  });

  test('should capture a story that has not failed', async () => {
    mockAdapter.hasFailed = vi
      .fn<NonNullable<Adapter['hasFailed']>>()
      .mockReturnValue(false);

    const screenshotFn = createScreenshotFunction(mockAdapter);

    await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

    expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
  });

  test('should execute complete screenshot workflow', async () => {
    const screenshotFn = createScreenshotFunction(mockAdapter);
    const mockPage = { id: 'page-1' };
    const mockContext = { testId: 'test-1' };

    await screenshotFn(mockPage, mockContext);

    expect(mockAdapter.createContext).toHaveBeenCalledWith(mockContext);
    expect(mockAdapter.getParameters).toHaveBeenCalledWith(
      mockPage,
      mockContext,
    );
    expect(mockAdapter.waitForStable).toHaveBeenCalled();
    expect(mockAdapter.resolveFilepath).toHaveBeenCalled();
    expect(mockAdapter.takeScreenshot).toHaveBeenCalledWith(
      mockPage,
      '/test/screenshot.png',
      expect.objectContaining({ type: 'png' }),
    );
  });

  describe('when the adapter removes screenshots', () => {
    let calls: string[];
    let removeScreenshot: ReturnType<
      typeof vi.fn<NonNullable<Adapter['removeScreenshot']>>
    >;

    beforeEach(() => {
      calls = [];
      removeScreenshot = vi
        .fn<NonNullable<Adapter['removeScreenshot']>>()
        .mockImplementation(async (_page, filepath) => {
          calls.push(`remove ${filepath}`);
        });
      mockAdapter.removeScreenshot = removeScreenshot;
      mockAdapter.prepareCapture = vi
        .fn<NonNullable<Adapter['prepareCapture']>>()
        .mockImplementation(async () => {
          calls.push('prepare');
        });
      mockAdapter.takeScreenshot = vi
        .fn<Adapter['takeScreenshot']>()
        .mockImplementation(async (_page, filepath) => {
          calls.push(`take ${filepath}`);
          return 'screenshot-data';
        });
    });

    test('should remove the image at the output path before the capture starts', async () => {
      await createScreenshotFunction(mockAdapter)(
        { id: 'page-1' },
        { testId: 'test-1' },
      );

      expect(calls).toEqual([
        'remove /test/screenshot.png',
        'prepare',
        'take /test/screenshot.png',
        'take /test/screenshot.png',
      ]);
    });

    test('should leave no image when the page does not settle within the time limit', async () => {
      mockAdapter.waitForStable = vi
        .fn<Adapter['waitForStable']>()
        .mockReturnValue(new Promise<void>(() => {}));

      await expect(
        createScreenshotFunction(mockAdapter)(
          { id: 'page-1' },
          { testId: 'test-1' },
          { flakiness: { timeout: 20 } },
        ),
      ).rejects.toThrow(StabilityTimeoutError);

      expect(calls).toEqual(['remove /test/screenshot.png', 'prepare']);
    });

    test('should remove the image the takes wrote to the output path when the retakes never match', async () => {
      let hash = 0;
      mockAdapter.createHash = vi
        .fn<Adapter['createHash']>()
        .mockImplementation(async () => `hash-${(hash += 1)}`);
      const postCapture = vi.fn<NonNullable<Hook['postCapture']>>();

      await expect(
        createScreenshotFunction(mockAdapter)(
          { id: 'page-1' },
          { testId: 'test-1' },
          {
            flakiness: { retake: { retries: 2, interval: 0 } },
            hooks: [{ postCapture }],
          },
        ),
      ).rejects.toThrow(RetakeExceededError);

      expect(calls).toEqual([
        'remove /test/screenshot.png',
        'prepare',
        'take /test/screenshot.png',
        'take /test/screenshot.png',
        'remove /test/screenshot.png',
      ]);
      expect(postCapture).not.toHaveBeenCalled();
    });

    test('should remove the image at the output path when the parameters are rejected', async () => {
      mockAdapter.getParameters = vi
        .fn<Adapter['getParameters']>()
        .mockResolvedValue({ mask: '[[[' });
      mockAdapter.isValidSelector = vi
        .fn<NonNullable<Adapter['isValidSelector']>>()
        .mockReturnValue(false);

      await expect(
        createScreenshotFunction(mockAdapter)(
          { id: 'page-1' },
          { testId: 'test-1' },
        ),
      ).rejects.toThrow(
        'Invalid `screenshot.mask` parameter in story "test-name" (test-id)',
      );

      expect(calls).toEqual(['remove /test/screenshot.png']);
    });

    test('should keep the parameter error when the output path cannot be resolved', async () => {
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      mockAdapter.getParameters = vi
        .fn<Adapter['getParameters']>()
        .mockResolvedValue({ skip: 'false' as unknown as boolean });
      mockAdapter.resolveFilepath = vi
        .fn<Adapter['resolveFilepath']>()
        .mockRejectedValue(new Error('outside output.dir'));

      try {
        await expect(
          createScreenshotFunction(mockAdapter)(
            { id: 'page-1' },
            { testId: 'test-1' },
          ),
        ).rejects.toThrow('Invalid `screenshot.skip` parameter');
        expect(removeScreenshot).not.toHaveBeenCalled();
        expect(consoleError).toHaveBeenCalledTimes(1);
        expect(consoleError.mock.calls[0]![0]).toBe(
          'Failed to remove the screenshot of story "test-name" (test-id) after its parameters were rejected:',
        );
      } finally {
        consoleError.mockRestore();
      }
    });

    test('should keep the image of a skipped story', async () => {
      mockAdapter.getParameters = vi
        .fn<Adapter['getParameters']>()
        .mockResolvedValue({ skip: true });
      await createScreenshotFunction(mockAdapter)(
        { id: 'page-1' },
        { testId: 'test-1' },
      );

      expect(removeScreenshot).not.toHaveBeenCalled();
      expect(mockAdapter.resolveFilepath).not.toHaveBeenCalled();
    });

    test('should remove the image of a story not captured because it failed', async () => {
      mockAdapter.hasFailed = vi
        .fn<NonNullable<Adapter['hasFailed']>>()
        .mockReturnValue(true);
      await createScreenshotFunction(mockAdapter)(
        { id: 'page-1' },
        { testId: 'test-1' },
      );

      expect(calls).toEqual(['remove /test/screenshot.png']);
    });

    test('should remove the image of a failed story whose parameters cannot be read, keeping its error', async () => {
      mockAdapter.hasFailed = vi
        .fn<NonNullable<Adapter['hasFailed']>>()
        .mockReturnValue(true);
      mockAdapter.getParameters = vi
        .fn<Adapter['getParameters']>()
        .mockRejectedValue(new Error('page closed'));

      await createScreenshotFunction(mockAdapter)(
        { id: 'page-1' },
        { testId: 'test-1' },
      );

      expect(calls).toEqual(['remove /test/screenshot.png']);
    });

    test('should log rather than throw when the image of a failed story cannot be removed', async () => {
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      mockAdapter.hasFailed = vi
        .fn<NonNullable<Adapter['hasFailed']>>()
        .mockReturnValue(true);
      removeScreenshot.mockRejectedValue(new Error('EISDIR'));

      try {
        await createScreenshotFunction(mockAdapter)(
          { id: 'page-1' },
          { testId: 'test-1' },
        );
        expect(consoleError).toHaveBeenCalledTimes(1);
        expect(consoleError.mock.calls[0]![0]).toBe(
          'Failed to remove the screenshot of story "test-name" (test-id) after its test failed:',
        );
      } finally {
        consoleError.mockRestore();
      }
    });

    test('should keep the image of a skipped story that failed', async () => {
      mockAdapter.hasFailed = vi
        .fn<NonNullable<Adapter['hasFailed']>>()
        .mockReturnValue(true);
      mockAdapter.getParameters = vi
        .fn<Adapter['getParameters']>()
        .mockResolvedValue({ skip: true });
      await createScreenshotFunction(mockAdapter)(
        { id: 'page-1' },
        { testId: 'test-1' },
      );

      expect(removeScreenshot).not.toHaveBeenCalled();
      expect(mockAdapter.resolveFilepath).not.toHaveBeenCalled();
    });

    test('should fail the capture when the image at the output path cannot be removed', async () => {
      removeScreenshot.mockRejectedValue(new Error('EACCES'));

      await expect(
        createScreenshotFunction(mockAdapter)(
          { id: 'page-1' },
          { testId: 'test-1' },
        ),
      ).rejects.toThrow('EACCES');

      expect(mockAdapter.prepareCapture).not.toHaveBeenCalled();
      expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
    });
  });

  describe('when the adapter moves screenshots', () => {
    const temporaryPath = expect.stringMatching(
      /^\/test\/\.storycap-[a-z0-9]+\.tmp$/,
    );
    let calls: string[];
    let moveScreenshot: ReturnType<
      typeof vi.fn<NonNullable<Adapter['moveScreenshot']>>
    >;
    let removeScreenshot: ReturnType<
      typeof vi.fn<NonNullable<Adapter['removeScreenshot']>>
    >;

    beforeEach(() => {
      calls = [];
      moveScreenshot = vi
        .fn<NonNullable<Adapter['moveScreenshot']>>()
        .mockImplementation(async () => {
          calls.push('move');
        });
      removeScreenshot = vi
        .fn<NonNullable<Adapter['removeScreenshot']>>()
        .mockImplementation(async () => {
          calls.push('remove');
        });
      mockAdapter.moveScreenshot = moveScreenshot;
      mockAdapter.removeScreenshot = removeScreenshot;
    });

    test('should take to a temporary path and move the verified image to the output path', async () => {
      const postCapture = vi
        .fn<NonNullable<Hook['postCapture']>>()
        .mockImplementation(async () => {
          calls.push('postCapture');
        });
      const screenshotFn = createScreenshotFunction(mockAdapter);

      await screenshotFn(
        { id: 'page-1' },
        { testId: 'test-1' },
        { hooks: [{ postCapture }] },
      );

      expect(mockAdapter.takeScreenshot).toHaveBeenCalledTimes(2);
      expect(mockAdapter.takeScreenshot).toHaveBeenNthCalledWith(
        1,
        { id: 'page-1' },
        temporaryPath,
        expect.objectContaining({ type: 'png' }),
      );
      const [, temporary] = vi.mocked(mockAdapter.takeScreenshot).mock
        .calls[0]!;
      expect(vi.mocked(mockAdapter.takeScreenshot).mock.calls[1]![1]).toBe(
        temporary,
      );
      expect(
        isTemporaryScreenshotFilepath(temporary, '/test/screenshot.png'),
      ).toBe(true);
      expect(moveScreenshot).toHaveBeenCalledWith(
        { id: 'page-1' },
        temporary,
        '/test/screenshot.png',
      );
      // Only the image an earlier run left at the output path is removed.
      expect(removeScreenshot).toHaveBeenCalledTimes(1);
      expect(removeScreenshot).toHaveBeenCalledWith(
        { id: 'page-1' },
        '/test/screenshot.png',
      );
      expect(postCapture).toHaveBeenCalledWith(
        { id: 'page-1' },
        expect.anything(),
        '/test/screenshot.png',
      );
      expect(calls).toEqual(['remove', 'move', 'postCapture']);
    });

    test('should take each capture to a temporary path of its own', async () => {
      const screenshotFn = createScreenshotFunction(mockAdapter);

      await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });
      await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

      const [first, second] = moveScreenshot.mock.calls.map(([, from]) => from);
      expect(first).not.toBe(second);
    });

    test('should read the format from the output path', async () => {
      mockAdapter.resolveFilepath = vi
        .fn<Adapter['resolveFilepath']>()
        .mockResolvedValue('/test/screenshot.JPG');
      const screenshotFn = createScreenshotFunction(mockAdapter);

      await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

      expect(mockAdapter.takeScreenshot).toHaveBeenCalledWith(
        { id: 'page-1' },
        expect.stringMatching(/\.tmp$/),
        expect.objectContaining({ type: 'jpeg' }),
      );
    });

    test('should move a single take when retake is disabled', async () => {
      const screenshotFn = createScreenshotFunction(mockAdapter);

      await screenshotFn(
        { id: 'page-1' },
        { testId: 'test-1' },
        { flakiness: { retake: { enabled: false } } },
      );

      expect(mockAdapter.takeScreenshot).toHaveBeenCalledTimes(1);
      expect(moveScreenshot).toHaveBeenCalledWith(
        { id: 'page-1' },
        temporaryPath,
        '/test/screenshot.png',
      );
    });

    test('should remove the temporary image and move nothing when the retakes never match', async () => {
      let hash = 0;
      mockAdapter.createHash = vi
        .fn<Adapter['createHash']>()
        .mockImplementation(async () => `hash-${(hash += 1)}`);
      const postCapture = vi.fn<NonNullable<Hook['postCapture']>>();
      const screenshotFn = createScreenshotFunction(mockAdapter);

      const result = screenshotFn(
        { id: 'page-1' },
        { testId: 'test-1' },
        {
          flakiness: { retake: { retries: 3, interval: 0 } },
          hooks: [{ postCapture }],
        },
      );
      await expect(result).rejects.toThrow(RetakeExceededError);
      // The message names the story and the setting even though the
      // temporary image was removed before the error was thrown again.
      await expect(result).rejects.toThrow(
        'Could not capture a stable screenshot of story "test-name" (test-id): no two consecutive captures matched in 3 captures, the count set by the `flakiness.retake.retries` option.',
      );

      expect(mockAdapter.takeScreenshot).toHaveBeenCalledTimes(3);
      expect(moveScreenshot).not.toHaveBeenCalled();
      expect(removeScreenshot).toHaveBeenCalledWith(
        { id: 'page-1' },
        temporaryPath,
      );
      expect(postCapture).not.toHaveBeenCalled();
    });

    test('should remove the temporary image when a take fails', async () => {
      mockAdapter.takeScreenshot = vi
        .fn<Adapter['takeScreenshot']>()
        .mockRejectedValue(new Error('take failed'));
      const screenshotFn = createScreenshotFunction(mockAdapter);

      await expect(
        screenshotFn({ id: 'page-1' }, { testId: 'test-1' }),
      ).rejects.toThrow('take failed');

      expect(removeScreenshot).toHaveBeenCalledWith(
        { id: 'page-1' },
        temporaryPath,
      );
    });

    test('should remove the temporary image when the move fails', async () => {
      moveScreenshot.mockRejectedValue(new Error('move failed'));
      const screenshotFn = createScreenshotFunction(mockAdapter);

      await expect(
        screenshotFn({ id: 'page-1' }, { testId: 'test-1' }),
      ).rejects.toThrow('move failed');

      expect(removeScreenshot).toHaveBeenCalledWith(
        { id: 'page-1' },
        temporaryPath,
      );
    });

    test('should keep the capture error when the removal fails', async () => {
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      mockAdapter.takeScreenshot = vi
        .fn<Adapter['takeScreenshot']>()
        .mockRejectedValue(new Error('take failed'));
      removeScreenshot.mockImplementation(async (_page, filepath) => {
        if (filepath !== '/test/screenshot.png') {
          throw new Error('remove failed');
        }
      });
      const screenshotFn = createScreenshotFunction(mockAdapter);

      try {
        await expect(
          screenshotFn({ id: 'page-1' }, { testId: 'test-1' }),
        ).rejects.toThrow('take failed');
        expect(consoleError).toHaveBeenCalledTimes(1);
        expect(consoleError.mock.calls[0]![0]).toContain(
          'Failed to remove the unverified screenshot',
        );
      } finally {
        consoleError.mockRestore();
      }
    });

    test('should remove the temporary image only after a take in flight at an abort ends', async () => {
      const controller = new AbortController();
      const timeoutError = new Error('Hook timed out in 5000ms.');
      mockAdapter.getSignal = vi
        .fn<NonNullable<Adapter['getSignal']>>()
        .mockReturnValue(controller.signal);
      let finishTake = () => {};
      mockAdapter.takeScreenshot = vi
        .fn<Adapter['takeScreenshot']>()
        .mockResolvedValueOnce('screenshot-data')
        .mockImplementationOnce(() => {
          controller.abort(timeoutError);
          return new Promise<string>((resolve) => {
            finishTake = () => {
              calls.push('take');
              resolve('screenshot-data');
            };
          });
        });
      const screenshotFn = createScreenshotFunction(mockAdapter);

      await expect(
        screenshotFn({ id: 'page-1' }, { testId: 'test-1' }),
      ).rejects.toBe(timeoutError);
      expect(removeScreenshot).not.toHaveBeenCalledWith(
        { id: 'page-1' },
        temporaryPath,
      );

      // The second take matches the first, yet the abort came first.
      finishTake();
      await sleep(0);

      expect(calls).toEqual(['remove', 'take', 'remove']);
      expect(removeScreenshot).toHaveBeenLastCalledWith(
        { id: 'page-1' },
        temporaryPath,
      );
      expect(moveScreenshot).not.toHaveBeenCalled();
    });
  });

  test('should add removal hook when remove parameter is provided', async () => {
    mockAdapter.getParameters = vi
      .fn<NonNullable<Adapter['getParameters']>>()
      .mockResolvedValue({ remove: '.selector' });

    const screenshotFn = createScreenshotFunction(mockAdapter);
    const mockPage = { id: 'page-1' };
    const mockContext = { testId: 'test-1' };

    await screenshotFn(mockPage, mockContext);

    expect(mockAdapter.createRemovalHook).toHaveBeenCalledWith('.selector');
  });

  test('should add masking hook when mask parameter is provided', async () => {
    const maskConfig = { selector: '.mask', color: '#ff0000' };
    mockAdapter.getParameters = vi
      .fn<NonNullable<Adapter['getParameters']>>()
      .mockResolvedValue({ mask: maskConfig });

    const screenshotFn = createScreenshotFunction(mockAdapter);
    const mockPage = { id: 'page-1' };
    const mockContext = { testId: 'test-1' };

    await screenshotFn(mockPage, mockContext);

    expect(mockAdapter.createMaskingHook).toHaveBeenCalledWith(maskConfig);
  });

  // Story parameters come from story files, which are often plain JS, so the
  // casts stand for values the type no longer accepts.
  test.each([
    {
      mask: { color: '#00ff00' } as unknown as NonNullable<
        ScreenshotParameters['mask']
      >,
      message:
        'Invalid `screenshot.mask` parameter in story "test-name" (test-id): expected a non-empty selector, got {"color":"#00ff00"}. Storybook merges a story\'s `mask` object with an object `mask` from the meta, but replaces a string one, so give the object its own `selector`. To turn off an inherited mask, set `mask: null`.',
    },
    {
      mask: '',
      message:
        'Invalid `screenshot.mask` parameter in story "test-name" (test-id): expected a non-empty selector, got "". To turn off an inherited mask, set `mask: null`.',
    },
    {
      mask: '  ',
      message:
        'Invalid `screenshot.mask` parameter in story "test-name" (test-id): expected a non-empty selector, got "  ".',
    },
    {
      mask: { selector: '', color: '#00ff00' },
      message:
        'Invalid `screenshot.mask` parameter in story "test-name" (test-id): expected a non-empty selector, got {"selector":"","color":"#00ff00"}.',
    },
    {
      mask: {
        selector: undefined,
        color: '#00ff00',
      } as unknown as NonNullable<ScreenshotParameters['mask']>,
      message:
        'Invalid `screenshot.mask` parameter in story "test-name" (test-id): expected a non-empty selector, got {"color":"#00ff00"}.',
    },
  ])(
    'should reject mask $mask before any capture step runs',
    async ({ mask, message }) => {
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({ mask });
      const prepareCapture = vi
        .fn<NonNullable<Adapter['prepareCapture']>>()
        .mockResolvedValue(undefined);
      mockAdapter.prepareCapture = prepareCapture;

      const screenshotFn = createScreenshotFunction(mockAdapter);

      const result = screenshotFn({ id: 'page-1' }, { testId: 'test-1' });
      await expect(result).rejects.toThrow(TypeError);
      await expect(result).rejects.toThrow(message);

      expect(mockAdapter.createMaskingHook).not.toHaveBeenCalled();
      expect(prepareCapture).not.toHaveBeenCalled();
      expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
    },
  );

  test('should not reject a mask without selector for a skipped story', async () => {
    mockAdapter.getParameters = vi
      .fn<NonNullable<Adapter['getParameters']>>()
      .mockResolvedValue({ skip: true, mask: '' });

    const screenshotFn = createScreenshotFunction(mockAdapter);

    await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

    expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
  });

  test.each([
    {
      parameters: { skip: 'false' },
      message:
        'Invalid `screenshot.skip` parameter in story "test-name" (test-id): expected `true` or `false`, got "false".',
    },
    {
      parameters: { viewport: { width: -100 } },
      message:
        'Invalid `screenshot.viewport.width` parameter in story "test-name" (test-id): expected an integer from 1 to 10000000, got -100.',
    },
  ])(
    'should reject $parameters before any capture step runs',
    async ({ parameters, message }) => {
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue(parameters as unknown as ScreenshotParameters);
      const prepareCapture = vi
        .fn<NonNullable<Adapter['prepareCapture']>>()
        .mockResolvedValue(undefined);
      mockAdapter.prepareCapture = prepareCapture;

      const screenshotFn = createScreenshotFunction(mockAdapter);

      await expect(
        screenshotFn({ id: 'page-1' }, { testId: 'test-1' }),
      ).rejects.toThrow(message);

      expect(prepareCapture).not.toHaveBeenCalled();
      expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
    },
  );

  test('should check mask color and selectors with the page', async () => {
    mockAdapter.getParameters = vi
      .fn<NonNullable<Adapter['getParameters']>>()
      .mockResolvedValue({
        mask: { selector: '.mask', color: 'not-a-color' },
      });
    const isValidSelector = vi
      .fn<NonNullable<Adapter['isValidSelector']>>()
      .mockReturnValue(true);
    const isValidMaskColor = vi
      .fn<NonNullable<Adapter['isValidMaskColor']>>()
      .mockResolvedValue(false);
    mockAdapter.isValidSelector = isValidSelector;
    mockAdapter.isValidMaskColor = isValidMaskColor;

    const screenshotFn = createScreenshotFunction(mockAdapter);

    await expect(
      screenshotFn({ id: 'page-1' }, { testId: 'test-1' }),
    ).rejects.toThrow(
      'Invalid `screenshot.mask.color` parameter in story "test-name" (test-id): expected a CSS color, got "not-a-color".',
    );
    expect(isValidSelector).toHaveBeenCalledWith({ id: 'page-1' }, '.mask');
    expect(isValidMaskColor).toHaveBeenCalledWith(
      { id: 'page-1' },
      'not-a-color',
    );
    expect(mockAdapter.createMaskingHook).not.toHaveBeenCalled();
  });

  describe('when a mask or remove selector matches nothing', () => {
    const unmatchedHint =
      " If this is intended, set `screenshot.checks.unmatchedSelector` to `false` in the story's parameters.";
    let warn: ReturnType<typeof vi.fn<NonNullable<Adapter['reportWarning']>>>;

    beforeEach(() => {
      warn = vi
        .fn<NonNullable<Adapter['reportWarning']>>()
        .mockResolvedValue(undefined);
      mockAdapter.reportWarning = warn;
    });

    test('should warn for a mask and still capture', async () => {
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({ mask: '.typo-mask' });
      mockAdapter.countElements = vi
        .fn<NonNullable<Adapter['countElements']>>()
        .mockReturnValue(0);

      const screenshotFn = createScreenshotFunction(mockAdapter);
      await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith({
        check: 'unmatchedSelector',
        message: `The \`screenshot.mask\` selector ".typo-mask" in story "test-name" (test-id) matched no element, so nothing was masked.${unmatchedHint}`,
        story: { id: 'test-id', name: 'test-name', testId: 'context-test' },
      });
      expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
    });

    test('should not warn for a mask that matches', async () => {
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({ mask: '.mask' });
      mockAdapter.countElements = vi
        .fn<NonNullable<Adapter['countElements']>>()
        .mockReturnValue(1);

      const screenshotFn = createScreenshotFunction(mockAdapter);
      await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

      expect(warn).not.toHaveBeenCalled();
    });

    test('should warn for a remove that matched in neither phase', async () => {
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({ remove: '.typo-remove' });
      const countElements = vi
        .fn<NonNullable<Adapter['countElements']>>()
        .mockResolvedValue(0);
      mockAdapter.countElements = countElements;

      const screenshotFn = createScreenshotFunction(mockAdapter);
      await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

      expect(countElements).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({
          check: 'unmatchedSelector',
          message: `The \`screenshot.remove\` selector ".typo-remove" in story "test-name" (test-id) matched no element, so nothing was removed.${unmatchedHint}`,
        }),
      );
    });

    test('should not warn for a remove that matched only in setup', async () => {
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({ remove: '.removed-in-setup' });
      // The removal in setup leaves nothing for preCapture to match.
      mockAdapter.countElements = vi
        .fn<NonNullable<Adapter['countElements']>>()
        .mockResolvedValueOnce(1)
        .mockResolvedValue(0);

      const screenshotFn = createScreenshotFunction(mockAdapter);
      await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

      expect(warn).not.toHaveBeenCalled();
    });

    test('should count a remove selector before each removal phase runs', async () => {
      const calls: string[] = [];
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({ remove: '.ad' });
      mockAdapter.countElements = vi
        .fn<NonNullable<Adapter['countElements']>>()
        .mockImplementation(() => {
          calls.push('count');
          return 0;
        });
      mockAdapter.createRemovalHook = vi
        .fn<Adapter['createRemovalHook']>()
        .mockReturnValue({
          setup: async () => {
            calls.push('remove:setup');
          },
          preCapture: async () => {
            calls.push('remove:preCapture');
          },
        });

      const screenshotFn = createScreenshotFunction(mockAdapter);
      await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

      expect(calls).toEqual([
        'count',
        'remove:setup',
        'count',
        'remove:preCapture',
      ]);
    });

    test('should print through warn without an adapter reportWarning', async () => {
      delete mockAdapter.reportWarning;
      const print = vi
        .fn<NonNullable<Adapter['warn']>>()
        .mockResolvedValue(undefined);
      mockAdapter.warn = print;
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({ mask: '.typo-mask', remove: '.typo-remove' });
      mockAdapter.countElements = vi
        .fn<NonNullable<Adapter['countElements']>>()
        .mockReturnValue(0);

      const screenshotFn = createScreenshotFunction(mockAdapter);
      await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

      expect(print).toHaveBeenCalledTimes(2);
      expect(print).toHaveBeenCalledWith(
        expect.stringContaining('".typo-mask"'),
      );
      expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
    });

    test('should fail in strict mode without an adapter reportWarning', async () => {
      delete mockAdapter.reportWarning;
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({ mask: '.typo-mask' });
      mockAdapter.countElements = vi
        .fn<NonNullable<Adapter['countElements']>>()
        .mockReturnValue(0);

      const screenshotFn = createScreenshotFunction(mockAdapter);

      await expect(
        screenshotFn({ id: 'page-1' }, { testId: 'test-1' }, { strict: true }),
      ).rejects.toThrow(ScreenshotCheckError);
      expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
    });

    test('should not warn when the story turns the check off', async () => {
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({
          mask: '.typo-mask',
          remove: '.typo-remove',
          checks: { unmatchedSelector: false },
        });
      mockAdapter.countElements = vi
        .fn<NonNullable<Adapter['countElements']>>()
        .mockReturnValue(0);
      mockAdapter.readStrictEnvironment = () => '1';

      const screenshotFn = createScreenshotFunction(mockAdapter);
      await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

      expect(warn).not.toHaveBeenCalled();
      expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
    });

    test.each([
      { option: true, environment: undefined },
      { option: false, environment: '1' },
      { option: undefined, environment: 'true' },
    ])(
      'should fail in strict mode (option $option, STORYCAP_STRICT $environment) without capturing',
      async ({ option, environment }) => {
        mockAdapter.getParameters = vi
          .fn<NonNullable<Adapter['getParameters']>>()
          .mockResolvedValue({ mask: '.typo-mask' });
        mockAdapter.countElements = vi
          .fn<NonNullable<Adapter['countElements']>>()
          .mockReturnValue(0);
        mockAdapter.readStrictEnvironment = () => environment;
        const cleanupCapture = vi
          .fn<NonNullable<Adapter['cleanupCapture']>>()
          .mockResolvedValue(undefined);
        mockAdapter.cleanupCapture = cleanupCapture;

        const screenshotFn = createScreenshotFunction(mockAdapter);
        const result = screenshotFn(
          { id: 'page-1' },
          { testId: 'test-1' },
          option == null ? {} : { strict: option },
        );

        await expect(result).rejects.toThrow(ScreenshotCheckError);
        await expect(result).rejects.toThrow(
          `The \`screenshot.mask\` selector ".typo-mask" in story "test-name" (test-id) matched no element, so nothing was masked.${unmatchedHint} Strict mode (the \`strict\` option or STORYCAP_STRICT) turns this warning into a failure.`,
        );
        expect(warn).not.toHaveBeenCalled();
        expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
        expect(cleanupCapture).toHaveBeenCalled();
      },
    );

    test('should only warn when STORYCAP_STRICT turns off the strict option', async () => {
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({ mask: '.typo-mask' });
      mockAdapter.countElements = vi
        .fn<NonNullable<Adapter['countElements']>>()
        .mockReturnValue(0);
      mockAdapter.readStrictEnvironment = () => '0';

      const screenshotFn = createScreenshotFunction(mockAdapter);
      await screenshotFn(
        { id: 'page-1' },
        { testId: 'test-1' },
        { strict: true },
      );

      expect(warn).toHaveBeenCalledTimes(1);
      expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
    });
  });

  describe('when a parameter name is misspelled', () => {
    const message = (key: string, suggestion: string) =>
      `The \`screenshot.${key}\` parameter in story "test-name" (test-id) is not one storycap reads, so it was ignored. Did you mean \`${suggestion}\`? If this is intended, set \`screenshot.checks.misspelledKey\` to \`false\` in the story's parameters.`;
    let warn: ReturnType<typeof vi.fn<NonNullable<Adapter['reportWarning']>>>;

    beforeEach(() => {
      warn = vi
        .fn<NonNullable<Adapter['reportWarning']>>()
        .mockResolvedValue(undefined);
      mockAdapter.reportWarning = warn;
    });

    test('should warn for each misspelled key and still capture', async () => {
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({
          skipp: true,
          fullpage: false,
          myHookOption: 1,
        } as ScreenshotParameters);

      const screenshotFn = createScreenshotFunction(mockAdapter);
      await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

      expect(warn.mock.calls.map(([warning]) => warning.message)).toEqual([
        message('skipp', 'skip'),
        message('fullpage', 'fullPage'),
      ]);
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ check: 'misspelledKey' }),
      );
      expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
    });

    test('should fail in strict mode before anything is prepared', async () => {
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({ skipp: true } as ScreenshotParameters);
      const prepareCapture = vi
        .fn<NonNullable<Adapter['prepareCapture']>>()
        .mockResolvedValue(undefined);
      mockAdapter.prepareCapture = prepareCapture;

      const screenshotFn = createScreenshotFunction(mockAdapter);

      await expect(
        screenshotFn({ id: 'page-1' }, { testId: 'test-1' }, { strict: true }),
      ).rejects.toThrow(message('skipp', 'skip'));
      expect(prepareCapture).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });

    test('should accept every flakiness setting in strict mode', async () => {
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({
          flakiness: { timeout: 5000, retake: { retries: 3 } },
        } as ScreenshotParameters);

      const screenshotFn = createScreenshotFunction(mockAdapter);
      await screenshotFn(
        { id: 'page-1' },
        { testId: 'test-1' },
        { strict: true },
      );

      expect(warn).not.toHaveBeenCalled();
      expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
    });

    test('should not warn when the story turns the check off', async () => {
      mockAdapter.getParameters = vi
        .fn<NonNullable<Adapter['getParameters']>>()
        .mockResolvedValue({
          skipp: true,
          checks: { misspelledKey: false },
        } as ScreenshotParameters);

      const screenshotFn = createScreenshotFunction(mockAdapter);
      await screenshotFn(
        { id: 'page-1' },
        { testId: 'test-1' },
        { strict: true },
      );

      expect(warn).not.toHaveBeenCalled();
      expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
    });

    test('should not read the environment when nothing is found', async () => {
      const readStrictEnvironment = vi
        .fn<NonNullable<Adapter['readStrictEnvironment']>>()
        .mockReturnValue('1');
      mockAdapter.readStrictEnvironment = readStrictEnvironment;

      const screenshotFn = createScreenshotFunction(mockAdapter);
      await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

      expect(readStrictEnvironment).not.toHaveBeenCalled();
    });
  });

  test('should mask with the default color when mask has only a selector', async () => {
    mockAdapter.getParameters = vi
      .fn<NonNullable<Adapter['getParameters']>>()
      .mockResolvedValue({ mask: { selector: '.mask' } });

    const screenshotFn = createScreenshotFunction(mockAdapter);

    await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

    expect(mockAdapter.createMaskingHook).toHaveBeenCalledWith({
      selector: '.mask',
      color: '#ff00ff',
    });
    expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
  });

  test('should place masks after user preCapture and remove them before user postCapture', async () => {
    const calls: string[] = [];
    const record = (name: string) => async () => {
      calls.push(name);
    };
    mockAdapter.getParameters = vi
      .fn<NonNullable<Adapter['getParameters']>>()
      .mockResolvedValue({
        remove: '.remove',
        mask: { selector: '.mask', color: '#ff0000' },
      });
    mockAdapter.createRemovalHook = vi
      .fn<Adapter['createRemovalHook']>()
      .mockReturnValue({ preCapture: record('removal') });
    mockAdapter.createMaskingHook = vi
      .fn<Adapter['createMaskingHook']>()
      .mockReturnValue({
        preCapture: record('mask'),
        postCapture: record('mask-removal'),
      });
    mockAdapter.takeScreenshot = vi
      .fn<Adapter['takeScreenshot']>()
      .mockImplementation(async () => {
        calls.push('capture');
        return 'screenshot-data';
      });

    const screenshotFn = createScreenshotFunction(mockAdapter);

    await screenshotFn(
      { id: 'page-1' },
      { testId: 'test-1' },
      {
        hooks: [
          {
            preCapture: record('user-1'),
            postCapture: record('user-1-post'),
          },
          {
            preCapture: record('user-2'),
            postCapture: record('user-2-post'),
          },
        ],
        flakiness: { retake: { enabled: false } },
      },
    );

    expect(calls).toEqual([
      'removal',
      'user-1',
      'user-2',
      'mask',
      'capture',
      'mask-removal',
      'user-1-post',
      'user-2-post',
    ]);
  });

  test.each([
    ['/test/screenshot.jpg', 'jpeg'],
    ['/test/screenshot.JPG', 'jpeg'],
    ['/test/screenshot.webp', 'webp'],
    ['/test/screenshot.gif', 'png'],
    ['/test/screenshot', 'png'],
  ])('captures %s as %s', async (filepath, type) => {
    mockAdapter.resolveFilepath = vi
      .fn<NonNullable<Adapter['resolveFilepath']>>()
      .mockResolvedValue(filepath);

    const screenshotFn = createScreenshotFunction(mockAdapter);
    const mockPage = { id: 'page-1' };
    const mockContext = { testId: 'test-1' };

    await screenshotFn(mockPage, mockContext);

    expect(mockAdapter.takeScreenshot).toHaveBeenCalledWith(
      mockPage,
      filepath,
      expect.objectContaining({ type }),
    );
  });

  test('should override global fullPage with per-story fullPage: false', async () => {
    mockAdapter.getParameters = vi
      .fn<NonNullable<Adapter['getParameters']>>()
      .mockResolvedValue({ fullPage: false });

    const screenshotFn = createScreenshotFunction(mockAdapter);
    const mockPage = { id: 'page-1' };
    const mockContext = { testId: 'test-1' };

    await screenshotFn(mockPage, mockContext);

    expect(mockAdapter.takeScreenshot).toHaveBeenCalledWith(
      mockPage,
      '/test/screenshot.png',
      expect.objectContaining({ fullPage: false }),
    );
  });

  test('should override global scale with per-story scale: css', async () => {
    mockAdapter.getParameters = vi
      .fn<NonNullable<Adapter['getParameters']>>()
      .mockResolvedValue({ scale: 'css' });

    const screenshotFn = createScreenshotFunction(mockAdapter);
    const mockPage = { id: 'page-1' };
    const mockContext = { testId: 'test-1' };

    await screenshotFn(mockPage, mockContext);

    expect(mockAdapter.takeScreenshot).toHaveBeenCalledWith(
      mockPage,
      '/test/screenshot.png',
      expect.objectContaining({ scale: 'css' }),
    );
  });

  test('should use global defaults when per-story params are null', async () => {
    mockAdapter.getParameters = vi
      .fn<NonNullable<Adapter['getParameters']>>()
      .mockResolvedValue({ fullPage: null });

    const screenshotFn = createScreenshotFunction(mockAdapter);
    const mockPage = { id: 'page-1' };
    const mockContext = { testId: 'test-1' };

    await screenshotFn(mockPage, mockContext);

    expect(mockAdapter.takeScreenshot).toHaveBeenCalledWith(
      mockPage,
      '/test/screenshot.png',
      expect.objectContaining({
        fullPage: true,
        omitBackground: false,
        scale: 'device',
      }),
    );
  });

  test('should pass global image defaults when no per-story overrides', async () => {
    const screenshotFn = createScreenshotFunction(mockAdapter);
    const mockPage = { id: 'page-1' };
    const mockContext = { testId: 'test-1' };

    await screenshotFn(mockPage, mockContext);

    expect(mockAdapter.takeScreenshot).toHaveBeenCalledWith(
      mockPage,
      '/test/screenshot.png',
      expect.objectContaining({
        fullPage: true,
        omitBackground: false,
        scale: 'device',
      }),
    );
  });

  describe('teardown', () => {
    let calls: string[];
    const record = (name: string) => async () => {
      calls.push(name);
    };

    beforeEach(() => {
      calls = [];
      mockAdapter.getParameters = vi
        .fn<Adapter['getParameters']>()
        .mockResolvedValue({
          remove: '.remove',
          mask: { selector: '.mask', color: '#ff0000' },
        });
      mockAdapter.createAnimationsHook = vi
        .fn<Adapter['createAnimationsHook']>()
        .mockReturnValue({
          postCapture: record('animations-post'),
          teardown: record('animations-teardown'),
        });
      // The built-in removal has nothing to undo; this one checks that a
      // removal hook with a teardown would still get it called.
      mockAdapter.createRemovalHook = vi
        .fn<Adapter['createRemovalHook']>()
        .mockReturnValue({ teardown: record('removal-teardown') });
      mockAdapter.createMaskingHook = vi
        .fn<Adapter['createMaskingHook']>()
        .mockReturnValue({
          postCapture: record('mask-post'),
          teardown: record('mask-teardown'),
        });
      mockAdapter.cleanupCapture = vi
        .fn<NonNullable<Adapter['cleanupCapture']>>()
        .mockImplementation(record('cleanup'));
    });

    test('should run after postCapture and before cleanupCapture, built-in hooks first and user hooks in reverse order', async () => {
      const screenshotFn = createScreenshotFunction(mockAdapter);

      await screenshotFn(
        { id: 'page-1' },
        { testId: 'test-1' },
        {
          hooks: [
            {
              postCapture: record('user-1-post'),
              teardown: record('user-1-teardown'),
            },
            { teardown: record('user-2-teardown') },
          ],
        },
      );

      expect(calls).toEqual([
        'animations-post',
        'mask-post',
        'user-1-post',
        'mask-teardown',
        'removal-teardown',
        'animations-teardown',
        'user-2-teardown',
        'user-1-teardown',
        'cleanup',
      ]);
    });

    test.each([
      {
        step: 'a user preCapture hook',
        arrange: (error: Error): Hook[] => [
          {
            preCapture: async () => {
              throw error;
            },
          },
        ],
      },
      {
        step: 'the capture',
        arrange: (error: Error): Hook[] => {
          mockAdapter.takeScreenshot = vi
            .fn<Adapter['takeScreenshot']>()
            .mockRejectedValue(error);
          return [];
        },
      },
      {
        step: 'prepareCapture',
        arrange: (error: Error): Hook[] => {
          mockAdapter.prepareCapture = vi
            .fn<NonNullable<Adapter['prepareCapture']>>()
            .mockRejectedValue(error);
          return [];
        },
      },
    ])(
      'should run without postCapture when $step fails',
      async ({ arrange }) => {
        const error = new Error('capture failed');
        const hooks = arrange(error);
        const screenshotFn = createScreenshotFunction(mockAdapter);

        await expect(
          screenshotFn(
            { id: 'page-1' },
            { testId: 'test-1' },
            {
              hooks: [
                ...hooks,
                {
                  postCapture: record('user-post'),
                  teardown: record('user-teardown'),
                },
              ],
            },
          ),
          // A user hook's error comes back wrapped, with the error as `cause`.
        ).rejects.toSatisfy(
          (thrown) =>
            thrown === error ||
            (thrown instanceof Error && thrown.cause === error),
        );

        expect(calls).toEqual([
          'mask-teardown',
          'removal-teardown',
          'animations-teardown',
          'user-teardown',
          'cleanup',
        ]);
      },
    );

    test('should not run for a skipped story', async () => {
      mockAdapter.getParameters = vi
        .fn<Adapter['getParameters']>()
        .mockResolvedValue({ skip: true });
      const teardown = vi.fn<NonNullable<Hook['teardown']>>();

      const screenshotFn = createScreenshotFunction(mockAdapter);
      await screenshotFn(
        { id: 'page-1' },
        { testId: 'test-1' },
        { hooks: [{ teardown }] },
      );

      expect(teardown).not.toHaveBeenCalled();
      expect(calls).toEqual([]);
    });

    test('should reject with its error after a successful capture', async () => {
      const error = new Error('teardown failed');
      const screenshotFn = createScreenshotFunction(mockAdapter);

      await expect(
        screenshotFn(
          { id: 'page-1' },
          { testId: 'test-1' },
          {
            hooks: [
              {
                teardown: async () => {
                  throw error;
                },
              },
            ],
          },
        ),
      ).rejects.toMatchObject({
        message:
          '`hooks[0].teardown` threw in story "test-name" (test-id): teardown failed',
        cause: error,
      });

      expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
      expect(calls).toContain('animations-teardown');
      expect(calls).toContain('cleanup');
    });

    test('should keep the capture error and log its own when the capture failed', async () => {
      const captureError = new Error('capture failed');
      const teardownError = new Error('teardown failed');
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      mockAdapter.takeScreenshot = vi
        .fn<Adapter['takeScreenshot']>()
        .mockRejectedValue(captureError);

      const screenshotFn = createScreenshotFunction(mockAdapter);

      try {
        await expect(
          screenshotFn(
            { id: 'page-1' },
            { testId: 'test-1' },
            {
              hooks: [
                {
                  teardown: async () => {
                    throw teardownError;
                  },
                },
              ],
            },
          ),
        ).rejects.toBe(captureError);

        expect(consoleError).toHaveBeenCalledWith(
          'Teardown hooks failed for story "test-name" (test-id) after its capture failed:',
          expect.objectContaining({ cause: teardownError }),
        );
        expect(calls).toContain('cleanup');
      } finally {
        consoleError.mockRestore();
      }
    });
  });

  describe('when a user hook throws', () => {
    test.each(['setup', 'preCapture', 'postCapture', 'teardown'] as const)(
      'should name the hook, %s, and the story, keeping the error as cause',
      async (phase) => {
        const error = new Error(`boom in ${phase}`);
        const screenshotFn = createScreenshotFunction(mockAdapter);

        const result = screenshotFn(
          { id: 'page-1' },
          { testId: 'test-1' },
          {
            hooks: [
              {},
              {
                [phase]: async () => {
                  throw error;
                },
              },
            ],
          },
        );

        await expect(result).rejects.toThrow(
          `\`hooks[1].${phase}\` threw in story "test-name" (test-id): boom in ${phase}`,
        );
        await expect(result).rejects.toMatchObject({ cause: error });
      },
    );

    test('should describe a thrown value that is not an Error', async () => {
      const screenshotFn = createScreenshotFunction(mockAdapter);

      const result = screenshotFn(
        { id: 'page-1' },
        { testId: 'test-1' },
        {
          hooks: [
            {
              setup: async () => {
                throw 'plain string';
              },
            },
          ],
        },
      );

      await expect(result).rejects.toThrow(
        '`hooks[0].setup` threw in story "test-name" (test-id): plain string',
      );
      await expect(result).rejects.toMatchObject({ cause: 'plain string' });
    });

    test('should call the phase on the hook object', async () => {
      class Recorder {
        calls: string[] = [];
        async setup() {
          this.calls.push('setup');
        }
      }
      const hook = new Recorder();
      const screenshotFn = createScreenshotFunction(mockAdapter);

      await screenshotFn(
        { id: 'page-1' },
        { testId: 'test-1' },
        { hooks: [hook] },
      );

      expect(hook.calls).toEqual(['setup']);
    });
  });

  describe('when the signal from getSignal aborts', () => {
    const timeoutError = new Error('Hook timed out in 5000ms.');
    let controller: AbortController;
    let cleanupCapture: ReturnType<
      typeof vi.fn<NonNullable<Adapter['cleanupCapture']>>
    >;

    beforeEach(() => {
      controller = new AbortController();
      cleanupCapture = vi
        .fn<NonNullable<Adapter['cleanupCapture']>>()
        .mockResolvedValue(undefined);
      mockAdapter.getSignal = vi
        .fn<NonNullable<Adapter['getSignal']>>()
        .mockReturnValue(controller.signal);
      mockAdapter.cleanupCapture = cleanupCapture;
    });

    test('should stop when it aborts while the image at the output path is removed', async () => {
      mockAdapter.removeScreenshot = vi
        .fn<NonNullable<Adapter['removeScreenshot']>>()
        .mockImplementation(async () => {
          controller.abort(timeoutError);
        });

      await expect(
        createScreenshotFunction(mockAdapter)(
          { id: 'page-1' },
          { testId: 'test-1' },
        ),
      ).rejects.toBe(timeoutError);

      expect(cleanupCapture).not.toHaveBeenCalled();
      expect(mockAdapter.waitForStable).not.toHaveBeenCalled();
      expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
    });

    test('should stop while waiting for loading images and fonts and write nothing', async () => {
      const preCapture = vi.fn<NonNullable<Hook['preCapture']>>();
      mockAdapter.waitForLoadingResources = vi
        .fn<NonNullable<Adapter['waitForLoadingResources']>>()
        .mockImplementation(() => {
          controller.abort(timeoutError);
          return new Promise<string[]>(() => {});
        });

      await expect(
        createScreenshotFunction(mockAdapter)(
          { id: 'page-1' },
          { testId: 'test-1' },
          { hooks: [{ preCapture }] },
        ),
      ).rejects.toBe(timeoutError);

      // The signal it receives follows the test's signal.
      const checkSignal = vi.mocked(mockAdapter.waitForLoadingResources!).mock
        .calls[0]?.[1].signal;
      expect(checkSignal?.reason).toBe(timeoutError);
      expect(preCapture).not.toHaveBeenCalled();
      expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
    });

    test('should stop while waiting for stability and write nothing', async () => {
      const preCapture = vi.fn<NonNullable<Hook['preCapture']>>();
      const postCapture = vi.fn<NonNullable<Hook['postCapture']>>();
      const teardown = vi.fn<NonNullable<Hook['teardown']>>();
      const animationsTeardown = vi.fn<NonNullable<Hook['teardown']>>();
      const maskTeardown = vi.fn<NonNullable<Hook['teardown']>>();
      mockAdapter.createAnimationsHook = vi
        .fn<Adapter['createAnimationsHook']>()
        .mockReturnValue({ teardown: animationsTeardown });
      mockAdapter.createMaskingHook = vi
        .fn<Adapter['createMaskingHook']>()
        .mockReturnValue({ teardown: maskTeardown });
      mockAdapter.getParameters = vi
        .fn<Adapter['getParameters']>()
        .mockResolvedValue({ mask: { selector: '.mask', color: '#ff0000' } });
      // Never settles, like a story whose metrics never stop changing.
      mockAdapter.waitForStable = vi
        .fn<Adapter['waitForStable']>()
        .mockImplementation(() => {
          controller.abort(timeoutError);
          return new Promise<void>(() => {});
        });

      const screenshotFn = createScreenshotFunction(mockAdapter);

      await expect(
        screenshotFn(
          { id: 'page-1' },
          { testId: 'test-1' },
          { hooks: [{ preCapture, postCapture, teardown }] },
        ),
      ).rejects.toBe(timeoutError);

      expect(mockAdapter.getSignal).toHaveBeenCalledWith({ testId: 'test-1' });
      // The signal it receives also aborts at the time limit, and follows the
      // test's signal.
      const waitSignal = vi.mocked(mockAdapter.waitForStable).mock.calls[0]?.[2]
        .signal;
      expect(waitSignal?.aborted).toBe(true);
      expect(waitSignal?.reason).toBe(timeoutError);
      expect(preCapture).not.toHaveBeenCalled();
      expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
      expect(postCapture).not.toHaveBeenCalled();
      // Teardown still undoes what the hooks added, so it does not stay on
      // the page for the next story.
      expect(teardown).toHaveBeenCalledTimes(1);
      expect(animationsTeardown).toHaveBeenCalledTimes(1);
      expect(maskTeardown).toHaveBeenCalledTimes(1);
      expect(cleanupCapture).toHaveBeenCalledTimes(1);
    });

    test('should remove mask boxes placed after teardown ran', async () => {
      const calls: string[] = [];
      let finishPlacing = () => {};
      mockAdapter.getParameters = vi
        .fn<Adapter['getParameters']>()
        .mockResolvedValue({ mask: { selector: '.mask', color: '#ff0000' } });
      mockAdapter.createMaskingHook = vi
        .fn<Adapter['createMaskingHook']>()
        .mockReturnValue({
          // Like the browser mask, which measures elements before adding boxes.
          preCapture: () => {
            controller.abort(timeoutError);
            return new Promise<void>((resolve) => {
              finishPlacing = () => {
                calls.push('place');
                resolve();
              };
            });
          },
          teardown: async () => {
            calls.push('remove');
          },
        });

      const screenshotFn = createScreenshotFunction(mockAdapter);

      await expect(
        screenshotFn({ id: 'page-1' }, { testId: 'test-1' }),
      ).rejects.toBe(timeoutError);

      finishPlacing();
      await sleep(0);

      expect(calls).toEqual(['remove', 'place', 'remove']);
      expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
    });

    test('should remove built-in leftovers and restore without waiting for a user teardown in flight', async () => {
      const calls: string[] = [];
      let finishTeardown = () => {};
      mockAdapter.createAnimationsHook = vi
        .fn<Adapter['createAnimationsHook']>()
        .mockReturnValue({
          teardown: async () => {
            calls.push('animations-teardown');
          },
        });
      mockAdapter.waitForStable = vi
        .fn<Adapter['waitForStable']>()
        .mockImplementation(() => {
          controller.abort(timeoutError);
          return new Promise<void>(() => {});
        });
      cleanupCapture.mockImplementation(async () => {
        calls.push('cleanup');
      });

      const screenshotFn = createScreenshotFunction(mockAdapter);
      const result = screenshotFn(
        { id: 'page-1' },
        { testId: 'test-1' },
        {
          hooks: [
            {
              teardown: () =>
                new Promise<void>((resolve) => {
                  finishTeardown = () => {
                    calls.push('teardown');
                    resolve();
                  };
                }),
            },
          ],
        },
      );

      await sleep(0);
      expect(calls).toEqual(['animations-teardown', 'cleanup']);

      finishTeardown();
      await expect(result).rejects.toBe(timeoutError);
      expect(calls).toEqual(['animations-teardown', 'cleanup', 'teardown']);
    });

    test('should run a user teardown only after the take the abort stopped has settled, and restore without waiting for it', async () => {
      const calls: string[] = [];
      let settle = () => {};
      mockAdapter.settleTake = vi
        .fn<NonNullable<Adapter['settleTake']>>()
        .mockImplementation(
          () =>
            new Promise<void>((resolve) => {
              settle = () => {
                calls.push('settled');
                resolve();
              };
            }),
        );
      mockAdapter.waitForStable = vi
        .fn<Adapter['waitForStable']>()
        .mockImplementation(() => {
          controller.abort(timeoutError);
          return new Promise<void>(() => {});
        });
      cleanupCapture.mockImplementation(async () => {
        calls.push('cleanup');
      });

      const result = createScreenshotFunction(mockAdapter)(
        { id: 'page-1' },
        { testId: 'test-1' },
        {
          hooks: [
            {
              teardown: async () => {
                calls.push('teardown');
              },
            },
          ],
        },
      );

      await sleep(0);
      expect(calls).toEqual(['cleanup']);

      settle();
      await expect(result).rejects.toBe(timeoutError);
      expect(calls).toEqual(['cleanup', 'settled', 'teardown']);
    });

    test('should restore only after a prepareCapture in flight has settled', async () => {
      const calls: string[] = [];
      let finishPrepare = () => {};
      mockAdapter.prepareCapture = vi
        .fn<NonNullable<Adapter['prepareCapture']>>()
        .mockImplementation(() => {
          controller.abort(timeoutError);
          return new Promise<void>((resolve) => {
            finishPrepare = () => {
              calls.push('prepared');
              resolve();
            };
          });
        });
      cleanupCapture.mockImplementation(async () => {
        calls.push('cleanup');
      });

      const screenshotFn = createScreenshotFunction(mockAdapter);
      const result = screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

      await sleep(0);
      expect(cleanupCapture).not.toHaveBeenCalled();

      finishPrepare();
      await expect(result).rejects.toBe(timeoutError);

      expect(calls).toEqual(['prepared', 'cleanup']);
      expect(mockAdapter.waitForStable).not.toHaveBeenCalled();
    });

    test('should not start the next hook or capture after a hook in flight ends', async () => {
      let finishFirstHook = () => {};
      const firstHookDone = new Promise<void>((resolve) => {
        finishFirstHook = resolve;
      });
      const secondSetup = vi.fn<NonNullable<Hook['setup']>>();
      const firstSetup = vi
        .fn<NonNullable<Hook['setup']>>()
        .mockImplementation(async () => {
          controller.abort(timeoutError);
          await firstHookDone;
        });

      const screenshotFn = createScreenshotFunction(mockAdapter);

      await expect(
        screenshotFn(
          { id: 'page-1' },
          { testId: 'test-1' },
          { hooks: [{ setup: firstSetup }, { setup: secondSetup }] },
        ),
      ).rejects.toBe(timeoutError);
      expect(cleanupCapture).toHaveBeenCalledTimes(1);

      finishFirstHook();
      await sleep(0);

      expect(secondSetup).not.toHaveBeenCalled();
      expect(mockAdapter.waitForStable).not.toHaveBeenCalled();
      expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
    });

    test('should not retake or run postCapture after a capture in flight ends', async () => {
      const postCapture = vi.fn<NonNullable<Hook['postCapture']>>();
      let finishTake = (_data: string) => {};
      mockAdapter.takeScreenshot = vi
        .fn<Adapter['takeScreenshot']>()
        .mockImplementation(() => {
          controller.abort(timeoutError);
          return new Promise<string>((resolve) => {
            finishTake = resolve;
          });
        });

      const screenshotFn = createScreenshotFunction(mockAdapter);

      await expect(
        screenshotFn(
          { id: 'page-1' },
          { testId: 'test-1' },
          { hooks: [{ postCapture }] },
        ),
      ).rejects.toBe(timeoutError);

      finishTake('screenshot-data');
      await sleep(0);

      expect(mockAdapter.takeScreenshot).toHaveBeenCalledTimes(1);
      expect(postCapture).not.toHaveBeenCalled();
      expect(cleanupCapture).toHaveBeenCalledTimes(1);
    });

    test('should capture a story that timed out when captureFailed asks for it', async () => {
      controller.abort(new Error('Test timed out in 5000ms.'));
      mockAdapter.hasFailed = vi
        .fn<NonNullable<Adapter['hasFailed']>>()
        .mockReturnValue(true);

      const screenshotFn = createScreenshotFunction(mockAdapter);

      await screenshotFn(
        { id: 'page-1' },
        { testId: 'test-1' },
        { captureFailed: true },
      );

      expect(mockAdapter.waitForStable).toHaveBeenCalledWith(
        { id: 'page-1' },
        expect.anything(),
        {
          metrics: { enabled: true, retries: 1000 },
          network: {
            enabled: true,
            quietPeriod: 500,
            timeout: 10_000,
            minimumWait: true,
          },
          signal: expect.any(AbortSignal),
        },
      );
      expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
      expect(cleanupCapture).toHaveBeenCalledTimes(1);
    });

    test('should not capture a story that timed out by default', async () => {
      controller.abort(new Error('Test timed out in 5000ms.'));
      mockAdapter.hasFailed = vi
        .fn<NonNullable<Adapter['hasFailed']>>()
        .mockReturnValue(true);

      const screenshotFn = createScreenshotFunction(mockAdapter);

      await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

      expect(mockAdapter.takeScreenshot).not.toHaveBeenCalled();
      expect(cleanupCapture).not.toHaveBeenCalled();
    });

    test('should capture as before when the signal of a cancelled run is already aborted on entry', async () => {
      controller.abort(new Error('The test run was aborted.'));
      mockAdapter.hasFailed = vi
        .fn<NonNullable<Adapter['hasFailed']>>()
        .mockReturnValue(false);

      const screenshotFn = createScreenshotFunction(mockAdapter);

      await screenshotFn({ id: 'page-1' }, { testId: 'test-1' });

      expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
      expect(cleanupCapture).toHaveBeenCalledTimes(1);
    });
  });

  test('should apply delay when specified', async () => {
    mockAdapter.getParameters = vi
      .fn<NonNullable<Adapter['getParameters']>>()
      .mockResolvedValue({ delay: 100 });

    const screenshotFn = createScreenshotFunction(mockAdapter);
    const mockPage = { id: 'page-1' };
    const mockContext = { testId: 'test-1' };

    const start = Date.now();
    await screenshotFn(mockPage, mockContext);
    const elapsed = Date.now() - start;

    expect(elapsed).toBeGreaterThanOrEqual(90);
  });
});

describe('createScreenshotFunction failure diagnostics', () => {
  type MockPage = { id: string };
  type Context = ScreenshotContext;
  type Adapter = ScreenshotAdapter<MockPage, object, Context>;
  type Diagnostics = FailureDiagnosticsAdapter<MockPage, Context>;

  const page = { id: 'page-1' };
  const activity: PageActivity = {
    mutations: [{ kind: 'added', target: '#feed', node: 'li.item', count: 12 }],
    mutationCount: 12,
    animations: [
      {
        type: 'CSSAnimation',
        name: 'spin',
        target: { selector: 'div.spinner' },
        iterations: 'infinite',
      },
    ],
  };
  const comparison: FrameComparison = {
    sizes: [
      { width: 100, height: 50 },
      { width: 100, height: 50 },
    ],
    regions: [
      {
        x: 8,
        y: 16,
        width: 24,
        height: 8,
        elements: [{ selector: 'canvas#chart' }],
      },
    ],
    regionCount: 1,
    elementsComplete: true,
  };

  let calls: string[];
  let adapter: Adapter;
  let diagnostics: {
    [K in keyof Diagnostics]: ReturnType<typeof vi.fn<Diagnostics[K]>>;
  };

  beforeEach(() => {
    calls = [];
    let metricsRead = 0;
    diagnostics = {
      prepare: vi.fn<Diagnostics['prepare']>().mockImplementation(async () => {
        calls.push('prepare');
        return true;
      }),
      inspectPage: vi
        .fn<Diagnostics['inspectPage']>()
        .mockImplementation(async (_page, request) => {
          calls.push(`inspect:${request.type}`);
          return request.type === 'start'
            ? null
            : request.type === 'finish'
              ? activity
              : comparison;
        }),
      readMetrics: vi
        .fn<Diagnostics['readMetrics']>()
        .mockImplementation(async () => {
          metricsRead += 1;
          return {
            Nodes: 10 * metricsRead,
            RecalcStyleCount: 5,
            LayoutCount: 5,
          };
        }),
      getPendingRequests: vi
        .fn<Diagnostics['getPendingRequests']>()
        .mockReturnValue(['https://example.test/api']),
      encodeFrame: vi
        .fn<Diagnostics['encodeFrame']>()
        .mockImplementation((data: string) => `base64:${data}`),
      write: vi
        .fn<Diagnostics['write']>()
        .mockImplementation(async (_page, _context, files) => {
          calls.push('write');
          return files.map(({ name }) => `/diagnostics/test-id/${name}`);
        }),
    };
    adapter = {
      createContext: () => ({ id: 'test-id', name: 'test-name' }),
      getParameters: () => ({}),
      resolveFilepath: async () => '/test/screenshot.png',
      createHash: async () => 'stable-hash',
      waitForStable: async () => {},
      getDefaultStabilityTimeout: () => ({ timeout: 12_000, basis: 'test' }),
      takeScreenshot: async () => 'screenshot-data',
      createAnimationsHook: () => ({}),
      createRemovalHook: () => ({}),
      createMaskingHook: () => ({}),
      diagnostics,
    };
  });

  const writtenFiles = () => diagnostics.write.mock.calls[0]![2];

  const writtenJson = () => JSON.parse(writtenFiles()[1]!.content);

  const failMetrics = () => {
    adapter.waitForStable = async () => {
      throw new MetricsTimeoutError('timed out');
    };
  };

  test('should watch the page, write the report, and summarize it in the error when metrics never settle', async () => {
    failMetrics();

    const result = createScreenshotFunction(adapter)(page, {});

    await expect(result).rejects.toThrow(MetricsTimeoutError);
    const error = (await result.catch((e: unknown) => e)) as Error;
    expect(error.message).toMatch(
      /^Page metrics of story "test-name" \(test-id\) did not settle in 1000 readings, .*\nDiagnostics from watching the page for 1000 ms after the failure: 1 running animation: CSS animation "spin" on `div\.spinner` \(infinite\); 12 DOM changes: 12 × `li\.item` added to `#feed`; page metrics kept changing: Nodes \+10; requests in flight when the wait ended: https:\/\/example\.test\/api\. Full report: "\/diagnostics\/test-id\/report\.md"$/s,
    );
    expect(calls).toEqual([
      'prepare',
      'inspect:start',
      'inspect:finish',
      'write',
    ]);
    expect(diagnostics.readMetrics).toHaveBeenCalledTimes(2);
    expect(
      writtenFiles().map(({ name, encoding }) => [name, encoding]),
    ).toEqual([
      ['report.md', 'utf8'],
      ['report.json', 'utf8'],
    ]);
    expect(writtenJson()).toEqual({
      story: { id: 'test-id', name: 'test-name' },
      error: {
        name: 'MetricsTimeoutError',
        message: expect.stringMatching(/^Page metrics of story[^\n]*$/),
      },
      observation: {
        duration: 1000,
        answered: true,
        metrics: [
          { name: 'Nodes', before: 10, after: 20 },
          { name: 'RecalcStyleCount', before: 5, after: 5 },
          { name: 'LayoutCount', before: 5, after: 5 },
        ],
        ...activity,
        loading: [],
        requests: ['https://example.test/api'],
        errors: [],
      },
      retake: null,
    });
  });

  test('should diagnose a story that does not settle within the time limit', async () => {
    adapter.waitForStable = (_page, _context, { signal }) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(signal.reason);
        });
      });

    const result = createScreenshotFunction(adapter)(
      page,
      {},
      { flakiness: { timeout: 50 } },
    );

    await expect(result).rejects.toThrow(StabilityTimeoutError);
    await expect(result).rejects.toThrow(
      /did not settle within 50 ms.*\nDiagnostics from watching the page/s,
    );
    expect(diagnostics.write).toHaveBeenCalledTimes(1);
  });

  test('should write and compare the last two takes, after the takes are removed, when the retakes never match', async () => {
    let take = 0;
    adapter.takeScreenshot = async () => `take-${(take += 1)}`;
    adapter.createHash = async (data: string) => data;
    adapter.moveScreenshot = async () => {};
    adapter.removeScreenshot = async (_page, filepath) => {
      calls.push(filepath.endsWith('.tmp') ? 'remove:take' : 'remove:output');
    };

    const result = createScreenshotFunction(adapter)(
      page,
      {},
      {
        flakiness: { retake: { retries: 3, interval: 0 } },
        image: { scale: 'css' },
      },
    );

    await expect(result).rejects.toThrow(
      /no two consecutive captures matched in 3 captures.*\nDiagnostics from watching the page for 1000 ms after the failure: the last two captures differ in 1 region: 24×8 at \(8, 16\) on `canvas#chart`;/s,
    );
    expect(calls).toEqual([
      'prepare',
      'remove:output',
      'remove:take',
      'inspect:start',
      'inspect:finish',
      'inspect:compare',
      'write',
    ]);
    expect(diagnostics.inspectPage).toHaveBeenCalledWith(page, {
      type: 'compare',
      frames: ['base64:take-2', 'base64:take-3'],
      mime: 'image/png',
      scale: 'css',
      fullPage: true,
      budget: 5000,
    });
    expect(
      writtenFiles().map(({ name, encoding }) => [name, encoding]),
    ).toEqual([
      ['report.md', 'utf8'],
      ['report.json', 'utf8'],
      ['frame-1.png', 'base64'],
      ['frame-2.png', 'base64'],
    ]);
    expect(writtenJson().retake).toEqual({
      frames: ['frame-1.png', 'frame-2.png'],
      comparison,
    });
  });

  test('should tell the page that the frames show only the viewport', async () => {
    let take = 0;
    adapter.takeScreenshot = async () => `take-${(take += 1)}`;
    adapter.createHash = async (data: string) => data;

    await expect(
      createScreenshotFunction(adapter)(
        page,
        {},
        {
          flakiness: { retake: { retries: 2, interval: 0 } },
          image: { fullPage: false },
        },
      ),
    ).rejects.toThrow(RetakeExceededError);

    expect(diagnostics.inspectPage).toHaveBeenCalledWith(
      page,
      expect.objectContaining({ type: 'compare', fullPage: false }),
    );
  });

  test('should diagnose a page that stops answering while loading is checked', async () => {
    adapter.waitForLoadingResources = () => new Promise(() => {});

    const result = createScreenshotFunction(adapter)(
      page,
      {},
      { flakiness: { timeout: 50 } },
    );

    await expect(result).rejects.toThrow(StabilityTimeoutError);
    await expect(result).rejects.toThrow(
      /did not settle within 50 ms.*\nDiagnostics from watching the page/s,
    );
    expect(diagnostics.write).toHaveBeenCalledTimes(1);
  });

  test('should diagnose a story whose images are still loading at the time limit', async () => {
    adapter.waitForLoadingResources = async () => [
      'https://example.test/a.png',
    ];

    const result = createScreenshotFunction(adapter)(
      page,
      {},
      { flakiness: { timeout: 50 } },
    );

    await expect(result).rejects.toThrow(
      /Still loading when the limit passed: https:\/\/example\.test\/a\.png.*\nDiagnostics from watching the page/s,
    );
    expect(diagnostics.write).toHaveBeenCalledTimes(1);
  });

  describe('within the test runner timeout', () => {
    const withRunnerTimeout = (runnerTimeout: number) => {
      adapter.getDefaultStabilityTimeout = () => ({
        timeout: 50,
        basis: 'test',
        runnerTimeout,
      });
      adapter.waitForStable = (_page, _context, { signal }) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            reject(signal.reason);
          });
        });
    };

    test('should watch the page for less time when the runner timeout is near', async () => {
      withRunnerTimeout(1600);

      const result = createScreenshotFunction(adapter)(page, {});

      await expect(result).rejects.toThrow(
        /\nDiagnostics from watching the page for \d+ ms after the failure/,
      );
      const { duration } = writtenJson().observation;
      expect(duration).toBeGreaterThan(0);
      expect(duration).toBeLessThan(1000);
    });

    test('should not start when too little of the runner timeout is left', async () => {
      withRunnerTimeout(900);

      const result = createScreenshotFunction(adapter)(page, {});

      await expect(result).rejects.toThrow(
        /did not settle within 50 ms.*\nNo diagnostics were recorded: too little of the test runner's 900 ms timeout was left/s,
      );
      expect(diagnostics.inspectPage).not.toHaveBeenCalled();
      expect(diagnostics.write).not.toHaveBeenCalled();
    });

    test('should give up, and write nothing later, when the page stops answering near the runner timeout', async () => {
      withRunnerTimeout(1600);
      diagnostics.inspectPage.mockImplementation(async (_page, request) =>
        request.type === 'start' ? null : new Promise(() => {}),
      );
      const startedAt = performance.now();

      const result = createScreenshotFunction(adapter)(page, {});

      await expect(result).rejects.toThrow(/\nNo diagnostics were recorded/);
      expect(performance.now() - startedAt).toBeLessThan(1600 - 400);
      await new Promise((resolve) => setTimeout(resolve, 1500));
      expect(diagnostics.write).not.toHaveBeenCalled();
    });
  });

  test('should write nothing when a comparison that blocks the thread ends past the runner timeout', async () => {
    adapter.getDefaultStabilityTimeout = () => ({
      timeout: 12_000,
      basis: 'test',
      runnerTimeout: 2000,
    });
    let take = 0;
    adapter.takeScreenshot = async () => `take-${(take += 1)}`;
    adapter.createHash = async (data: string) => data;
    diagnostics.inspectPage.mockImplementation(async (_page, request) => {
      if (request.type !== 'compare') {
        return request.type === 'start' ? null : activity;
      }
      // Holds the thread, as the comparison does in the browser package.
      const until = performance.now() + 1200;
      while (performance.now() < until) {
        // busy
      }
      return comparison;
    });

    const result = createScreenshotFunction(adapter)(
      page,
      {},
      { flakiness: { retake: { retries: 2, interval: 0 } } },
    );

    await expect(result).rejects.toThrow(/\nNo diagnostics were recorded/);
    expect(diagnostics.write).not.toHaveBeenCalled();
    expect(diagnostics.inspectPage).toHaveBeenCalledWith(
      page,
      expect.objectContaining({
        type: 'compare',
        budget: expect.any(Number),
      }),
    );
  });

  test.each([
    ['captures', {}],
    ['is skipped', { skip: true }],
    ['has an invalid parameter', { fullPage: 'yes' }],
  ])(
    'should remove the earlier report, and wait for it, of a story that %s',
    async (_, parameters) => {
      let removed = false;
      diagnostics.prepare.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        removed = true;
        return true;
      });
      adapter.getParameters = () =>
        parameters as unknown as ScreenshotParameters;

      await createScreenshotFunction(adapter)(page, {}).catch(() => {});

      expect(removed).toBe(true);
      expect(diagnostics.prepare).toHaveBeenCalledTimes(1);
    },
  );

  test('should remove the earlier report, and capture nothing, for a story that failed in its test', async () => {
    let removed = false;
    diagnostics.prepare.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      removed = true;
      return true;
    });
    const takeScreenshot = vi.fn<Adapter['takeScreenshot']>();
    adapter.takeScreenshot = takeScreenshot;
    const removeScreenshot = vi.fn<NonNullable<Adapter['removeScreenshot']>>(
      async () => {},
    );
    adapter.removeScreenshot = removeScreenshot;
    adapter.hasFailed = () => true;

    await createScreenshotFunction(adapter)(page, {});

    expect(removed).toBe(true);
    expect(removeScreenshot).toHaveBeenCalledTimes(1);
    expect(takeScreenshot).not.toHaveBeenCalled();
    expect(diagnostics.inspectPage).not.toHaveBeenCalled();
  });

  test('should remove the earlier report, and keep the image, of a skipped story that failed in its test', async () => {
    const removeScreenshot = vi.fn<NonNullable<Adapter['removeScreenshot']>>(
      async () => {},
    );
    adapter.removeScreenshot = removeScreenshot;
    adapter.getParameters = () => ({ skip: true }) as ScreenshotParameters;
    adapter.hasFailed = () => true;

    await createScreenshotFunction(adapter)(page, {});

    expect(diagnostics.prepare).toHaveBeenCalledTimes(1);
    expect(removeScreenshot).not.toHaveBeenCalled();
  });

  test('should not log a failed removal for a story that failed in its test', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    diagnostics.prepare.mockRejectedValue(new Error('disk gone'));
    adapter.hasFailed = () => true;

    try {
      await createScreenshotFunction(adapter)(page, {});

      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
    }
  });

  test('should write, and summarize, after a comparison that uses all of its budget', async () => {
    adapter.getDefaultStabilityTimeout = () => ({
      timeout: 12_000,
      basis: 'test',
      runnerTimeout: 2000,
    });
    let take = 0;
    adapter.takeScreenshot = async () => `take-${(take += 1)}`;
    adapter.createHash = async (data: string) => data;
    let budget = 0;
    diagnostics.inspectPage.mockImplementation(async (_page, request) => {
      if (request.type !== 'compare') {
        return request.type === 'start' ? null : activity;
      }
      budget = request.budget;
      // Holds the thread for the whole budget, as the comparison of a heavy
      // page does in the browser package before it stops.
      const until = performance.now() + request.budget + 1;
      while (performance.now() < until) {
        // busy
      }
      return { ...comparison, elementsComplete: false };
    });

    const result = createScreenshotFunction(adapter)(
      page,
      {},
      { flakiness: { retake: { retries: 2, interval: 0 } } },
    );

    await expect(result).rejects.toThrow(
      /\nDiagnostics from watching the page for \d+ ms after the failure/,
    );
    expect(budget).toBeGreaterThan(0);
    expect(budget).toBeLessThan(5000);
    expect(diagnostics.write).toHaveBeenCalledTimes(1);
    expect(writtenJson().observation.errors).toEqual([
      'Elements at the differing regions: not looked up in every region, since the comparison ran out of time',
    ]);
  });

  test('should finish a write that runs past the runner timeout, and summarize it', async () => {
    adapter.getDefaultStabilityTimeout = () => ({
      timeout: 50,
      basis: 'test',
      runnerTimeout: 2000,
    });
    failMetrics();
    diagnostics.write.mockImplementation(async (_page, _context, files) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      calls.push('write');
      return files.map(({ name }) => `/diagnostics/test-id/${name}`);
    });

    const result = createScreenshotFunction(adapter)(page, {});

    await expect(result).rejects.toThrow(
      /\nDiagnostics from watching the page for \d+ ms after the failure/,
    );
    expect(calls).toContain('write');
  });

  test('should say when the elements of the regions were not all looked up', async () => {
    diagnostics.inspectPage.mockImplementation(async (_page, request) =>
      request.type === 'start'
        ? null
        : request.type === 'finish'
          ? activity
          : { ...comparison, elementsComplete: false },
    );
    let take = 0;
    adapter.takeScreenshot = async () => `take-${(take += 1)}`;
    adapter.createHash = async (data: string) => data;

    await expect(
      createScreenshotFunction(adapter)(
        page,
        {},
        { flakiness: { retake: { retries: 2, interval: 0 } } },
      ),
    ).rejects.toThrow(RetakeExceededError);

    expect(writtenJson().observation.errors).toEqual([
      'Elements at the differing regions: not looked up in every region, since the comparison ran out of time',
    ]);
  });

  test('should not watch the page or write anything for a story that captures', async () => {
    await createScreenshotFunction(adapter)(page, {});

    expect(calls).toEqual(['prepare']);
    expect(diagnostics.readMetrics).not.toHaveBeenCalled();
  });

  test('should fail as before when failure diagnostics are turned off', async () => {
    diagnostics.prepare.mockResolvedValue(false);
    failMetrics();

    const result = createScreenshotFunction(adapter)(page, {});

    await expect(result).rejects.toThrow(MetricsTimeoutError);
    const error = (await result.catch((e: unknown) => e)) as Error;
    expect(error.message).not.toContain('Diagnostics');
    expect(diagnostics.inspectPage).not.toHaveBeenCalled();
    expect(diagnostics.write).not.toHaveBeenCalled();
  });

  test('should keep the error without a summary, and log why, when writing fails', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    diagnostics.write.mockRejectedValue(new Error('disk full'));
    failMetrics();

    try {
      const result = createScreenshotFunction(adapter)(page, {});

      await expect(result).rejects.toThrow(MetricsTimeoutError);
      const error = (await result.catch((e: unknown) => e)) as Error;
      expect(error.message).not.toContain('Diagnostics');
      expect(consoleError).toHaveBeenCalledWith(
        'Failed to record the failure diagnostics of story "test-name" (test-id):',
        expect.objectContaining({ message: 'disk full' }),
      );
    } finally {
      consoleError.mockRestore();
    }
  });

  test('should record that the page did not answer and ask it nothing more', async () => {
    diagnostics.inspectPage.mockImplementation(() => new Promise(() => {}));
    failMetrics();

    await expect(createScreenshotFunction(adapter)(page, {})).rejects.toThrow(
      MetricsTimeoutError,
    );

    expect(writtenJson().observation).toMatchObject({
      duration: 0,
      answered: false,
      metrics: null,
      errors: [
        'Changes to the page: no answer within 1000 ms',
        'The page was not inspected further, since it did not answer.',
      ],
    });
    expect(diagnostics.inspectPage).toHaveBeenCalledTimes(1);
    expect(diagnostics.readMetrics).not.toHaveBeenCalled();
  });
});

describe('createScreenshotFunction suspicious capture checks', () => {
  type MockPage = { id: string };
  type Context = ScreenshotContext;
  type Adapter = ScreenshotAdapter<MockPage, object, Context>;
  type Diagnostics = FailureDiagnosticsAdapter<MockPage, Context>;

  const page = { id: 'page-1' };
  const hint = (check: string) =>
    ` If this is intended, set \`screenshot.checks.${check}\` to \`false\` in the story's parameters.`;
  const comparison: FrameComparison = {
    sizes: [
      { width: 100, height: 50 },
      { width: 100, height: 50 },
    ],
    regions: [
      {
        x: 8,
        y: 16,
        width: 24,
        height: 8,
        elements: [{ selector: 'canvas#chart' }],
      },
    ],
    regionCount: 1,
    elementsComplete: true,
  };

  let adapter: Adapter;
  let reportWarning: ReturnType<
    typeof vi.fn<NonNullable<Adapter['reportWarning']>>
  >;
  let inspectCapture: ReturnType<
    typeof vi.fn<NonNullable<Adapter['inspectCapture']>>
  >;

  const createDiagnostics = (): Diagnostics => ({
    prepare: vi.fn<Diagnostics['prepare']>().mockResolvedValue(false),
    inspectPage: vi
      .fn<Diagnostics['inspectPage']>()
      .mockResolvedValue(comparison),
    readMetrics: vi.fn<Diagnostics['readMetrics']>().mockResolvedValue(null),
    getPendingRequests: vi
      .fn<Diagnostics['getPendingRequests']>()
      .mockReturnValue(null),
    encodeFrame: vi
      .fn<Diagnostics['encodeFrame']>()
      .mockImplementation((data: string) => `base64:${data}`),
    write: vi.fn<Diagnostics['write']>().mockResolvedValue([]),
  });

  const setParameters = (parameters: ScreenshotParameters) => {
    adapter.getParameters = vi
      .fn<Adapter['getParameters']>()
      .mockResolvedValue(parameters);
  };

  // Each take returns the next of `hashes` as its data and hash, repeating
  // the last one.
  const takeFrames = (hashes: string[]) => {
    let taken = 0;
    adapter.takeScreenshot = vi
      .fn<Adapter['takeScreenshot']>()
      .mockImplementation(async () => {
        const hash = hashes[Math.min(taken, hashes.length - 1)];
        taken += 1;
        return hash;
      });
    adapter.createHash = vi
      .fn<Adapter['createHash']>()
      .mockImplementation(async (data: string) => data);
  };

  const run = (options: ScreenshotOptions<MockPage, Context> = {}) =>
    createScreenshotFunction(adapter)(
      page,
      {},
      {
        ...options,
        flakiness: {
          ...options.flakiness,
          retake: { interval: 0, ...options.flakiness?.retake },
        },
      },
    );

  const messages = () =>
    reportWarning.mock.calls.map(([warning]) => warning.message);

  beforeEach(() => {
    reportWarning = vi
      .fn<NonNullable<Adapter['reportWarning']>>()
      .mockResolvedValue(undefined);
    inspectCapture = vi
      .fn<NonNullable<Adapter['inspectCapture']>>()
      .mockResolvedValue({
        empty: null,
        images: [],
        fonts: [],
        origin: 'http://127.0.0.1',
      });
    adapter = {
      createContext: () => ({ id: 'test-id', name: 'test-name' }),
      getParameters: vi.fn<Adapter['getParameters']>().mockResolvedValue({}),
      resolveFilepath: vi
        .fn<Adapter['resolveFilepath']>()
        .mockResolvedValue('/test/screenshot.png'),
      createHash: vi
        .fn<Adapter['createHash']>()
        .mockResolvedValue('stable-hash'),
      waitForStable: vi
        .fn<Adapter['waitForStable']>()
        .mockResolvedValue(undefined),
      getDefaultStabilityTimeout: () => ({
        timeout: 12_000,
        basis: 'the test default',
      }),
      takeScreenshot: vi
        .fn<Adapter['takeScreenshot']>()
        .mockResolvedValue('screenshot-data'),
      createAnimationsHook: () => ({}),
      createRemovalHook: () => ({}),
      createMaskingHook: () => ({}),
      reportWarning,
      inspectCapture,
    };
  });

  test('should warn about a page that shows nothing, also in strict mode', async () => {
    inspectCapture.mockResolvedValue({
      empty: { root: '#storybook-root', elements: 2 },
      images: [],
      fonts: [],
      origin: 'http://127.0.0.1',
    });

    await run({ strict: true });

    expect(reportWarning).toHaveBeenCalledTimes(1);
    expect(reportWarning).toHaveBeenCalledWith({
      check: 'emptyRender',
      message: `The page of story "test-name" (test-id) showed nothing visible when it was captured: \`#storybook-root\` holds 2 elements, but none shows anything (each has no size, is hidden, or has nothing but transparent paint), so the image shows only the background. If the story should show something, look for data it is still waiting for or an error it caught.${hint('emptyRender')}`,
      story: { id: 'test-id', name: 'test-name' },
    });
    expect(adapter.takeScreenshot).toHaveBeenCalled();
  });

  test('should name an empty story root', async () => {
    inspectCapture.mockResolvedValue({
      empty: { root: 'body', elements: 0 },
      images: [],
      fonts: [],
      origin: 'http://127.0.0.1',
    });

    await run();

    expect(messages()).toEqual([
      expect.stringContaining('`body` holds no element, so the image'),
    ]);
  });

  test('should read the page after the preCapture hooks and before the takes', async () => {
    const calls: string[] = [];
    inspectCapture.mockImplementation(async () => {
      calls.push('inspect');
      return {
        empty: null,
        origin: 'http://127.0.0.1',
        images: [],
        fonts: [],
      };
    });
    adapter.takeScreenshot = vi
      .fn<Adapter['takeScreenshot']>()
      .mockImplementation(async () => {
        calls.push('take');
        return 'data';
      });

    await run({
      hooks: [
        {
          preCapture: async () => {
            calls.push('preCapture');
          },
        },
      ],
    });

    expect(calls).toEqual(['preCapture', 'inspect', 'take', 'take']);
  });

  test('should warn about images and fonts that failed or are still loading', async () => {
    inspectCapture.mockResolvedValue({
      empty: null,
      images: [
        {
          url: 'http://127.0.0.1/loaded.png',
          complete: true,
          width: 16,
          height: 16,
        },
        {
          url: 'http://127.0.0.1/broken.png?token=secret',
          complete: true,
          width: 0,
          height: 0,
        },
        {
          url: 'http://127.0.0.1/broken.png?token=secret',
          complete: true,
          width: 0,
          height: 0,
        },
      ],
      fonts: [
        { family: 'Loaded', style: 'normal', weight: '400', status: 'loaded' },
        { family: 'Missing', style: 'normal', weight: '400', status: 'error' },
        { family: 'Missing', style: 'normal', weight: '700', status: 'error' },
      ],
      origin: 'http://127.0.0.1',
    });
    adapter.waitForLoadingResources = vi
      .fn<NonNullable<Adapter['waitForLoadingResources']>>()
      .mockResolvedValue(['http://127.0.0.1/slow.png']);

    await run({ strict: true, flakiness: { network: { timeout: 2000 } } });

    expect(reportWarning).toHaveBeenCalledTimes(1);
    expect(reportWarning).toHaveBeenCalledWith(
      expect.objectContaining({
        check: 'unloadedResource',
        message: `The capture of story "test-name" (test-id) was taken with 1 image or font still loading after \`flakiness.network.timeout\` (2000 ms): /slow.png, and 2 images or fonts that failed to load: /broken.png?token=…, font "Missing", so the image may show them missing or text in a fallback font. Serve a response for each URL, fix it, or mock it in the story.${hint('unloadedResource')}`,
      }),
    );
  });

  test('should list the images still loading at the capture when the story turns network off', async () => {
    adapter.waitForLoadingResources = vi
      .fn<NonNullable<Adapter['waitForLoadingResources']>>()
      .mockResolvedValue(['http://127.0.0.1/slow.png']);
    setParameters({ flakiness: { network: { enabled: false } } });

    await run();

    expect(messages()).toEqual([
      expect.stringContaining(
        'with 1 image or font still loading and not waited for, since `flakiness.network.enabled` is `false`: /slow.png,',
      ),
    ]);
  });

  test('should warn about images still loading in a part of the page the take scrolled to', async () => {
    inspectCapture.mockResolvedValue({
      empty: null,
      images: [],
      fonts: [],
      origin: 'http://127.0.0.1',
    });
    adapter.waitForLoadingResources = vi
      .fn<NonNullable<Adapter['waitForLoadingResources']>>()
      .mockResolvedValue(['http://127.0.0.1/slow.png']);
    adapter.readLoadingDuringTake = vi
      .fn<NonNullable<Adapter['readLoadingDuringTake']>>()
      .mockResolvedValue([
        'http://127.0.0.1/lazy.png?id=3',
        'http://127.0.0.1/slow.png',
        'http://127.0.0.1/lazy.png?id=4',
        'font "Late"',
      ]);

    await run();

    expect(messages()).toEqual([
      expect.stringContaining(
        'was taken with 1 image or font still loading after `flakiness.network.timeout` (10000 ms): /slow.png, and 2 images or fonts still loading in a part of the page when the full-page capture took it (a lazy image, or an element rendered once the page is scrolled, starts loading only when the capture scrolls to it, after the wait before the first take): /lazy.png?id=…, font "Late",',
      ),
    ]);
  });

  test('should read what the take found loading only once its takes passed', async () => {
    const calls: string[] = [];
    adapter.readLoadingDuringTake = vi
      .fn<NonNullable<Adapter['readLoadingDuringTake']>>()
      .mockImplementation(async () => {
        calls.push('read');
        return [];
      });
    adapter.takeScreenshot = vi
      .fn<Adapter['takeScreenshot']>()
      .mockImplementation(async () => {
        calls.push('take');
        return 'data';
      });

    await run();

    expect(calls).toEqual(['take', 'take', 'read']);
    expect(reportWarning).not.toHaveBeenCalled();
  });

  test('should not read what the take found loading when the story turns the check off', async () => {
    adapter.readLoadingDuringTake = vi
      .fn<NonNullable<Adapter['readLoadingDuringTake']>>()
      .mockResolvedValue(['http://127.0.0.1/lazy.png']);
    setParameters({ checks: { unloadedResource: false } });

    await run();

    expect(adapter.readLoadingDuringTake).not.toHaveBeenCalled();
    expect(reportWarning).not.toHaveBeenCalled();
  });

  test('should list at most five resources', async () => {
    inspectCapture.mockResolvedValue({
      empty: null,
      images: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => ({
        url: `http://127.0.0.1/${name}.png`,
        complete: true,
        width: 0,
        height: 0,
      })),
      fonts: [],
      origin: 'http://127.0.0.1',
    });

    await run();

    expect(messages()).toEqual([
      expect.stringContaining(
        '7 images or fonts that failed to load: /a.png, /b.png, /c.png, /d.png, /e.png and 2 more,',
      ),
    ]);
  });

  test('should warn with the differing region when the takes matched only after a retake', async () => {
    const diagnostics = createDiagnostics();
    adapter.diagnostics = diagnostics;
    takeFrames(['first', 'second', 'third', 'third']);

    await run({ strict: true });

    expect(diagnostics.inspectPage).toHaveBeenCalledWith(page, {
      type: 'compare',
      frames: ['base64:second', 'base64:third'],
      mime: 'image/png',
      scale: 'device',
      fullPage: true,
      budget: 1000,
    });
    expect(reportWarning).toHaveBeenCalledTimes(1);
    expect(reportWarning).toHaveBeenCalledWith(
      expect.objectContaining({
        check: 'flakyCapture',
        message: `The capture of story "test-name" (test-id) passed only after a retake: two consecutive captures differed in 1 region: 24×8 at (8, 16) on \`canvas#chart\` before two matched, so another run may capture a different state. Make what is shown there the same in every capture (fixed data, a fixed date, no random values, no animation), wait for its final state in the play function, or hide it with the \`screenshot.mask\` parameter.${hint('flakyCapture')}`,
      }),
    );
  });

  test('should warn without a region when the frames cannot be compared', async () => {
    takeFrames(['first', 'second', 'second']);

    await run();

    expect(messages()).toEqual([
      expect.stringContaining(
        'passed only after a retake: two consecutive captures differed before two matched,',
      ),
    ]);
  });

  test('should warn without a region when the comparison fails', async () => {
    const diagnostics = createDiagnostics();
    vi.mocked(diagnostics.inspectPage).mockRejectedValue(
      new Error('Could not decode frame 1.'),
    );
    adapter.diagnostics = diagnostics;
    takeFrames(['first', 'second', 'second']);

    await run();

    expect(messages()).toEqual([
      expect.stringContaining('two consecutive captures differed before'),
    ]);
  });

  test('should not warn when the first two takes match', async () => {
    const diagnostics = createDiagnostics();
    adapter.diagnostics = diagnostics;
    takeFrames(['same']);

    await run();

    expect(reportWarning).not.toHaveBeenCalled();
    expect(diagnostics.inspectPage).not.toHaveBeenCalled();
  });

  test('should not warn about anything when the capture fails', async () => {
    inspectCapture.mockResolvedValue({
      empty: { root: 'body', elements: 0 },
      images: [
        {
          url: 'http://127.0.0.1/broken.png',
          complete: true,
          width: 0,
          height: 0,
        },
      ],
      fonts: [],
      origin: 'http://127.0.0.1',
    });
    takeFrames(['a', 'b', 'c']);

    await expect(
      run({ flakiness: { retake: { retries: 3 } } }),
    ).rejects.toThrow(RetakeExceededError);

    expect(reportWarning).not.toHaveBeenCalled();
  });

  test.each([
    ['postCapture', { postCapture: () => Promise.reject(new Error('hook')) }],
    ['teardown', { teardown: () => Promise.reject(new Error('hook')) }],
  ])('should not warn about anything when a %s hook fails', async (_, hook) => {
    inspectCapture.mockResolvedValue({
      empty: { root: 'body', elements: 0 },
      images: [],
      fonts: [],
      origin: 'http://127.0.0.1',
    });

    await expect(run({ hooks: [hook] })).rejects.toThrow('hook');

    expect(reportWarning).not.toHaveBeenCalled();
  });

  test('should not warn about anything when the test times out in a teardown hook', async () => {
    const controller = new AbortController();
    adapter.getSignal = () => controller.signal;
    inspectCapture.mockResolvedValue({
      empty: { root: 'body', elements: 0 },
      images: [],
      fonts: [],
      origin: 'http://127.0.0.1',
    });

    await run({
      hooks: [
        {
          teardown: async () => {
            controller.abort();
          },
        },
      ],
    }).catch(() => {});

    expect(reportWarning).not.toHaveBeenCalled();
  });

  test('should still pass when a warning cannot be sent', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    inspectCapture.mockResolvedValue({
      empty: { root: 'body', elements: 0 },
      images: [],
      fonts: [],
      origin: 'http://127.0.0.1',
    });
    reportWarning.mockRejectedValue(new Error('closed'));

    try {
      await expect(run()).resolves.toBeUndefined();
      expect(consoleError).toHaveBeenCalledWith(
        'Could not report a warning for story "test-name" (test-id):',
        expect.objectContaining({ message: 'closed' }),
      );
    } finally {
      consoleError.mockRestore();
    }
  });

  test('should report the warnings after the postCapture hooks', async () => {
    const calls: string[] = [];
    inspectCapture.mockResolvedValue({
      empty: { root: 'body', elements: 0 },
      images: [],
      fonts: [],
      origin: 'http://127.0.0.1',
    });
    reportWarning.mockImplementation(async () => {
      calls.push('report');
    });

    await run({
      hooks: [
        {
          postCapture: async () => {
            calls.push('postCapture');
          },
        },
      ],
    });

    expect(calls).toEqual(['postCapture', 'report']);
  });

  test('should not run a check the story turns off', async () => {
    const diagnostics = createDiagnostics();
    adapter.diagnostics = diagnostics;
    takeFrames(['first', 'second', 'second']);
    setParameters({
      checks: {
        emptyRender: false,
        unloadedResource: false,
        flakyCapture: false,
      },
    });

    await run();

    expect(inspectCapture).not.toHaveBeenCalled();
    expect(diagnostics.inspectPage).not.toHaveBeenCalled();
    expect(reportWarning).not.toHaveBeenCalled();
  });

  test('should count the regions the comparison left out of its list', async () => {
    const diagnostics = createDiagnostics();
    const region = comparison.regions[0]!;
    vi.mocked(diagnostics.inspectPage).mockResolvedValue({
      ...comparison,
      regions: Array.from({ length: 10 }, () => region),
      regionCount: 40,
    });
    adapter.diagnostics = diagnostics;
    takeFrames(['first', 'second', 'second']);

    await run();

    expect(messages()).toEqual([
      expect.stringContaining(
        'differed in 40 regions: 24×8 at (8, 16) on `canvas#chart`, 24×8 at (8, 16) on `canvas#chart`, 24×8 at (8, 16) on `canvas#chart`, 24×8 at (8, 16) on `canvas#chart`, 24×8 at (8, 16) on `canvas#chart` and 35 more before',
      ),
    ]);
  });

  test('should still report what was loading when the page cannot be read', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    inspectCapture.mockRejectedValue(new Error('Execution context destroyed'));
    adapter.waitForLoadingResources = vi
      .fn<NonNullable<Adapter['waitForLoadingResources']>>()
      .mockResolvedValue(['http://127.0.0.1/slow.png']);

    try {
      await run({ flakiness: { network: { timeout: 2000 } } });
    } finally {
      consoleError.mockRestore();
    }

    expect(messages()).toEqual([
      expect.stringContaining(
        'with 1 image or font still loading after `flakiness.network.timeout` (2000 ms): http://127.0.0.1/slow.png,',
      ),
    ]);
  });

  test('should still capture when the page cannot be read', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    inspectCapture.mockRejectedValue(new Error('Execution context destroyed'));

    try {
      await run();
      expect(consoleError).toHaveBeenCalledWith(
        'Could not check the capture of story "test-name" (test-id) for an empty page or images and fonts not loaded:',
        expect.any(Error),
      );
    } finally {
      consoleError.mockRestore();
    }

    expect(adapter.takeScreenshot).toHaveBeenCalled();
    expect(reportWarning).not.toHaveBeenCalled();
  });

  describe('when a key of the story parameters misspells screenshot', () => {
    const message = (key: string) =>
      `The \`parameters.${key}\` key in story "test-name" (test-id) is not one storycap reads, so the settings under it were ignored. Did you mean \`parameters.screenshot\`?${hint('misspelledKey')}`;

    beforeEach(() => {
      adapter.getParameterKeys = () => [
        'docs',
        'screenshot',
        'screenShot',
        'screenshots',
        'Screenshot',
        'screenshotter',
      ];
    });

    test('should warn for each key and still capture', async () => {
      await run();

      expect(messages()).toEqual([
        message('screenShot'),
        message('screenshots'),
        message('Screenshot'),
      ]);
      expect(reportWarning).toHaveBeenCalledWith(
        expect.objectContaining({ check: 'misspelledKey' }),
      );
      expect(adapter.takeScreenshot).toHaveBeenCalled();
    });

    test('should fail in strict mode', async () => {
      await expect(run({ strict: true })).rejects.toThrow(
        `${message('screenShot')} Strict mode (the \`strict\` option or STORYCAP_STRICT) turns this warning into a failure.`,
      );
      expect(adapter.takeScreenshot).not.toHaveBeenCalled();
    });

    test('should not warn when the story turns the check off', async () => {
      setParameters({ checks: { misspelledKey: false } });

      await run({ strict: true });

      expect(reportWarning).not.toHaveBeenCalled();
    });
  });
});
