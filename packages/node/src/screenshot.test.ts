import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import type * as NodePath from 'node:path';
import * as path from 'node:path';
import type { TestContext } from '@storybook/test-runner';
import { inspectPage } from '@storycap-testrun/internal';
import type { Page, ViewportSize } from 'playwright';
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import type { createAnimationsHook } from './hooks/animation';
import type { createMaskingHook } from './hooks/masking';
import type { createRemovalHook } from './hooks/removal';
import type { NodeScreenshotHook } from './hooks/types';
import {
  createNodeScreenshotAdapter,
  resolveDiagnosticsOptions,
} from './screenshot';
import type {
  readMetrics,
  waitForLoadingResources,
  waitForStable,
} from './wait-for-stable';

type SetupHook = NonNullable<NodeScreenshotHook['setup']>;
type MockHash = { update: (data: string) => MockHash; digest: () => string };

// Mock the dependencies
vi.mock('@storybook/test-runner', () => ({
  getStoryContext: vi
    .fn<() => Promise<{ parameters: Record<string, unknown> }>>()
    .mockResolvedValue({
      parameters: {
        screenshot: { delay: 200 },
      },
    }),
}));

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
  readMetrics: vi.fn<typeof readMetrics>().mockResolvedValue(null),
  waitForStable: vi.fn<typeof waitForStable>().mockResolvedValue(undefined),
  waitForLoadingResources: vi
    .fn<typeof waitForLoadingResources>()
    .mockResolvedValue([]),
}));

vi.mock('node:crypto', () => ({
  createHash: vi
    .fn<(algorithm: string) => MockHash>()
    .mockImplementation(() => ({
      update: vi.fn<MockHash['update']>().mockReturnThis(),
      digest: vi.fn<MockHash['digest']>().mockReturnValue('sha256hash'),
    })),
}));

// POSIX paths on every platform, so the expected paths hold on Windows too.
vi.mock('node:path', async (importOriginal) => {
  const { posix } = await importOriginal<typeof NodePath>();
  return { ...posix, join: vi.fn<typeof posix.join>(posix.join) };
});

describe('createNodeScreenshotAdapter', () => {
  let mockPage: Page;
  let mockContext: TestContext;
  let mockOutput: Required<{ dir: string; file: string }>;

  beforeEach(() => {
    vi.clearAllMocks();

    mockPage = {
      screenshot: vi
        .fn<Page['screenshot']>()
        .mockResolvedValue(Buffer.from('screenshot-data')),
    } as any;

    mockContext = {
      id: 'button--primary',
      title: 'Example/Button',
      name: 'Primary',
    } as any;

    mockOutput = {
      dir: '/screenshots',
      file: '[title]/[name].png',
    };
  });

  test('should check selector syntax in the page', async () => {
    // Stands in for the page's DOM, which rejects `[[[` as Chromium does.
    const document = {
      createDocumentFragment: () => ({
        querySelector: (selector: string) => {
          if (selector === '[[[') {
            throw new SyntaxError(`'${selector}' is not a valid selector.`);
          }
          return null;
        },
      }),
    };
    const page = {
      evaluate: vi
        .fn<(fn: (value: string) => boolean, arg: string) => Promise<boolean>>()
        .mockImplementation(async (fn, arg) => {
          vi.stubGlobal('document', document);
          try {
            return fn(arg);
          } finally {
            vi.unstubAllGlobals();
          }
        }),
    } as unknown as Page;
    const adapter = createNodeScreenshotAdapter(mockOutput);

    expect(await adapter.isValidSelector!(page, '.mask')).toBe(true);
    expect(await adapter.isValidSelector!(page, '[[[')).toBe(false);
  });

  test('should create context correctly', () => {
    const adapter = createNodeScreenshotAdapter(mockOutput);
    const context = adapter.createContext(mockContext);

    expect(context).toEqual({
      id: 'button--primary',
      title: 'Example/Button',
      name: 'Primary',
    });
  });

  test('should limit the wait for the page to settle below the test-runner timeout', () => {
    const adapter = createNodeScreenshotAdapter(mockOutput);

    expect(adapter.getDefaultStabilityTimeout()).toEqual({
      timeout: 12_000,
      basis:
        '80% of the 15000 ms default test timeout of @storybook/test-runner; if you raised `--testTimeout`, raise this too',
    });
  });

  test.each([
    { hasFailure: undefined, expected: false },
    { hasFailure: true, expected: true },
  ])(
    'should report a failure from the postVisit context (hasFailure: $hasFailure)',
    ({ hasFailure, expected }) => {
      const adapter = createNodeScreenshotAdapter(mockOutput);

      const failed = adapter.hasFailed?.({
        ...mockContext,
        ...(hasFailure != null && { hasFailure }),
      });

      expect(failed).toBe(expected);
    },
  );

  test('should get parameters from getStoryContext', async () => {
    const { getStoryContext } = await import('@storybook/test-runner');
    const adapter = createNodeScreenshotAdapter(mockOutput);

    const parameters = await adapter.getParameters(mockPage, mockContext);

    expect(getStoryContext).toHaveBeenCalledWith(mockPage, mockContext);
    expect(parameters).toEqual({ delay: 200 });
  });

  test('should read the story context once for the parameters and their keys', async () => {
    const { getStoryContext } = await import('@storybook/test-runner');
    vi.mocked(getStoryContext).mockClear();
    vi.mocked(getStoryContext).mockResolvedValueOnce({
      parameters: { screenShot: { skip: true }, docs: {} },
    } as any);
    const adapter = createNodeScreenshotAdapter(mockOutput);

    await expect(adapter.getParameters(mockPage, mockContext)).resolves.toEqual(
      {},
    );
    await expect(
      adapter.getParameterKeys?.(mockPage, mockContext),
    ).resolves.toEqual(['screenShot', 'docs']);
    expect(getStoryContext).toHaveBeenCalledTimes(1);
  });

  test('should return empty object when no screenshot parameters', async () => {
    const { getStoryContext } = await import('@storybook/test-runner');
    (getStoryContext as any).mockResolvedValueOnce({
      parameters: {},
    });

    const adapter = createNodeScreenshotAdapter(mockOutput);
    const parameters = await adapter.getParameters(mockPage, mockContext);

    expect(parameters).toEqual({});
  });

  test('should resolve filepath correctly', async () => {
    const path = await import('node:path');
    const adapter = createNodeScreenshotAdapter(mockOutput);
    const context = { id: 'test-id', title: 'Test/Title', name: 'test-name' };

    const filepath = await adapter.resolveFilepath(context);

    // resolveScreenshotFilename substitutes [title] with 'Test/Title' and [name] with 'test-name'
    expect(path.join).toHaveBeenCalledWith(
      '/screenshots',
      'Test/Title/test-name.png',
    );
    expect(filepath).toBe('/screenshots/Test/Title/test-name.png');
  });

  test('rejects a title whose `..` segments leave output.dir', async () => {
    const adapter = createNodeScreenshotAdapter(mockOutput);
    const context = {
      id: 'explore-title--primary',
      title: 'Explore/../../Esc/Title',
      name: 'Primary',
    };

    await expect(adapter.resolveFilepath(context)).rejects.toThrow(
      'Screenshot path "/Esc/Title/Primary.png" falls outside `output.dir` "/screenshots"',
    );
  });

  test('warns once when the resolved file name selects no image format', async () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const context = { id: 'test-id', title: 'Test', name: 'test-name' };
    const resolve = (file: string) =>
      createNodeScreenshotAdapter({
        dir: '/screenshots',
        file,
      }).resolveFilepath(context);

    try {
      await resolve('[name].JPG');
      await resolve('[name].webp');
      expect(consoleWarn).not.toHaveBeenCalled();

      await resolve('[name].gif');
      await resolve('[name]');
      expect(consoleWarn).toHaveBeenCalledTimes(1);
      expect(consoleWarn.mock.calls[0]![0]).toContain(
        '"/screenshots/test-name.gif"',
      );
    } finally {
      consoleWarn.mockRestore();
    }
  });

  test('should create hash using Node.js crypto', async () => {
    const crypto = await import('node:crypto');
    const adapter = createNodeScreenshotAdapter(mockOutput);
    const testData = Buffer.from('test-data');

    const hash = await adapter.createHash(testData);

    expect(crypto.createHash).toHaveBeenCalledWith('sha256');
    expect(hash).toBe('sha256hash');
  });

  test('should wait for stable using waitForStable', async () => {
    const { waitForStable } = await import('./wait-for-stable.js');
    const adapter = createNodeScreenshotAdapter(mockOutput);
    const context = { id: 'test-id', title: 'Test/Title', name: 'test-name' };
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
      mockPage,
      context,
      options,
      expect.any(Function),
    );
  });

  test('should take screenshot with correct options', async () => {
    const adapter = createNodeScreenshotAdapter(mockOutput);
    const filepath = '/test/screenshot.png';
    const options = {
      fullPage: true,
      omitBackground: false,
      scale: 'device' as const,
      type: 'png' as const,
      viewport: null,
    };

    const result = await adapter.takeScreenshot(mockPage, filepath, options);

    expect(mockPage.screenshot).toHaveBeenCalledWith({
      path: filepath,
      animations: 'disabled',
      caret: 'hide',
      fullPage: true,
      omitBackground: false,
      scale: 'device',
      type: 'png',
    });
    expect(result).toEqual(Buffer.from('screenshot-data'));
  });

  test('should take JPEG screenshot', async () => {
    const adapter = createNodeScreenshotAdapter(mockOutput);
    const filepath = '/test/screenshot.jpg';
    const options = {
      fullPage: false,
      omitBackground: true,
      scale: 'css' as const,
      type: 'jpeg' as const,
      viewport: null,
    };

    await adapter.takeScreenshot(mockPage, filepath, options);

    expect(mockPage.screenshot).toHaveBeenCalledWith({
      path: filepath,
      animations: 'disabled',
      caret: 'hide',
      fullPage: false,
      omitBackground: true,
      scale: 'css',
      type: 'jpeg',
    });
  });

  test('should return hook creation functions', async () => {
    const { createAnimationsHook } = await import('./hooks/animation.js');
    const { createRemovalHook } = await import('./hooks/removal.js');
    const { createMaskingHook } = await import('./hooks/masking.js');

    const adapter = createNodeScreenshotAdapter(mockOutput);

    expect(adapter.createAnimationsHook).toBe(createAnimationsHook);
    expect(adapter.createRemovalHook).toBe(createRemovalHook);
    expect(adapter.createMaskingHook).toBe(createMaskingHook);
  });

  test('should count the elements matching a selector in the page', async () => {
    const evaluate = vi
      .fn<(fn: unknown, arg: unknown) => Promise<number>>()
      .mockResolvedValue(2);
    const page = { evaluate } as unknown as Page;
    const adapter = createNodeScreenshotAdapter(mockOutput);

    await expect(adapter.countElements?.(page, '.a')).resolves.toBe(2);
    expect(evaluate).toHaveBeenCalledWith(expect.any(Function), '.a');

    // The function runs in the page, so give it a document to query.
    const querySelectorAll = vi
      .fn<(selector: string) => unknown[]>()
      .mockReturnValue([{}, {}, {}]);
    vi.stubGlobal('document', { querySelectorAll });
    try {
      const count = evaluate.mock.calls[0]![0] as (selector: string) => number;
      expect(count('.a')).toBe(3);
      expect(querySelectorAll).toHaveBeenCalledWith('.a');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('should print each warning once', () => {
    const consoleWarn = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
    const adapter = createNodeScreenshotAdapter(mockOutput);
    const warning = (message: string) => ({
      check: 'misspelledKey' as const,
      message,
      story: { id: 'a--b', title: 'A', name: 'B' },
    });

    try {
      void adapter.reportWarning?.(warning('node-warn: a'));
      void adapter.reportWarning?.(warning('node-warn: a'));
      void adapter.reportWarning?.(warning('node-warn: b'));

      expect(consoleWarn.mock.calls).toEqual([
        ['[storycap-testrun] node-warn: a\n'],
        ['[storycap-testrun] node-warn: b\n'],
      ]);
    } finally {
      consoleWarn.mockRestore();
    }
  });

  test('should read STORYCAP_STRICT from the process', () => {
    vi.stubEnv('STORYCAP_STRICT', '1');
    try {
      expect(
        createNodeScreenshotAdapter(mockOutput).readStrictEnvironment?.(),
      ).toBe('1');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test('should handle different output configurations', () => {
    const customOutput = {
      dir: '/custom/path',
      file: 'custom-[id].png',
    };

    const adapter = createNodeScreenshotAdapter(customOutput);

    // The adapter should store the output configuration for use in resolveFilepath
    expect(adapter).toBeDefined();
    expect(typeof adapter.resolveFilepath).toBe('function');
  });

  describe('viewport', () => {
    const context = { id: 'test-id', title: 'Test', name: 'test-name' };

    const createViewportPage = (initial: ViewportSize | null) => {
      let size = initial;
      const setViewportSize = vi
        .fn<Page['setViewportSize']>()
        .mockImplementation(async (next) => {
          size = next;
        });
      const page = {
        viewportSize: () => size,
        setViewportSize,
        evaluate: vi
          .fn<() => Promise<ViewportSize>>()
          .mockResolvedValue({ width: 1024, height: 768 }),
      } as unknown as Page;
      return { page, setViewportSize, size: () => size };
    };

    test('leaves the page alone without a per-story viewport', async () => {
      const { page, setViewportSize } = createViewportPage({
        width: 1280,
        height: 720,
      });
      const adapter = createNodeScreenshotAdapter(mockOutput);

      await adapter.prepareCapture!(page, context, null);
      await adapter.prepareCapture!(page, context, {});
      await adapter.cleanupCapture!(page, context);

      expect(setViewportSize).not.toHaveBeenCalled();
    });

    test('resizes to the per-story viewport and restores the previous size', async () => {
      const { page, setViewportSize, size } = createViewportPage({
        width: 1280,
        height: 720,
      });
      const adapter = createNodeScreenshotAdapter(mockOutput);

      await adapter.prepareCapture!(page, context, { width: 480 });
      expect(size()).toEqual({ width: 480, height: 720 });

      await adapter.cleanupCapture!(page, context);
      expect(size()).toEqual({ width: 1280, height: 720 });
      expect(setViewportSize).toHaveBeenCalledTimes(2);
    });

    test('skips the resize when the page already has the size', async () => {
      const { page, setViewportSize } = createViewportPage({
        width: 1280,
        height: 720,
      });
      const adapter = createNodeScreenshotAdapter(mockOutput);

      await adapter.prepareCapture!(page, context, { height: 720 });
      await adapter.cleanupCapture!(page, context);

      expect(setViewportSize).not.toHaveBeenCalled();
    });

    test('fills an omitted dimension from the window without viewport emulation, and keeps the size', async () => {
      const { page, size } = createViewportPage(null);
      const adapter = createNodeScreenshotAdapter(mockOutput);

      await adapter.prepareCapture!(page, context, { height: 1000 });
      expect(size()).toEqual({ width: 1024, height: 1000 });

      await adapter.cleanupCapture!(page, context);
      expect(size()).toEqual({ width: 1024, height: 1000 });
    });

    test('puts the previous size back when the resize fails', async () => {
      const { page, setViewportSize, size } = createViewportPage({
        width: 1280,
        height: 720,
      });
      const error = new Error('rejected');
      setViewportSize.mockImplementationOnce(async () => {
        throw error;
      });
      const adapter = createNodeScreenshotAdapter(mockOutput);

      await expect(
        adapter.prepareCapture!(page, context, { width: 480 }),
      ).rejects.toBe(error);
      expect(setViewportSize).toHaveBeenLastCalledWith({
        width: 1280,
        height: 720,
      });

      await adapter.cleanupCapture!(page, context);
      expect(setViewportSize).toHaveBeenCalledTimes(2);
      expect(size()).toEqual({ width: 1280, height: 720 });
    });
  });
});

describe('createNodeScreenshotAdapter failure diagnostics', () => {
  const output = { dir: '/screenshots', file: '[title]/[name].png' };
  const story = { id: 'button--primary', title: 'Button', name: 'Primary' };
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-node-diag-'));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  test('should record failures by default, under the default directory', () => {
    expect(resolveDiagnosticsOptions(undefined)).toEqual({
      dir: path.resolve('__storycap_diagnostics__'),
      failures: true,
      records: false,
    });
    expect(resolveDiagnosticsOptions({ dir: '', failures: false })).toEqual({
      dir: path.resolve('__storycap_diagnostics__'),
      failures: false,
      records: false,
    });
  });

  test('should not diagnose without the diagnostics option, or with failures off', async () => {
    expect(createNodeScreenshotAdapter(output).diagnostics).toBeUndefined();

    // Kept to compare the frames of a capture that matched after a retake,
    // without touching the diagnostics directory.
    const diagnostics = createNodeScreenshotAdapter(output, {
      dir,
      failures: false,
      records: false,
    }).diagnostics!;
    const storyDir = path.join(dir, 'failures', 'button--primary');
    await fs.mkdir(storyDir, { recursive: true });
    await fs.writeFile(path.join(storyDir, 'report.md'), '# earlier');

    await expect(diagnostics.prepare(story)).resolves.toBe(false);
    await expect(
      diagnostics.write({} as Page, story, [
        { name: 'report.md', content: '# report', encoding: 'utf8' },
      ]),
    ).rejects.toThrow('Failure diagnostics are turned off.');
    await expect(
      fs.readFile(path.join(storyDir, 'report.md'), 'utf8'),
    ).resolves.toBe('# earlier');
  });

  test('should write the files of a story under failures, and remove them when the story is captured again', async () => {
    const diagnostics = createNodeScreenshotAdapter(output, {
      dir,
      failures: true,
      records: false,
    }).diagnostics!;

    const paths = await diagnostics.write({} as Page, story, [
      { name: 'report.md', content: '# report', encoding: 'utf8' },
      {
        name: 'frame-1.png',
        content: diagnostics.encodeFrame(Buffer.from('png')),
        encoding: 'base64',
      },
    ]);

    const storyDir = path.join(dir, 'failures', 'button--primary');
    expect(paths).toEqual([
      path.join(storyDir, 'report.md'),
      path.join(storyDir, 'frame-1.png'),
    ]);
    await expect(fs.readFile(paths[1]!, 'utf8')).resolves.toBe('png');

    await expect(diagnostics.prepare(story)).resolves.toBe(true);
    await expect(fs.access(storyDir)).rejects.toThrow('ENOENT');
  });

  test('should run the page inspection in the page', async () => {
    const evaluate = vi
      .fn<(fn: unknown, arg: unknown) => Promise<null>>()
      .mockResolvedValue(null);
    const diagnostics = createNodeScreenshotAdapter(output, {
      dir,
      failures: true,
      records: false,
    }).diagnostics!;

    await diagnostics.inspectPage({ evaluate } as unknown as Page, {
      type: 'start',
    });

    expect(evaluate).toHaveBeenCalledWith(inspectPage, { type: 'start' });
  });

  test('should report the requests in flight when the last wait ended', async () => {
    const { waitForStable } = await import('./wait-for-stable.js');
    vi.mocked(waitForStable).mockImplementationOnce(
      async (_page, _context, _options, recordPendingRequests) => {
        recordPendingRequests?.(['https://example.test/api']);
      },
    );
    const adapter = createNodeScreenshotAdapter(output, {
      dir,
      failures: true,
      records: false,
    });
    expect(adapter.diagnostics!.getPendingRequests()).toBeNull();

    await adapter.waitForStable({} as Page, story, {
      metrics: { enabled: true, retries: 100 },
      network: {
        enabled: true,
        quietPeriod: 500,
        timeout: 10_000,
        minimumWait: true,
      },
    });

    expect(adapter.diagnostics!.getPendingRequests()).toEqual([
      'https://example.test/api',
    ]);
  });
});

describe('createNodeScreenshotAdapter capture records', () => {
  const output = { dir: '/screenshots', file: '[title]/[name].png' };
  const story = { id: 'button--primary', title: 'Button', name: 'Primary' };
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-node-records-'));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await fs.rm(dir, { recursive: true, force: true });
  });

  test.each([
    { option: undefined, env: undefined, expected: false },
    { option: true, env: undefined, expected: true },
    { option: false, env: '1', expected: true },
    { option: true, env: 'false', expected: false },
  ])(
    'should read records $option with STORYCAP_RECORDS=$env as $expected',
    ({ option, env, expected }) => {
      vi.stubEnv('STORYCAP_RECORDS', env);
      expect(
        resolveDiagnosticsOptions(
          option == null ? undefined : { records: option },
        ).records,
      ).toBe(expected);
    },
  );

  test('should not record without records on', () => {
    expect(
      createNodeScreenshotAdapter(output, {
        dir,
        failures: true,
        records: false,
      }).records,
    ).toBeUndefined();
  });

  test('should write one file per story under records, read the page in the page, and share the requests in flight', async () => {
    const records = createNodeScreenshotAdapter(output, {
      dir,
      failures: false,
      records: true,
    }).records!;

    const file = await records.write({} as Page, story, '{}\n');

    expect(file).toBe(path.join(dir, 'records', 'button--primary.json'));
    await expect(fs.readFile(file, 'utf8')).resolves.toBe('{}\n');
    await expect(records.prepare(story)).resolves.toBe(true);
    await expect(fs.access(file)).rejects.toThrow('ENOENT');
    expect(records.getPendingRequests()).toBeNull();

    const evaluate = vi
      .fn<(fn: unknown) => Promise<null>>()
      .mockResolvedValue(null);
    await records.inspectPage({ evaluate } as unknown as Page);
    const { extendResourceTimingBuffer, inspectCapturePage } =
      await import('@storycap-testrun/internal');
    expect(evaluate.mock.calls).toEqual([
      [extendResourceTimingBuffer],
      [inspectCapturePage],
    ]);
  });
});
