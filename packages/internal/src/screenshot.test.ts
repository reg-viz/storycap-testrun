import { describe, test, expect, vi, beforeEach } from 'vitest';
import type { ScreenshotContext } from './context';
import { RetakeExceededError } from './error';
import type { ScreenshotHook } from './hook';
import type { ScreenshotParameters } from './parameters';
import {
  resolveScreenshotOptions,
  resolveScreenshotFilename,
  retakeScreenshotIfNeeded,
  createScreenshotFunction,
  type ScreenshotOptions,
  type ScreenshotAdapter,
} from './screenshot';

type SetupHook = NonNullable<
  ScreenshotHook<unknown, ScreenshotContext>['setup']
>;

describe('resolveScreenshotOptions', () => {
  test.each([
    {
      input: {},
      expected: {
        flakiness: {
          metrics: { enabled: true, retries: 1000 },
          retake: { enabled: true, interval: 100, retries: 10 },
        },
        hooks: [],
        image: { fullPage: true, omitBackground: false, scale: 'device' },
      },
    },
    {
      input: { hooks: [{ setup: vi.fn<SetupHook>() }] },
      expected: {
        flakiness: {
          metrics: { enabled: true, retries: 1000 },
          retake: { enabled: true, interval: 100, retries: 10 },
        },
        hooks: [{ setup: expect.any(Function) }],
        image: { fullPage: true, omitBackground: false, scale: 'device' },
      },
    },
    {
      input: {
        flakiness: { metrics: { enabled: false }, retake: { retries: 5 } },
        image: { fullPage: false, scale: 'css' as const },
      },
      expected: {
        flakiness: {
          metrics: { enabled: false, retries: 1000 },
          retake: { enabled: true, interval: 100, retries: 5 },
        },
        hooks: [],
        image: { fullPage: false, omitBackground: false, scale: 'css' },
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

  test('should handle missing placeholders', () => {
    const output = { dir: '/test', file: '[id]-[missing].png' };
    const result = resolveScreenshotFilename(output, mockContext);
    expect(result).toBe('story-123-[missing].png');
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
        '`flakiness.retake.retries` must be 2 or more, got 0. Retake compares two consecutive captures, so it needs at least 2. To capture once without comparing, set `flakiness.retake.enabled` to `false`.',
    },
    {
      flakiness: { retake: { retries: 1 } },
      message: '`flakiness.retake.retries` must be 2 or more, got 1.',
    },
    {
      flakiness: { retake: { retries: Number.NaN } },
      message: '`flakiness.retake.retries` must be 2 or more, got NaN.',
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
  ])('should accept flakiness options %o', async (flakiness) => {
    const screenshotFn = createScreenshotFunction(mockAdapter);

    await screenshotFn({ id: 'page-1' }, { testId: 'test-1' }, { flakiness });

    expect(mockAdapter.takeScreenshot).toHaveBeenCalled();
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

  test('should determine JPEG type from file extension', async () => {
    mockAdapter.resolveFilepath = vi
      .fn<NonNullable<Adapter['resolveFilepath']>>()
      .mockResolvedValue('/test/screenshot.jpg');

    const screenshotFn = createScreenshotFunction(mockAdapter);
    const mockPage = { id: 'page-1' };
    const mockContext = { testId: 'test-1' };

    await screenshotFn(mockPage, mockContext);

    expect(mockAdapter.takeScreenshot).toHaveBeenCalledWith(
      mockPage,
      '/test/screenshot.jpg',
      expect.objectContaining({ type: 'jpeg' }),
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
