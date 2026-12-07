import path from 'node:path';
import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest';
import type {
  CapturePageState,
  CaptureRecord,
  CaptureRecordsAdapter,
} from './capture-record';
import {
  buildCaptureRecord,
  inspectCapturePage,
  resolveCaptureRecordPath,
  stringifyCaptureRecord,
} from './capture-record';
import type { ScreenshotContext } from './context';
import { RetakeExceededError, StabilityTimeoutError } from './error';
import type { ScreenshotAdapter } from './screenshot';
import { createScreenshotFunction } from './screenshot';

const story: ScreenshotContext = { id: 'example--primary', name: 'Primary' };

const pageState: CapturePageState = {
  origin: 'http://localhost:63315',
  now: 5000,
  images: [
    {
      url: 'http://localhost:63315/b.png',
      complete: true,
      width: 10,
      height: 20,
    },
    {
      url: 'https://cdn.test/a.png',
      complete: false,
      width: 0,
      height: 0,
    },
    { url: 'data:image/png;base64,AAAA', complete: true, width: 0, height: 0 },
    {
      url: 'blob:http://localhost:63315/1234',
      complete: true,
      width: 1,
      height: 1,
    },
  ],
  fonts: [
    { family: 'Inter', style: 'normal', weight: '700', status: 'loading' },
    { family: 'Inter', style: 'normal', weight: '400', status: 'loaded' },
    { family: 'Arial', style: 'italic', weight: '400', status: 'error' },
  ],
  resources: [
    {
      url: 'http://localhost:63315/api/items',
      initiator: 'fetch',
      status: 200,
      start: 4000,
      end: 4100.4,
    },
    {
      url: 'http://localhost:63315/fonts/inter.woff2',
      initiator: 'css',
      status: 200,
      start: 3000,
      end: 3050,
    },
    {
      url: 'http://localhost:63315/node_modules/.vite/deps/react.js?v=1',
      initiator: 'other',
      status: 200,
      start: 100,
      end: 110,
    },
    {
      url: 'http://localhost:63315/b.png',
      initiator: 'img',
      status: 404,
      start: 4500,
      end: 4600,
    },
  ],
  resourcesCut: false,
  text: ['Hello', 'World'],
  textLineCount: 2,
};

const build = (overrides: Partial<Parameters<typeof buildCaptureRecord>[0]>) =>
  buildCaptureRecord({
    story,
    status: 'captured',
    error: null,
    captures: 2,
    page: pageState,
    pendingRequests: null,
    startedAt: Date.UTC(2026, 11, 7),
    duration: 1234.5,
    pageReadAt: 1000,
    waits: { stable: 700.2, delay: null, loadingResources: 1, captures: 99.6 },
    ...overrides,
  });

describe('inspectCapturePage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test('should clear the resource entries it read, so that the next record lists only what loaded later', () => {
    vi.stubGlobal('document', {
      body: { innerText: ' Hello \n\n  World  wide ' },
      images: [],
      fonts: [],
    });
    vi.stubGlobal('location', { origin: 'http://localhost:6006' });
    const clear = vi.spyOn(performance, 'clearResourceTimings');

    const state = inspectCapturePage();

    expect(state.text).toEqual(['Hello', 'World wide']);
    expect(state.origin).toBe('http://localhost:6006');
    expect(clear).toHaveBeenCalledTimes(1);
  });
});

describe('buildCaptureRecord', () => {
  test('should keep what stays the same between runs apart from the times', () => {
    expect(build({})).toEqual({
      story,
      status: 'captured',
      error: null,
      captures: 2,
      page: {
        images: [
          { url: '/b.png', state: 'loaded', width: 10, height: 20 },
          {
            url: 'https://cdn.test/a.png',
            state: 'loading',
            width: 0,
            height: 0,
          },
          {
            url: 'data:image/png;base64,… (26 characters)',
            state: 'broken',
            width: 0,
            height: 0,
          },
          { url: 'blob:', state: 'loaded', width: 1, height: 1 },
        ],
        fonts: [
          { family: 'Arial', style: 'italic', weight: '400', status: 'error' },
          { family: 'Inter', style: 'normal', weight: '400', status: 'loaded' },
          {
            family: 'Inter',
            style: 'normal',
            weight: '700',
            status: 'loading',
          },
        ],
        requests: [
          { url: '/api/items', kind: 'fetch', state: 'finished', status: 200 },
          { url: '/b.png', kind: 'image', state: 'finished', status: 404 },
          {
            url: '/fonts/inter.woff2',
            kind: 'font',
            state: 'finished',
            status: 200,
          },
        ],
        requestsCut: false,
        text: ['Hello', 'World'],
        textLineCount: 2,
      },
      run: {
        startedAt: '2026-12-07T00:00:00.000Z',
        duration: 1235,
        waits: { stable: 700, delay: null, loadingResources: 1, captures: 100 },
        requests: [
          // Read 4000 ms after the call, 1000 ms after the request started.
          { url: '/api/items', start: 0, duration: 100 },
          { url: '/b.png', start: 500, duration: 100 },
          { url: '/fonts/inter.woff2', start: -1000, duration: 50 },
        ],
        error: null,
      },
    });
  });

  test('should keep the stable part key order fixed and the run part last', () => {
    const record = build({});
    expect(Object.keys(record)).toEqual([
      'story',
      'status',
      'error',
      'captures',
      'page',
      'run',
    ]);
    expect(stringifyCaptureRecord(record)).toMatch(/^{\n {2}"story": {/);
    expect(stringifyCaptureRecord(record).endsWith('}\n')).toBe(true);
  });

  test('should list a request still in flight when the wait ended once, as finished if it finished by the record', () => {
    const record = build({
      pendingRequests: [
        'http://localhost:63315/api/items',
        'http://localhost:63315/api/slow',
        'http://localhost:63315/src/slow.tsx?t=1',
      ],
    });
    expect(record.page?.requests).toEqual([
      { url: '/api/items', kind: 'fetch', state: 'finished', status: 200 },
      { url: '/api/slow', kind: 'other', state: 'inFlight', status: 0 },
      { url: '/b.png', kind: 'image', state: 'finished', status: 404 },
      {
        url: '/fonts/inter.woff2',
        kind: 'font',
        state: 'finished',
        status: 200,
      },
    ]);
  });

  test('should drop query values and fragments, which may hold a key or change on every run', () => {
    const record = build({
      page: {
        ...pageState,
        images: [
          {
            url: 'https://cdn.test/a.png?X-Amz-Signature=secret&v=1#top',
            complete: true,
            width: 1,
            height: 1,
          },
        ],
        resources: [
          {
            url: 'http://localhost:63315/api?api_key=secret&&flag',
            initiator: 'fetch',
            status: 200,
            start: 4000,
            end: 4100,
          },
        ],
      },
      pendingRequests: ['http://localhost:63315/api?api_key=secret&&flag'],
    });

    expect(record.page?.images[0]?.url).toBe(
      'https://cdn.test/a.png?X-Amz-Signature=…&v=…',
    );
    expect(record.page?.requests).toEqual([
      {
        url: '/api?api_key=…&…',
        kind: 'fetch',
        state: 'finished',
        status: 200,
      },
    ]);
    expect(JSON.stringify(record)).not.toContain('secret');
  });

  test('should drop a query part that is a value without a name, and a user name and password', () => {
    const record = build({
      page: {
        ...pageState,
        images: [
          {
            url: 'https://user:secret@cdn.test/a.png?1733600000',
            complete: true,
            width: 1,
            height: 1,
          },
          {
            url: 'https://cdn.test/b.png?c2VjcmV0+dG9rZW4/&sk_live_secret&c2VjcmV0=&size=2',
            complete: true,
            width: 1,
            height: 1,
          },
        ],
        resources: [],
      },
    });

    expect(record.page?.images.map((image) => image.url)).toEqual([
      'https://cdn.test/a.png?…',
      'https://cdn.test/b.png?…&…&…&size=…',
    ]);
    expect(JSON.stringify(record)).not.toContain('secret');
    expect(JSON.stringify(record)).not.toContain('c2Vj');
  });

  test('should drop query values and credentials from the URLs the error message quotes', () => {
    const record = build({
      status: 'failed',
      error: new StabilityTimeoutError(
        'Still loading when the limit passed: https://s3.test/a.png?X-Amz-Signature=secret, https://user:secret@cdn.test/b.png.',
      ),
    });

    expect(record.run.error).toBe(
      'Still loading when the limit passed: https://s3.test/a.png?X-Amz-Signature=…, https://cdn.test/b.png.',
    );
  });

  test.each([
    [
      'still loading: https://api.test/items?page[size]=10&api_key=secret',
      'still loading: https://api.test/items?page[size]=…&api_key=…',
    ],
    [
      'in flight (https://api.test/q?q=(x)&token=secret)',
      'in flight (https://api.test/q?q=…&token=…)',
    ],
    ['see https://u:p(secret@host.test/x', 'see https://host.test/x'],
    [
      'http://[::1]:6006/a.png?token=secret failed',
      'http://[::1]:6006/a.png?token=… failed',
    ],
    ['https://cdn.test/a.png?c2VjcmV0cw==', 'https://cdn.test/a.png?…'],
    [
      "loading 'https://s3.test/O'Brien.jpg?X-Amz-Signature=secret'",
      "loading 'https://s3.test/O'Brien.jpg?X-Amz-Signature=…'",
    ],
    [
      'loading `https://s3.test/a.jpg?X-Amz-Signature=secret`',
      'loading `https://s3.test/a.jpg?X-Amz-Signature=…`',
    ],
  ])('should drop the secret from %o', (message, expected) => {
    const record = build({ status: 'failed', error: new Error(message) });
    expect(record.run.error).toBe(expected);
  });

  test('should name the error in the stable part and keep its message in the run part', () => {
    const record = build({
      status: 'failed',
      error: new StabilityTimeoutError('did not settle within 100 ms'),
      page: null,
      captures: 0,
    });
    expect(record.error).toBe('StabilityTimeoutError');
    expect(record.page).toBeNull();
    expect(record.run.error).toBe('did not settle within 100 ms');
    expect(record.run.requests).toEqual([]);
  });
});

describe('resolveCaptureRecordPath', () => {
  test('should place a story under records with each segment safe for a file name', () => {
    expect(
      resolveCaptureRecordPath(
        '/diag',
        ['storybook (chromium)', 'a/b--c'],
        path.posix,
      ),
    ).toBe('/diag/records/storybook (chromium)/a_b--c.json');
  });

  test.each([
    ['COM1', 'COM1_.json'],
    ['nul.txt', 'nul_.txt.json'],
    ['lpt9--x', 'lpt9--x.json'],
    ['conout$', 'conout$_.json'],
    ['con ', 'con_ .json'],
    ['nul  .txt', 'nul_  .txt.json'],
  ])('should not name a file after the Windows device in %o', (id, name) => {
    expect(resolveCaptureRecordPath('/diag', [id], path.posix)).toBe(
      `/diag/records/${name}`,
    );
  });

  test.each([['..'], ['.'], [''], ['..', 'x']])(
    'should keep %o inside the records directory',
    (...segments) => {
      const file = resolveCaptureRecordPath('/diag', segments, path.posix);
      expect(file.startsWith('/diag/records/')).toBe(true);
    },
  );
});

describe('createScreenshotFunction capture records', () => {
  type MockPage = { id: string };
  type Adapter = ScreenshotAdapter<MockPage, object, ScreenshotContext>;
  type Records = CaptureRecordsAdapter<MockPage, ScreenshotContext>;

  const page = { id: 'page-1' };
  let adapter: Adapter;
  let records: { [K in keyof Records]: ReturnType<typeof vi.fn<Records[K]>> };
  let calls: string[];

  beforeEach(() => {
    calls = [];
    records = {
      prepare: vi.fn<Records['prepare']>().mockResolvedValue(true),
      inspectPage: vi
        .fn<Records['inspectPage']>()
        .mockImplementation(async () => {
          calls.push('inspect');
          return { ...pageState, resources: [] };
        }),
      getPendingRequests: vi
        .fn<Records['getPendingRequests']>()
        .mockReturnValue(null),
      write: vi.fn<Records['write']>().mockImplementation(async () => {
        calls.push('write');
        return '/diag/records/test-id.json';
      }),
    };
    adapter = {
      createContext: () => ({ id: 'test-id', name: 'test-name' }),
      getParameters: () => ({}),
      resolveFilepath: async () => '/test/screenshot.png',
      createHash: async () => 'stable-hash',
      waitForStable: async () => {},
      getDefaultStabilityTimeout: () => ({ timeout: 12_000, basis: 'test' }),
      takeScreenshot: async () => {
        calls.push('take');
        return 'screenshot-data';
      },
      createAnimationsHook: () => ({}),
      createRemovalHook: () => ({}),
      createMaskingHook: () => ({}),
      records,
    };
  });

  const written = (): CaptureRecord<ScreenshotContext> =>
    JSON.parse(records.write.mock.calls[0]![2]);

  test('should write the record of a captured story, reading the page right after the screenshot', async () => {
    await createScreenshotFunction(adapter)(
      page,
      {},
      {
        hooks: [
          {
            postCapture: async () => {
              calls.push('postCapture');
            },
          },
        ],
      },
    );

    expect(calls).toEqual(['take', 'take', 'inspect', 'postCapture', 'write']);
    const record = written();
    expect(record).toMatchObject({
      story: { id: 'test-id', name: 'test-name' },
      status: 'captured',
      error: null,
      captures: 2,
      page: { text: ['Hello', 'World'] },
    });
    expect(record.run.waits.stable).toEqual(expect.any(Number));
    expect(record.run.waits.captures).toEqual(expect.any(Number));
    expect(record.run.waits.delay).toBeNull();
  });

  test('should time the delay and count every retake', async () => {
    let take = 0;
    adapter.createHash = async () => `hash-${Math.min((take += 1), 3)}`;
    adapter.getParameters = () => ({ delay: 30 });

    await createScreenshotFunction(adapter)(
      page,
      {},
      {
        flakiness: { retake: { interval: 0 } },
      },
    );

    const record = written();
    expect(record.captures).toBe(4);
    expect(record.run.waits.delay).toBeGreaterThanOrEqual(25);
  });

  test('should time the wait for loading resources when it ends by itself', async () => {
    adapter.waitForLoadingResources = async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return [];
    };

    await createScreenshotFunction(adapter)(page, {});

    expect(written().run.waits.loadingResources).toBeGreaterThanOrEqual(25);
  });

  test('should read the page only within the time left before the runner timeout', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    adapter.getDefaultStabilityTimeout = () => ({
      timeout: 12_000,
      basis: 'test',
      runnerTimeout: 600,
    });
    records.inspectPage.mockImplementation(() => new Promise(() => {}));
    const startedAt = performance.now();

    await createScreenshotFunction(adapter)(page, {});

    // 600 ms less the 500 ms kept for the runner, not the usual 1000 ms
    expect(performance.now() - startedAt).toBeLessThan(500);
    expect(error).toHaveBeenCalledWith(
      'Failed to read the page of story "test-name" (test-id) for its capture record:',
      expect.objectContaining({
        message: expect.stringMatching(/^the page did not answer in \d+ ms$/),
      }),
    );
    expect(written().page).toBeNull();
    error.mockRestore();
  });

  test('should not read the page once the time before the runner timeout is used up', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    adapter.getDefaultStabilityTimeout = () => ({
      timeout: 12_000,
      basis: 'test',
      runnerTimeout: 400,
    });

    await createScreenshotFunction(adapter)(page, {});

    expect(calls).toEqual(['take', 'take', 'write']);
    expect(error).toHaveBeenCalledWith(
      `Did not read the page of story "test-name" (test-id) for its capture record: too little of the test runner's timeout was left.`,
    );
    expect(written()).toMatchObject({ status: 'captured', page: null });
    error.mockRestore();
  });

  test('should write the record of a failed capture with the error, reading the page after the failure', async () => {
    adapter.createHash = (() => {
      let take = 0;
      return async () => `hash-${(take += 1)}`;
    })();

    await expect(
      createScreenshotFunction(adapter)(
        page,
        {},
        {
          flakiness: { retake: { retries: 3, interval: 0 } },
        },
      ),
    ).rejects.toThrow(RetakeExceededError);

    expect(calls).toEqual(['take', 'take', 'take', 'inspect', 'write']);
    const record = written();
    expect(record).toMatchObject({
      status: 'failed',
      error: 'RetakeExceededError',
      captures: 3,
      page: { text: ['Hello', 'World'] },
    });
    expect(record.run.error).toContain('no two consecutive captures matched');
  });

  test('should write a record without the page for a skipped story', async () => {
    adapter.getParameters = () => ({ skip: true });

    await createScreenshotFunction(adapter)(page, {});

    expect(calls).toEqual(['write']);
    expect(written()).toMatchObject({
      status: 'skipped',
      captures: 0,
      page: null,
    });
  });

  test('should write the record of a story whose test failed before the capture', async () => {
    adapter.hasFailed = () => true;

    await createScreenshotFunction(adapter)(page, {});

    expect(calls).toEqual(['inspect', 'write']);
    expect(written()).toMatchObject({ status: 'testFailed', captures: 0 });
  });

  test('should not read the page when the signal aborts during the capture', async () => {
    const controller = new AbortController();
    adapter.getSignal = () => controller.signal;
    adapter.waitForStable = async () => {
      controller.abort(new Error('hook timed out'));
    };

    await expect(createScreenshotFunction(adapter)(page, {})).rejects.toThrow(
      'hook timed out',
    );

    expect(calls).toEqual(['write']);
    expect(written()).toMatchObject({ status: 'failed', page: null });
  });

  test('should not read the page of a story whose test failed when the signal aborts before the read', async () => {
    const controller = new AbortController();
    adapter.getSignal = () => controller.signal;
    adapter.hasFailed = () => true;
    records.prepare.mockImplementation(async () => {
      controller.abort(new Error('hook timed out'));
      return true;
    });

    await createScreenshotFunction(adapter)(page, {});

    expect(calls).toEqual(['write']);
    expect(written()).toMatchObject({ status: 'testFailed', page: null });
  });

  test('should read the page when the signal had aborted before the call, for an earlier failure', async () => {
    adapter.getSignal = () => AbortSignal.abort(new Error('earlier failure'));

    await createScreenshotFunction(adapter)(page, {}, { captureFailed: true });

    expect(calls).toEqual(['take', 'take', 'inspect', 'write']);
    expect(written()).toMatchObject({ status: 'captured' });
  });

  test('should not read the page of a captured story when the signal aborts before the read', async () => {
    const controller = new AbortController();
    adapter.getSignal = () => controller.signal;
    adapter.diagnostics = {
      prepare: async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
        controller.abort(new Error('hook timed out'));
        return true;
      },
      inspectPage: async () => {
        throw new Error('not called');
      },
      readMetrics: async () => null,
      getPendingRequests: () => null,
      encodeFrame: () => '',
      write: async () => [],
    };

    await expect(createScreenshotFunction(adapter)(page, {})).rejects.toThrow(
      'hook timed out',
    );

    expect(calls).not.toContain('inspect');
    expect(written()).toMatchObject({ page: null });
  });

  test('should write nothing and not read the page when records are off', async () => {
    records.prepare.mockResolvedValue(false);

    await createScreenshotFunction(adapter)(page, {});

    expect(calls).toEqual(['take', 'take']);
    expect(records.write).not.toHaveBeenCalled();
  });

  test('should not fail the story when the record cannot be written or the page cannot be read', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    records.inspectPage.mockRejectedValue(new Error('page gone'));
    records.write.mockRejectedValue(new Error('disk full'));

    await createScreenshotFunction(adapter)(page, {});

    expect(error).toHaveBeenCalledWith(
      'Failed to read the page of story "test-name" (test-id) for its capture record:',
      expect.objectContaining({ message: 'page gone' }),
    );
    expect(error).toHaveBeenCalledWith(
      'Failed to write the capture record of story "test-name" (test-id):',
      expect.objectContaining({ message: 'disk full' }),
    );
    expect(JSON.parse(records.write.mock.calls[0]![2]).page).toBeNull();
    error.mockRestore();
  });

  test('should time the wait for the page to settle when it fails', async () => {
    adapter.waitForStable = async (_page, _context, { signal }) => {
      await new Promise((_, reject) => {
        signal?.addEventListener('abort', () => {
          reject(signal.reason);
        });
      });
    };

    await expect(
      createScreenshotFunction(adapter)(
        page,
        {},
        { flakiness: { timeout: 20 } },
      ),
    ).rejects.toThrow(StabilityTimeoutError);

    const record = written();
    expect(record.error).toBe('StabilityTimeoutError');
    expect(record.run.waits.stable).toBeGreaterThanOrEqual(15);
    expect(record.captures).toBe(0);
  });
});
