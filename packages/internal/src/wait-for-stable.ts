import { MetricsTimeoutError } from './error';
import { sleep } from './utility';

type RequestWillBeSentListener = (event: {
  requestId: string;
  type?: string;
  request: { url: string };
}) => void;

type LoadingSettledListener = (event: { requestId: string }) => void;

/**
 * Chrome DevTools Protocol session interface for performance metrics and
 * request monitoring
 */
export type CDPSession = {
  send(
    method: 'Performance.enable' | 'Network.enable' | 'Network.disable',
  ): Promise<unknown>;
  send(method: 'Performance.getMetrics'): Promise<{
    metrics: Array<{ name: string; value: number }>;
  }>;
  on(
    event: 'Network.requestWillBeSent',
    listener: RequestWillBeSentListener,
  ): unknown;
  on(
    event: 'Network.loadingFinished' | 'Network.loadingFailed',
    listener: LoadingSettledListener,
  ): unknown;
  off(
    event: 'Network.requestWillBeSent',
    listener: RequestWillBeSentListener,
  ): unknown;
  off(
    event: 'Network.loadingFinished' | 'Network.loadingFailed',
    listener: LoadingSettledListener,
  ): unknown;
};

const SAME_FRAME_THRESHOLD = 3;

/**
 * The page metrics the wait for the page to settle watches
 */
export const STABLE_METRIC_NAMES: readonly string[] = [
  'Nodes',
  'RecalcStyleCount',
  'LayoutCount',
];

/**
 * The fewest readings `waitForStableMetrics` needs to confirm stability, which
 * a page whose metrics never change reaches exactly: each metric is read only
 * once the ones before it are stable, and needs `SAME_FRAME_THRESHOLD` readings
 * plus one to compare against them.
 */
export const MIN_STABLE_METRICS_RETRIES: number =
  STABLE_METRIC_NAMES.length * SAME_FRAME_THRESHOLD + 1;

/**
 * Rejects a metrics retry count that can never confirm stability. Checked when
 * metrics monitoring starts rather than with the other options: adapters skip
 * it outside Chromium, where the value is never used. The loop runs
 * `Math.ceil(retries)` times, so 9.5 still works.
 */
const assertMetricsRetries = (retries: number): void => {
  if (!(Math.ceil(retries) >= MIN_STABLE_METRICS_RETRIES)) {
    throw new RangeError(
      `\`flakiness.metrics.retries\` must be ${MIN_STABLE_METRICS_RETRIES} or more, got ${retries}. Metrics monitoring needs ${MIN_STABLE_METRICS_RETRIES} readings to confirm that even a static page is stable. To skip metrics monitoring, set \`flakiness.metrics.enabled\` to \`false\`.`,
    );
  }
};

/**
 * Reads the page metrics by name
 */
export const readPageMetrics = async (
  session: CDPSession,
): Promise<Record<string, number>> => {
  await session.send('Performance.enable');
  const { metrics } = await session.send('Performance.getMetrics');
  return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
};

/**
 * Waits for page metrics to stabilize by monitoring DOM nodes, style recalculations, and layout counts.
 * Once `signal` aborts, it stops polling and rejects with the signal's reason.
 */
export const waitForStableMetrics = async (
  session: CDPSession,
  retries: number,
  errorContextId: string,
  signal?: AbortSignal,
): Promise<void> => {
  assertMetricsRetries(retries);

  await session.send('Performance.enable');

  const previous = new Map<string, number[]>();
  const check = (metrics: { name: string; value: number }[], name: string) => {
    const value = metrics.find((metric) => metric.name === name)?.value ?? 0;
    const entry = previous.get(name) ?? [];
    if (entry.length < SAME_FRAME_THRESHOLD) {
      previous.set(name, [...entry, value]);
      return false;
    }
    if (entry.every((v) => v === value)) {
      return true;
    }
    previous.set(name, [...entry.slice(1), value]);
    return false;
  };

  for (let i = 0; i < retries; i++) {
    signal?.throwIfAborted();
    const { metrics } = await session.send('Performance.getMetrics');
    if (STABLE_METRIC_NAMES.every((name) => check(metrics, name))) {
      return; // Stable
    }
    await sleep(16);
  }

  throw new MetricsTimeoutError(
    `Metric monitoring was performed ${retries} times, but stability could not be confirmed in "${errorContextId}".`,
  );
};

// Durations are read from `performance.now()`: in the browser package this
// runs in the story's window, where a story may freeze `Date` (mockdate),
// which would keep the quiet period and the timeout from ever passing.

// A request of these types changes what the page shows when it finishes, so
// it holds the capture until it finishes or the timeout passes.
const RESOURCE_REQUEST_TYPES = new Set([
  'Script',
  'Stylesheet',
  'Image',
  'Font',
]);

// A data request can be left pending on purpose, like the request of a story
// showing a loading state, so it holds the capture only until no request has
// started or finished for the quiet period. EventSource, WebSocket and media
// stay open, so they are not waited for at all.
const DATA_REQUEST_TYPES = new Set(['Fetch', 'XHR']);

/**
 * In-flight requests seen through the CDP Network domain. Chromium reports no
 * request that started before tracking did.
 */
export type RequestTracker = {
  /**
   * Returns the URLs of the requests that still hold the capture: every
   * pending resource request (script, stylesheet, image, font), and pending
   * fetch and XHR requests until none has started or finished for `quietPeriod`.
   */
  getBlockingRequests: (quietPeriod: number) => string[];
  /**
   * Returns the URLs of every request in flight, fetch and XHR included
   */
  getPendingRequests: () => string[];
  /**
   * Forgets the requests in flight, so that a request one story left pending
   * does not hold the capture of the next story on the same page
   */
  clear: () => void;
  /**
   * Removes the listeners and disables the Network domain. Calls after the
   * first do nothing.
   */
  dispose: () => Promise<void>;
};

/**
 * Starts tracking in-flight requests on `session`. When the browser refuses
 * the Network domain, it warns and resolves to `null`, and the capture goes
 * on without waiting for requests, as it did before this wait existed.
 */
export const trackRequests = async (
  session: CDPSession,
  warn: (message: string) => Promise<void> | void,
): Promise<RequestTracker | null> => {
  // Listeners go on after `Network.enable` resolves: with Vitest 5.0.2 and
  // 5.0.3, listeners added before the first command of a session can end up
  // on another session and receive nothing.
  try {
    await session.send('Network.enable');
  } catch (error) {
    await warn(
      `[storycap-testrun] Screenshots are taken without waiting for in-flight requests, because the browser refused the CDP Network domain: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
  const pending = new Map<string, { url: string; data: boolean }>();
  let lastEventAt = performance.now();
  let disposed = false;
  const start: RequestWillBeSentListener = ({ requestId, type, request }) => {
    const data = type != null && DATA_REQUEST_TYPES.has(type);
    if (data || (type != null && RESOURCE_REQUEST_TYPES.has(type))) {
      pending.set(requestId, { url: request.url, data });
      lastEventAt = performance.now();
    }
  };
  const settle: LoadingSettledListener = ({ requestId }) => {
    if (pending.delete(requestId)) {
      lastEventAt = performance.now();
    }
  };
  session.on('Network.requestWillBeSent', start);
  session.on('Network.loadingFinished', settle);
  session.on('Network.loadingFailed', settle);

  return {
    getBlockingRequests: (quietPeriod) => {
      const quiet = performance.now() - lastEventAt >= quietPeriod;
      return [...pending.values()]
        .filter(({ data }) => !data || !quiet)
        .map(({ url }) => url);
    },
    getPendingRequests: () => [...pending.values()].map(({ url }) => url),
    clear: () => {
      pending.clear();
    },
    dispose: async () => {
      if (disposed) {
        return;
      }
      disposed = true;
      session.off('Network.requestWillBeSent', start);
      session.off('Network.loadingFinished', settle);
      session.off('Network.loadingFailed', settle);
      await session.send('Network.disable');
    },
  };
};

/**
 * Waits until nothing `getBlockingRequests` returns is in flight and the page
 * metrics are stable at the same time (Chromium only). A response often
 * renders something that starts another request, so the two checks repeat
 * until both hold. The wait for requests ends after `timeout` with a warning
 * naming the requests still in flight; the metrics check keeps its own limit,
 * `metrics.retries`. Without `getBlockingRequests`, only the metrics are checked.
 */
export const waitForStableRequestsAndMetrics = async (
  session: CDPSession,
  {
    metrics,
    getBlockingRequests,
    timeout,
    errorContextId,
    signal,
    warn,
  }: {
    metrics: { enabled: boolean; retries: number };
    getBlockingRequests: (() => string[]) | null;
    timeout: number;
    errorContextId: string;
    signal?: AbortSignal | undefined;
    warn: (message: string) => Promise<void> | void;
  },
): Promise<void> => {
  const waitForMetrics = async () => {
    if (metrics.enabled) {
      await waitForStableMetrics(
        session,
        metrics.retries,
        errorContextId,
        signal,
      );
    }
  };
  if (getBlockingRequests == null) {
    await waitForMetrics();
    return;
  }
  // Rejected before the wait for requests, which can take up to `timeout`.
  if (metrics.enabled) {
    assertMetricsRetries(metrics.retries);
  }

  const deadline = performance.now() + timeout;
  const isIdle = () =>
    performance.now() >= deadline || getBlockingRequests().length === 0;
  do {
    while (!isIdle()) {
      signal?.throwIfAborted();
      await sleep(16);
    }
    await waitForMetrics();
  } while (!isIdle());

  const blocking = getBlockingRequests();
  if (blocking.length > 0) {
    await warn(
      `[storycap-testrun] "${errorContextId}" was captured with ${blocking.length} request(s) still in flight after \`flakiness.network.timeout\` (${timeout} ms): ${blocking.join(', ')}`,
    );
  }
};
