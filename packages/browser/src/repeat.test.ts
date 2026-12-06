import type {
  FrameComparison,
  InspectPageRequest,
  ScreenshotAdapter,
} from '@storycap-testrun/internal';
import type * as Internal from '@storycap-testrun/internal';
import {
  MetricsTimeoutError,
  RepeatCaptureError,
} from '@storycap-testrun/internal';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { BrowserPage, cdp, commands } from 'vitest/browser';
import type { BrowserScreenshotContext } from './context';
import { readRepeatSettings, repeatScreenshot } from './repeat';

type Commands = typeof commands;

const send = vi.fn<(method: string, params: unknown) => Promise<unknown>>(
  async () => undefined,
);

vi.mock('vitest/browser', () => ({
  commands: {
    __storycap_readRepeatEnvironment: vi
      .fn<Commands['__storycap_readRepeatEnvironment']>()
      .mockResolvedValue({ repeat: undefined, cpuSlowdown: undefined }),
    __storycap_prepareRepeat: vi
      .fn<Commands['__storycap_prepareRepeat']>()
      .mockImplementation(async (_context, count) =>
        Array.from({ length: count }, (_, i) => `/d/capture-0${i + 1}.png`),
      ),
    __storycap_writeRepeatReport: vi
      .fn<Commands['__storycap_writeRepeatReport']>()
      .mockResolvedValue(['/d/report.md', '/d/report.json']),
    __storycap_warn: vi
      .fn<Commands['__storycap_warn']>()
      .mockResolvedValue(undefined),
    __storycap_resetPointer: vi
      .fn<Commands['__storycap_resetPointer']>()
      .mockResolvedValue(undefined),
  },
  cdp: (() => ({ send })) as unknown as typeof cdp,
  server: { config: { hookTimeout: 30_000 }, browser: 'chromium' },
}));

const comparison: FrameComparison = {
  sizes: [],
  regions: [
    {
      x: 16,
      y: 96,
      width: 48,
      height: 16,
      elements: [{ selector: '#clock' }],
    },
  ],
  regionCount: 1,
  elementsComplete: true,
};

vi.mock('@storycap-testrun/internal', async (importOriginal) => ({
  ...(await importOriginal<typeof Internal>()),
  inspectPage: vi.fn<(request: InspectPageRequest) => Promise<unknown>>(
    async (request) => {
      if (request.type === 'text') {
        return [{ selector: '#clock', text: document.title }];
      }
      return comparison;
    },
  ),
}));

const story: BrowserScreenshotContext = {
  id: 'clock--default',
  name: 'Default',
  file: 'Clock.stories.jsx',
  displayName: 'Default',
  testName: '',
};

/**
 * An adapter whose takes return the next image of `images`, and whose page
 * text is the image, as a clock in the story would be
 */
const createFakeAdapter = (images: string[]) => {
  let taken = 0;
  const adapter: ScreenshotAdapter<
    BrowserPage,
    object,
    BrowserScreenshotContext
  > = {
    createContext: () => story,
    getParameters: () => ({}),
    resolveFilepath: async () => '/out/should-not-be-used.png',
    createHash: async (data: string) => data,
    getDefaultStabilityTimeout: () => ({ timeout: 1000, basis: 'test' }),
    waitForStable: async () => {},
    takeScreenshot: async () => images[taken] ?? '',
    moveScreenshot: async () => {},
    createAnimationsHook: () => ({}),
    createRemovalHook: () => ({}),
    createMaskingHook: () => ({}),
  };
  const takeScreenshot = vi.fn<typeof adapter.takeScreenshot>(
    adapter.takeScreenshot,
  );
  return {
    // A render moves the story to its next image.
    rerender: vi.fn<() => Promise<void>>(async () => {
      taken += 1;
      document.title = images[taken] ?? '';
    }),
    takeScreenshot,
    createAdapter: () => ({ ...adapter, takeScreenshot }),
    start: () => {
      document.title = images[0] ?? '';
    },
  };
};

const run = async (
  images: string[],
  settings: { count: number; cpuSlowdown: number },
  overrides: Partial<Parameters<typeof repeatScreenshot<object>>[0]> = {},
) => {
  const fake = createFakeAdapter(images);
  fake.start();
  await repeatScreenshot({
    page: {} as BrowserPage,
    context: {},
    options: { flakiness: { retake: { enabled: false } } },
    settings,
    createAdapter: fake.createAdapter,
    rerender: fake.rerender,
    getStabilityTimeout: (left) => ({ timeout: left, basis: 'left' }),
    startedAt: performance.now(),
    ...overrides,
  });
  return fake;
};

describe('repeatScreenshot', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('renders the story again before each capture after the first, and passes when the captures are identical', async () => {
    const { commands } = await import('vitest/browser');

    const fake = await run(['a', 'a', 'a'], { count: 3, cpuSlowdown: 1 });

    expect(fake.rerender).toHaveBeenCalledTimes(2);
    expect(fake.takeScreenshot.mock.calls.map(([, path]) => path)).toEqual([
      expect.stringMatching(/^\/d\/\.storycap-[a-z0-9]+\.tmp$/),
      expect.stringMatching(/^\/d\/\.storycap-[a-z0-9]+\.tmp$/),
      expect.stringMatching(/^\/d\/\.storycap-[a-z0-9]+\.tmp$/),
    ]);
    expect(commands.__storycap_resetPointer).toHaveBeenCalledTimes(3);
    expect(commands.__storycap_warn).toHaveBeenCalledWith(
      '[storycap-testrun] Repeated capture of story "Default" (clock--default): all 3 captures are identical (no CPU slowdown). Captures and report: "/d/report.md"',
    );
    const [, files] = vi.mocked(commands.__storycap_writeRepeatReport).mock
      .calls[0]!;
    expect(JSON.parse(files[1]!.content)).toMatchObject({
      captures: ['/d/capture-01.png', '/d/capture-02.png', '/d/capture-03.png'],
      images: [{ captures: [1, 2, 3], comparison: null }],
      texts: [],
      stopped: null,
    });
  });

  test('fails with the distinct images, where they differ and the text that changed', async () => {
    await expect(
      run(['12:01', '12:02', '12:01'], { count: 3, cpuSlowdown: 1 }),
    ).rejects.toThrow(
      new RepeatCaptureError(
        'Repeated capture of story "Default" (clock--default) found 2 distinct images in 3 captures (no CPU slowdown); image 1 in captures 1, 3, image 2 in capture 2; image 2 differs from image 1 in 1 region: 48×16 at (16, 96) on `#clock`; text that differs between captures: `#clock` "12:01" in captures 1, 3, "12:02" in capture 2. Captures and the full report: "/d/report.md"',
      ),
    );
  });

  test('bounds the comparison by what is left of the hookTimeout, and records a cut-short lookup', async () => {
    const { commands } = await import('vitest/browser');
    const { inspectPage } = await import('@storycap-testrun/internal');
    vi.mocked(inspectPage).mockImplementation(async (request) =>
      request.type === 'text'
        ? [{ selector: '#clock', text: document.title }]
        : { ...comparison, elementsComplete: false },
    );

    await expect(
      run(['12:01', '12:02'], { count: 2, cpuSlowdown: 1 }),
    ).rejects.toThrow(RepeatCaptureError);

    const compare = vi
      .mocked(inspectPage)
      .mock.calls.map(([request]) => request)
      .find((request) => request.type === 'compare');
    expect(compare).toMatchObject({ budget: 5000 });
    const [, files] = vi.mocked(commands.__storycap_writeRepeatReport).mock
      .calls[0]!;
    expect(JSON.parse(files[1]!.content).errors).toEqual([
      'Elements at the regions where capture 2 differs from image 1: not looked up in every region, since the comparison ran out of time',
    ]);
    vi.mocked(inspectPage).mockImplementation(async (request) =>
      request.type === 'text'
        ? [{ selector: '#clock', text: document.title }]
        : comparison,
    );
  });

  test('slows the CPU for every render, the first included, and turns it off afterwards', async () => {
    const { commands } = await import('vitest/browser');

    const fake = await run(['a', 'a', 'a'], { count: 2, cpuSlowdown: 4 });

    expect(fake.rerender).toHaveBeenCalledTimes(2);
    expect(send.mock.calls).toEqual([
      ['Emulation.setCPUThrottlingRate', { rate: 4 }],
      ['Emulation.setCPUThrottlingRate', { rate: 1 }],
    ]);
    expect(commands.__storycap_warn).toHaveBeenCalledWith(
      expect.stringContaining('(CPU slowdown 4×)'),
    );
  });

  test('turns the slowdown off when a capture fails', async () => {
    const fake = createFakeAdapter(['a']);
    const failing = () => ({
      ...fake.createAdapter(),
      takeScreenshot: async () => {
        throw new Error('take failed');
      },
    });

    await expect(
      repeatScreenshot({
        page: {} as BrowserPage,
        context: {},
        options: {},
        settings: { count: 2, cpuSlowdown: 4 },
        createAdapter: failing,
        rerender: fake.rerender,
        getStabilityTimeout: (left) => ({ timeout: left, basis: 'left' }),
        startedAt: performance.now(),
      }),
    ).rejects.toThrow(
      'take failed\nThis was capture 1 of 2 of the repeated capture (STORYCAP_REPEAT).',
    );
    expect(send).toHaveBeenLastCalledWith('Emulation.setCPUThrottlingRate', {
      rate: 1,
    });
  });

  test('turns the slowdown off when the hook times out during a render, and leaves it alone after', async () => {
    const { commands } = await import('vitest/browser');
    const fake = createFakeAdapter(['a', 'a']);
    const controller = new AbortController();
    let finishRender: () => void = () => {};
    const rerender = vi.fn<() => Promise<void>>(
      () =>
        new Promise<void>((resolve) => {
          finishRender = resolve;
        }),
    );

    const repeat = repeatScreenshot({
      page: {} as BrowserPage,
      context: {},
      options: {},
      settings: { count: 2, cpuSlowdown: 4 },
      createAdapter: fake.createAdapter,
      rerender,
      getStabilityTimeout: (left) => ({ timeout: left, basis: 'left' }),
      startedAt: performance.now(),
      signal: controller.signal,
    });
    await vi.waitFor(() => {
      expect(rerender).toHaveBeenCalled();
    });
    controller.abort(new Error('Hook timed out'));

    await expect(repeat).rejects.toThrow('Hook timed out');
    expect(send.mock.calls).toEqual([
      ['Emulation.setCPUThrottlingRate', { rate: 4 }],
      ['Emulation.setCPUThrottlingRate', { rate: 1 }],
    ]);
    // The render the abort did not wait for ends while the next story runs.
    send.mockClear();
    finishRender();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(send).not.toHaveBeenCalled();
    expect(fake.takeScreenshot).not.toHaveBeenCalled();
    expect(commands.__storycap_writeRepeatReport).not.toHaveBeenCalled();
  });

  test("leaves Vitest's own error alone when the hook times out during a capture", async () => {
    const fake = createFakeAdapter(['a']);
    const controller = new AbortController();
    const timeout = new Error('Hook timed out in 30000ms.');

    const repeat = repeatScreenshot({
      page: {} as BrowserPage,
      context: {},
      options: {},
      settings: { count: 2, cpuSlowdown: 1 },
      createAdapter: () => ({
        ...fake.createAdapter(),
        // The capture rethrows the signal's reason once it aborts.
        waitForStable: async () => {
          controller.abort(timeout);
          throw timeout;
        },
      }),
      rerender: fake.rerender,
      getStabilityTimeout: (left) => ({ timeout: left, basis: 'left' }),
      startedAt: performance.now(),
      signal: controller.signal,
    });

    await expect(repeat).rejects.toBe(timeout);
    expect(timeout.message).toBe('Hook timed out in 30000ms.');
  });

  test('stops before a capture that would pass the hookTimeout, and fails', async () => {
    const { commands } = await import('vitest/browser');

    await expect(
      run(
        ['a', 'a', 'a'],
        { count: 3, cpuSlowdown: 1 },
        // Started long enough ago that only the first capture fits.
        { startedAt: performance.now() - 29_500 },
      ),
    ).rejects.toThrow(
      /stopped after 1 of 3 captures \(no CPU slowdown\): another capture would pass Vitest's `hookTimeout` of 30000 ms, since one capture took up to \d+ ms\. Ask for fewer captures with STORYCAP_REPEAT, or raise `hookTimeout` in the test config of the Vitest project that runs the stories; only 1 capture was taken, too few to compare\./,
    );
    expect(commands.__storycap_writeRepeatReport).toHaveBeenCalled();
  });

  test('fits the time limit of each capture into what is left of the hookTimeout', async () => {
    const getStabilityTimeout = vi.fn<
      (left: number) => { timeout: number; basis: string }
    >((left: number) => ({
      timeout: left,
      basis: 'left',
    }));

    await run(
      ['a', 'a'],
      { count: 2, cpuSlowdown: 1 },
      { startedAt: performance.now() - 10_000, getStabilityTimeout },
    );

    const [left] = getStabilityTimeout.mock.calls[0]!;
    expect(left).toBeLessThanOrEqual(20_000);
    expect(left).toBeGreaterThan(19_000);
  });

  test.each([
    ['', {}],
    [' with `flakiness.timeout` set', { flakiness: { timeout: 500 } }],
  ])(
    'keeps the time limit of a capture as read at its start, for the diagnostics of its failure%s',
    async (_, options) => {
      const fake = createFakeAdapter(['a']);
      const getStabilityTimeout = vi.fn<
        (left: number) => {
          timeout: number;
          basis: string;
          runnerTimeout: number;
        }
      >((left: number) => ({
        timeout: left,
        basis: 'left',
        runnerTimeout: left,
      }));
      const write = vi.fn<() => Promise<string[]>>(async () => [
        '/d/f/report.md',
      ]);
      let readBeforeWait = 0;

      await expect(
        repeatScreenshot({
          page: {} as BrowserPage,
          context: {},
          options,
          settings: { count: 2, cpuSlowdown: 1 },
          createAdapter: () => ({
            ...fake.createAdapter(),
            waitForStable: async () => {
              readBeforeWait = getStabilityTimeout.mock.calls.length;
              throw new MetricsTimeoutError('never settled');
            },
            diagnostics: {
              prepare: async () => true,
              inspectPage: async () => null,
              readMetrics: async () => null,
              getPendingRequests: () => null,
              encodeFrame: (data: string) => data,
              write,
            },
          }),
          rerender: fake.rerender,
          getStabilityTimeout,
          startedAt: performance.now(),
        }),
      ).rejects.toThrow(MetricsTimeoutError);

      expect(readBeforeWait).toBe(1);
      expect(getStabilityTimeout).toHaveBeenCalledTimes(1);
      expect(write).toHaveBeenCalled();
    },
  );

  test('records a capture not taken by its number, and counts only those taken', async () => {
    const { commands } = await import('vitest/browser');
    const fake = createFakeAdapter(['a', 'a', 'a']);
    fake.start();
    let created = 0;

    await repeatScreenshot({
      page: {} as BrowserPage,
      context: {},
      options: { flakiness: { retake: { enabled: false } } },
      settings: { count: 3, cpuSlowdown: 1 },
      // The first adapter reads the story; the third makes capture 2.
      createAdapter: () => {
        created += 1;
        const adapter = fake.createAdapter();
        return created === 3
          ? { ...adapter, getParameters: () => ({ skip: true }) }
          : adapter;
      },
      rerender: fake.rerender,
      getStabilityTimeout: (left) => ({ timeout: left, basis: 'left' }),
      startedAt: performance.now(),
    });

    const [, files] = vi.mocked(commands.__storycap_writeRepeatReport).mock
      .calls[0]!;
    expect(JSON.parse(files[1]!.content)).toMatchObject({
      captures: ['/d/capture-01.png', null, '/d/capture-03.png'],
      images: [{ captures: [1, 3], comparison: null }],
      errors: ['Capture 2 was not taken.'],
    });
    expect(commands.__storycap_warn).toHaveBeenCalledWith(
      '[storycap-testrun] Repeated capture of story "Default" (clock--default) did not take 1 capture of 3 (no CPU slowdown); the 2 captures taken are identical. Captures and the full report: "/d/report.md"',
    );
  });

  test.each([
    ['whose test failed', { hasFailed: () => true }],
    ['that is skipped', { getParameters: () => ({ skip: true }) }],
  ])(
    'does not render a story %s again under a slowdown',
    async (_, override) => {
      const { commands } = await import('vitest/browser');
      const fake = createFakeAdapter(['a']);
      const prepare = vi.fn<() => Promise<boolean>>(async () => false);

      await repeatScreenshot({
        page: {} as BrowserPage,
        context: {},
        options: {},
        settings: { count: 3, cpuSlowdown: 4 },
        createAdapter: () => ({
          ...fake.createAdapter(),
          ...override,
          diagnostics: {
            prepare,
            inspectPage: async () => null,
            readMetrics: async () => null,
            getPendingRequests: () => null,
            encodeFrame: (data: string) => data,
            write: async () => [],
          },
        }),
        rerender: fake.rerender,
        getStabilityTimeout: (left) => ({ timeout: left, basis: 'left' }),
        startedAt: performance.now(),
      });

      expect(fake.rerender).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
      expect(prepare).toHaveBeenCalled();
      // Captures of an earlier repeat of the story go too.
      expect(commands.__storycap_prepareRepeat).toHaveBeenCalled();
      expect(commands.__storycap_writeRepeatReport).not.toHaveBeenCalled();
      expect(commands.__storycap_warn).toHaveBeenCalledWith(
        expect.stringContaining('was not captured, as its test failed'),
      );
    },
  );

  test('leaves an invalid `skip` value under a slowdown to the capture, which rejects it', async () => {
    const fake = createFakeAdapter(['a']);

    await expect(
      repeatScreenshot({
        page: {} as BrowserPage,
        context: {},
        options: {},
        settings: { count: 3, cpuSlowdown: 4 },
        createAdapter: () => ({
          ...fake.createAdapter(),
          // An unchecked value, as a story's parameters can hold.
          getParameters: () => ({ skip: 'false' as unknown as boolean }),
        }),
        rerender: fake.rerender,
        getStabilityTimeout: (left) => ({ timeout: left, basis: 'left' }),
        startedAt: performance.now(),
      }),
    ).rejects.toThrow(TypeError);
    expect(fake.rerender).toHaveBeenCalledTimes(1);
  });

  test('does not repeat a story it does not capture', async () => {
    const { commands } = await import('vitest/browser');
    const fake = createFakeAdapter(['a']);

    await repeatScreenshot({
      page: {} as BrowserPage,
      context: {},
      options: {},
      settings: { count: 3, cpuSlowdown: 1 },
      createAdapter: () => ({
        ...fake.createAdapter(),
        getParameters: () => ({ skip: true }),
      }),
      rerender: fake.rerender,
      getStabilityTimeout: (left) => ({ timeout: left, basis: 'left' }),
      startedAt: performance.now(),
    });

    expect(fake.rerender).not.toHaveBeenCalled();
    expect(commands.__storycap_writeRepeatReport).not.toHaveBeenCalled();
    expect(commands.__storycap_warn).toHaveBeenCalledWith(
      '[storycap-testrun] story "Default" (clock--default) was not captured, as its test failed or its `screenshot.skip` parameter is set, so STORYCAP_REPEAT did not repeat it.',
    );
  });

  test('names what is missing when the test context cannot render the story again', async () => {
    await expect(
      run(['a'], { count: 2, cpuSlowdown: 1 }, { rerender: undefined }),
    ).rejects.toThrow(
      'Cannot capture story "Default" (clock--default) repeatedly: its test context has no `story.run()` to render it again. STORYCAP_REPEAT needs the `@storybook/addon-vitest` of Storybook 9 or later.',
    );
  });

  test('names the capture whose render failed', async () => {
    await expect(
      run(
        ['a'],
        { count: 2, cpuSlowdown: 1 },
        {
          rerender: async () => {
            throw new Error('play threw');
          },
        },
      ),
    ).rejects.toThrow(
      'Could not render story "Default" (clock--default) again for capture 2 of 2 (STORYCAP_REPEAT): play threw',
    );
  });
});

describe('readRepeatSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('reads the count and the slowdown', async () => {
    const { commands } = await import('vitest/browser');
    vi.mocked(commands.__storycap_readRepeatEnvironment).mockResolvedValueOnce({
      repeat: 'true',
      cpuSlowdown: '4',
    });

    await expect(readRepeatSettings()).resolves.toEqual({
      count: 10,
      cpuSlowdown: 4,
    });
  });

  test('asks for no repeat, and warns of a slowdown that has no effect', async () => {
    const { commands } = await import('vitest/browser');
    vi.mocked(commands.__storycap_readRepeatEnvironment).mockResolvedValueOnce({
      repeat: undefined,
      cpuSlowdown: '4',
    });

    await expect(readRepeatSettings()).resolves.toBeNull();
    expect(commands.__storycap_warn).toHaveBeenCalledWith(
      '[storycap-testrun] STORYCAP_CPU_SLOWDOWN is set, but it slows the CPU only while STORYCAP_REPEAT captures a story repeatedly, so it has no effect in this run.',
    );
  });

  test('does not fail a run without a repeat on a slowdown value it would reject', async () => {
    const { commands } = await import('vitest/browser');
    vi.mocked(commands.__storycap_readRepeatEnvironment).mockResolvedValueOnce({
      repeat: undefined,
      cpuSlowdown: '4x',
    });

    await expect(readRepeatSettings()).resolves.toBeNull();
    expect(commands.__storycap_warn).toHaveBeenCalledTimes(1);
  });

  test('rejects that value when it repeats', async () => {
    const { commands } = await import('vitest/browser');
    vi.mocked(commands.__storycap_readRepeatEnvironment).mockResolvedValueOnce({
      repeat: '3',
      cpuSlowdown: '4x',
    });

    await expect(readRepeatSettings()).rejects.toThrow(
      'STORYCAP_CPU_SLOWDOWN="4x" is not a slowdown factor.',
    );
  });
});
