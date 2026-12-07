import type * as Internal from '@storycap-testrun/internal';
import {
  MetricsTimeoutError,
  trackRequests,
  waitForStableRequestsAndMetrics,
  type RequestTracker,
  type WaitForStableOptions,
} from '@storycap-testrun/internal';
import type { Page } from 'playwright';
import { describe, test, expect, vi, beforeEach } from 'vitest';
import { waitForStable } from './wait-for-stable';

vi.mock('@storybook/test-runner', () => ({
  waitForPageReady: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

vi.mock('@storycap-testrun/internal', async (importOriginal) => ({
  ...(await importOriginal<typeof Internal>()),
  trackRequests: vi.fn<typeof trackRequests>(),
  waitForStableRequestsAndMetrics:
    vi.fn<typeof waitForStableRequestsAndMetrics>(),
}));

const createPage = (): Page =>
  ({
    context: () => ({
      browser: () => ({ browserType: () => ({ name: () => 'chromium' }) }),
      newCDPSession: async () => ({}),
    }),
  }) as unknown as Page;

const context = { id: 'button--primary', title: 'Button', name: 'Primary' };

const options = (signal?: AbortSignal): WaitForStableOptions => ({
  metrics: { enabled: true, retries: 1000 },
  network: {
    enabled: true,
    quietPeriod: 500,
    timeout: 10_000,
    minimumWait: true,
  },
  ...(signal != null && { signal }),
});

describe('waitForStable', () => {
  let clear: ReturnType<typeof vi.fn<RequestTracker['clear']>>;

  beforeEach(() => {
    vi.clearAllMocks();
    clear = vi.fn<RequestTracker['clear']>();
    vi.mocked(trackRequests).mockResolvedValue({
      getBlockingRequests: () => [],
      getPendingRequests: () => [],
      clear,
      dispose: async () => {},
    });
  });

  test('should clear the requests the story left once it settles', async () => {
    vi.mocked(waitForStableRequestsAndMetrics).mockResolvedValue(undefined);

    await waitForStable(createPage(), context, options());

    expect(clear).toHaveBeenCalledTimes(1);
  });

  test('should clear the requests when metrics never settle', async () => {
    vi.mocked(waitForStableRequestsAndMetrics).mockRejectedValue(
      new MetricsTimeoutError('timed out'),
    );

    await expect(
      waitForStable(createPage(), context, options()),
    ).rejects.toThrow(MetricsTimeoutError);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  test('should pass on the requests still in flight when the wait ends', async () => {
    vi.mocked(trackRequests).mockResolvedValue({
      getBlockingRequests: () => [],
      getPendingRequests: () => ['https://example.test/api'],
      clear,
      dispose: async () => {},
    });
    vi.mocked(waitForStableRequestsAndMetrics).mockRejectedValue(
      new MetricsTimeoutError('timed out'),
    );
    const recordPendingRequests = vi.fn<(requests: string[]) => void>();

    await expect(
      waitForStable(createPage(), context, options(), recordPendingRequests),
    ).rejects.toThrow(MetricsTimeoutError);
    expect(recordPendingRequests).toHaveBeenCalledWith([
      'https://example.test/api',
    ]);
  });

  test('should clear at the abort, not again when the wait ends later', async () => {
    let finish = () => {};
    vi.mocked(waitForStableRequestsAndMetrics).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const controller = new AbortController();

    const waiting = waitForStable(
      createPage(),
      context,
      options(controller.signal),
    );
    await vi.waitFor(() => {
      expect(waitForStableRequestsAndMetrics).toHaveBeenCalled();
    });
    expect(
      vi.mocked(waitForStableRequestsAndMetrics).mock.calls[0]?.[1].signal,
    ).toBe(controller.signal);

    controller.abort(new Error('time limit'));
    await vi.waitFor(() => {
      expect(clear).toHaveBeenCalledTimes(1);
    });

    // The next story on the page may own the tracker by now.
    finish();
    await waiting;
    expect(clear).toHaveBeenCalledTimes(1);
  });

  test('should clear a tracker created after the abort, and stop', async () => {
    const controller = new AbortController();
    vi.mocked(trackRequests).mockImplementation(async () => {
      controller.abort(new Error('time limit'));
      return {
        getBlockingRequests: () => [],
        getPendingRequests: () => [],
        clear,
        dispose: async () => {},
      };
    });

    await expect(
      waitForStable(createPage(), context, options(controller.signal)),
    ).rejects.toThrow('time limit');
    expect(clear).toHaveBeenCalledTimes(1);
    expect(waitForStableRequestsAndMetrics).not.toHaveBeenCalled();
  });
});
