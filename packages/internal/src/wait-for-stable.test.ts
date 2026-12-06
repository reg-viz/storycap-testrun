import { describe, test, expect, vi } from 'vitest';
import { MetricsTimeoutError } from './error';
import type { CDPSession } from './wait-for-stable';
import {
  MIN_STABLE_METRICS_RETRIES,
  trackRequests,
  waitForStableMetrics,
  waitForStableRequestsAndMetrics,
} from './wait-for-stable';

type GetMetrics = () => Promise<{
  metrics: Array<{ name: string; value: number }>;
}>;

const createStaticSession = () => {
  const getMetrics = vi.fn<GetMetrics>(() =>
    Promise.resolve({
      metrics: [
        { name: 'Nodes', value: 42 },
        { name: 'RecalcStyleCount', value: 7 },
        { name: 'LayoutCount', value: 3 },
      ],
    }),
  );
  const session = {
    send: (method: string) =>
      method === 'Performance.getMetrics'
        ? getMetrics()
        : Promise.resolve(undefined),
  } as CDPSession;
  return { session, getMetrics };
};

describe('waitForStableMetrics', () => {
  test('should confirm a static page with exactly MIN_STABLE_METRICS_RETRIES readings', async () => {
    const { session, getMetrics } = createStaticSession();

    await waitForStableMetrics(session, MIN_STABLE_METRICS_RETRIES, 'story');

    expect(MIN_STABLE_METRICS_RETRIES).toBe(10);
    expect(getMetrics).toHaveBeenCalledTimes(MIN_STABLE_METRICS_RETRIES);
  });

  test('should accept a fractional count that rounds up to the minimum', async () => {
    const { session, getMetrics } = createStaticSession();

    await waitForStableMetrics(
      session,
      MIN_STABLE_METRICS_RETRIES - 0.5,
      'story',
    );

    expect(getMetrics).toHaveBeenCalledTimes(MIN_STABLE_METRICS_RETRIES);
  });

  test('should time out on a page that keeps changing', async () => {
    let nodes = 0;
    const session = {
      send: (method: string) =>
        method === 'Performance.getMetrics'
          ? Promise.resolve({ metrics: [{ name: 'Nodes', value: nodes++ }] })
          : Promise.resolve(undefined),
    } as CDPSession;

    await expect(
      waitForStableMetrics(session, MIN_STABLE_METRICS_RETRIES, 'story'),
    ).rejects.toThrow(MetricsTimeoutError);
  });

  test('should stop polling once the signal aborts', async () => {
    const controller = new AbortController();
    const reason = new Error('aborted');
    let nodes = 0;
    const getMetrics = vi.fn<GetMetrics>(() => {
      nodes++;
      if (nodes === 2) {
        controller.abort(reason);
      }
      return Promise.resolve({ metrics: [{ name: 'Nodes', value: nodes }] });
    });
    const session = {
      send: (method: string) =>
        method === 'Performance.getMetrics'
          ? getMetrics()
          : Promise.resolve(undefined),
    } as CDPSession;

    await expect(
      waitForStableMetrics(session, 1000, 'story', controller.signal),
    ).rejects.toBe(reason);

    expect(getMetrics).toHaveBeenCalledTimes(2);
  });

  test.each([
    {
      retries: MIN_STABLE_METRICS_RETRIES - 1,
      message:
        '`flakiness.metrics.retries` must be 10 or more, got 9. Metrics monitoring needs 10 readings to confirm that even a static page is stable. To skip metrics monitoring, set `flakiness.metrics.enabled` to `false`.',
    },
    {
      retries: 0,
      message: '`flakiness.metrics.retries` must be 10 or more, got 0.',
    },
    {
      retries: Number.NaN,
      message: '`flakiness.metrics.retries` must be 10 or more, got NaN.',
    },
  ])(
    'should reject $retries retries before reading any metric',
    async ({ retries, message }) => {
      const { session, getMetrics } = createStaticSession();

      const result = waitForStableMetrics(session, retries, 'story');
      await expect(result).rejects.toThrow(RangeError);
      await expect(result).rejects.toThrow(message);

      expect(getMetrics).not.toHaveBeenCalled();
    },
  );
});

type Listener = (event: unknown) => void;
type Warn = (message: string) => void;

const createNetworkSession = ({
  enable = () => Promise.resolve(undefined),
}: { enable?: () => Promise<unknown> } = {}) => {
  const listeners = new Map<string, Set<Listener>>();
  const send = vi.fn<(method: string) => Promise<unknown>>((method) =>
    method === 'Network.enable' ? enable() : Promise.resolve(undefined),
  );
  const session = {
    send,
    on: (event: string, listener: Listener) => {
      const set = listeners.get(event) ?? new Set();
      set.add(listener);
      listeners.set(event, set);
    },
    off: (event: string, listener: Listener) => {
      listeners.get(event)?.delete(listener);
    },
  } as unknown as CDPSession;
  const emit = (event: string, payload: unknown) => {
    for (const listener of listeners.get(event) ?? []) {
      listener(payload);
    }
  };
  return {
    session,
    send,
    listenerCount: () =>
      [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
    start: (requestId: string, type: string | undefined) => {
      emit('Network.requestWillBeSent', {
        requestId,
        type,
        request: { url: `https://example.test/${requestId}` },
      });
    },
    finish: (requestId: string) => {
      emit('Network.loadingFinished', { requestId });
    },
    fail: (requestId: string) => {
      emit('Network.loadingFailed', { requestId });
    },
  };
};

const track = async (session: CDPSession) => {
  const tracker = await trackRequests(session, vi.fn<Warn>());
  if (tracker == null) {
    throw new Error('expected a tracker');
  }
  return tracker;
};

describe('trackRequests', () => {
  test.each(['Script', 'Stylesheet', 'Image', 'Font'])(
    'should hold the capture for a pending %s request until it finishes',
    async (type) => {
      const network = createNetworkSession();
      const tracker = await track(network.session);

      network.start('1', type);
      // A quiet period of 0 has already passed, and resources still hold.
      expect(tracker.getBlockingRequests(0)).toEqual([
        'https://example.test/1',
      ]);

      network.finish('1');
      expect(tracker.getBlockingRequests(0)).toEqual([]);
    },
  );

  test.each(['Fetch', 'XHR'])(
    'should hold the capture for a pending %s request only until the network is quiet',
    async (type) => {
      const network = createNetworkSession();
      const tracker = await track(network.session);

      network.start('1', type);

      expect(tracker.getBlockingRequests(60_000)).toEqual([
        'https://example.test/1',
      ]);
      expect(tracker.getBlockingRequests(0)).toEqual([]);
    },
  );

  test.each([
    'EventSource',
    'WebSocket',
    'Media',
    'Document',
    'Other',
    undefined,
  ])('should not wait for a %s request', async (type) => {
    const network = createNetworkSession();
    const tracker = await track(network.session);

    network.start('1', type);

    expect(tracker.getBlockingRequests(60_000)).toEqual([]);
  });

  test('should end a request that fails', async () => {
    const network = createNetworkSession();
    const tracker = await track(network.session);

    network.start('1', 'Image');
    network.fail('1');

    expect(tracker.getBlockingRequests(0)).toEqual([]);
  });

  test('should restart the quiet period only on events of tracked requests', async () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    try {
      const network = createNetworkSession();
      const tracker = await track(network.session);
      network.start('fetch', 'Fetch');
      network.start('image', 'Image');
      vi.advanceTimersByTime(400);
      network.finish('image');
      vi.advanceTimersByTime(300);
      // Requests that started before tracking or are not waited for.
      network.finish('unknown');
      network.start('socket', 'WebSocket');
      vi.advanceTimersByTime(100);

      expect(tracker.getBlockingRequests(500)).toEqual([
        'https://example.test/fetch',
      ]);
      vi.advanceTimersByTime(100);
      expect(tracker.getBlockingRequests(500)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  test('should add listeners only after Network.enable resolves', async () => {
    let resolveEnable = () => {};
    const network = createNetworkSession({
      enable: () =>
        new Promise<void>((resolve) => {
          resolveEnable = resolve;
        }),
    });

    const tracking = trackRequests(network.session, vi.fn<Warn>());
    await Promise.resolve();
    expect(network.listenerCount()).toBe(0);

    resolveEnable();
    await tracking;
    expect(network.listenerCount()).toBe(3);
  });

  test('should warn and resolve to null when the browser refuses the Network domain', async () => {
    const network = createNetworkSession({
      enable: () => Promise.reject(new Error('CDP is disabled')),
    });
    const warn = vi.fn<Warn>();

    await expect(trackRequests(network.session, warn)).resolves.toBeNull();

    expect(warn).toHaveBeenCalledWith(
      '[storycap-testrun] Screenshots are taken without waiting for in-flight requests, because the browser refused the CDP Network domain: CDP is disabled',
    );
    expect(network.listenerCount()).toBe(0);
  });

  test('should remove its listeners and disable the Network domain on dispose', async () => {
    const network = createNetworkSession();
    const tracker = await track(network.session);

    await tracker.dispose();

    expect(network.listenerCount()).toBe(0);
    expect(network.send).toHaveBeenLastCalledWith('Network.disable');
  });

  test('should dispose only once', async () => {
    const network = createNetworkSession();
    const tracker = await track(network.session);

    await Promise.all([tracker.dispose(), tracker.dispose()]);

    expect(
      network.send.mock.calls.filter(
        ([method]) => method === 'Network.disable',
      ),
    ).toHaveLength(1);
  });

  test('should forget pending requests on clear', async () => {
    const network = createNetworkSession();
    const tracker = await track(network.session);
    network.start('1', 'Image');

    tracker.clear();

    expect(tracker.getBlockingRequests(0)).toEqual([]);
  });
});

describe('waitForStableRequestsAndMetrics', () => {
  const metrics = { enabled: true, retries: MIN_STABLE_METRICS_RETRIES };

  test('should check only the metrics without getBlockingRequests', async () => {
    const { session, getMetrics } = createStaticSession();
    const warn = vi.fn<Warn>();

    await waitForStableRequestsAndMetrics(session, {
      metrics,
      getBlockingRequests: null,
      timeout: 10_000,
      errorContextId: 'story',
      warn,
    });

    expect(getMetrics).toHaveBeenCalledTimes(MIN_STABLE_METRICS_RETRIES);
    expect(warn).not.toHaveBeenCalled();
  });

  test('should read the metrics only once no request holds the capture', async () => {
    const { session, getMetrics } = createStaticSession();
    let blocking = ['https://example.test/a.png'];
    const blockingWhenMetricsRead: string[][] = [];
    getMetrics.mockImplementation(() => {
      blockingWhenMetricsRead.push(blocking);
      return Promise.resolve({ metrics: [] });
    });
    setTimeout(() => {
      blocking = [];
    }, 50);

    await waitForStableRequestsAndMetrics(session, {
      metrics,
      getBlockingRequests: () => blocking,
      timeout: 10_000,
      errorContextId: 'story',
      warn: vi.fn<Warn>(),
    });

    expect(blockingWhenMetricsRead[0]).toEqual([]);
  });

  test('should check again when a request starts while the metrics settle', async () => {
    const { session, getMetrics } = createStaticSession();
    let blocking: string[] = [];
    getMetrics.mockImplementation(() => {
      // A response rendered something that starts another request.
      if (getMetrics.mock.calls.length === MIN_STABLE_METRICS_RETRIES - 1) {
        blocking = ['https://example.test/b.png'];
        setTimeout(() => {
          blocking = [];
        }, 50);
      }
      return Promise.resolve({ metrics: [] });
    });

    await waitForStableRequestsAndMetrics(session, {
      metrics,
      getBlockingRequests: () => blocking,
      timeout: 10_000,
      errorContextId: 'story',
      warn: vi.fn<Warn>(),
    });

    expect(getMetrics).toHaveBeenCalledTimes(MIN_STABLE_METRICS_RETRIES * 2);
  });

  test('should wait for requests without metrics when metrics are disabled', async () => {
    const { session, getMetrics } = createStaticSession();
    const getBlockingRequests = vi.fn<() => string[]>(() => []);

    await waitForStableRequestsAndMetrics(session, {
      metrics: { enabled: false, retries: 0 },
      getBlockingRequests,
      timeout: 10_000,
      errorContextId: 'story',
      warn: vi.fn<Warn>(),
    });

    expect(getBlockingRequests).toHaveBeenCalled();
    expect(getMetrics).not.toHaveBeenCalled();
  });

  test('should capture after the timeout and warn with the requests still in flight', async () => {
    const { session, getMetrics } = createStaticSession();
    const warn = vi.fn<Warn>();

    await waitForStableRequestsAndMetrics(session, {
      metrics,
      getBlockingRequests: () => [
        'https://example.test/a.png',
        'https://example.test/b.woff2',
      ],
      timeout: 50,
      errorContextId: 'story--id',
      warn,
    });

    expect(getMetrics).toHaveBeenCalledTimes(MIN_STABLE_METRICS_RETRIES);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      '[storycap-testrun] "story--id" was captured with 2 request(s) still in flight after `flakiness.network.timeout` (50 ms): https://example.test/a.png, https://example.test/b.woff2',
    );
  });

  test('should end at the timeout while the story freezes Date', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const { session } = createStaticSession();
      const warn = vi.fn<Warn>();

      await waitForStableRequestsAndMetrics(session, {
        metrics: { enabled: false, retries: 0 },
        getBlockingRequests: () => ['https://example.test/a.png'],
        timeout: 50,
        errorContextId: 'story',
        warn,
      });

      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  test('should reject a small metrics count before waiting for requests', async () => {
    const { session } = createStaticSession();
    const getBlockingRequests = vi.fn<() => string[]>(() => [
      'https://example.test/a.png',
    ]);

    await expect(
      waitForStableRequestsAndMetrics(session, {
        metrics: { enabled: true, retries: 5 },
        getBlockingRequests,
        timeout: 10_000,
        errorContextId: 'story',
        warn: vi.fn<Warn>(),
      }),
    ).rejects.toThrow(RangeError);
    expect(getBlockingRequests).not.toHaveBeenCalled();
  });

  test('should stop waiting for requests once the signal aborts', async () => {
    const { session, getMetrics } = createStaticSession();
    const controller = new AbortController();
    const reason = new Error('aborted');
    setTimeout(() => {
      controller.abort(reason);
    }, 30);

    await expect(
      waitForStableRequestsAndMetrics(session, {
        metrics,
        getBlockingRequests: () => ['https://example.test/a.png'],
        timeout: 10_000,
        errorContextId: 'story',
        signal: controller.signal,
        warn: vi.fn<Warn>(),
      }),
    ).rejects.toBe(reason);

    expect(getMetrics).not.toHaveBeenCalled();
  });
});
