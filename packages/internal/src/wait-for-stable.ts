import { MetricsTimeoutError } from './error';
import { sleep } from './utility';

/**
 * Chrome DevTools Protocol session interface for performance metrics monitoring
 */
export type CDPSession = {
  send(method: 'Performance.enable'): Promise<void>;
  send(method: 'Performance.getMetrics'): Promise<{
    metrics: Array<{ name: string; value: number }>;
  }>;
};

const SAME_FRAME_THRESHOLD = 3;

const STABLE_METRIC_NAMES = ['Nodes', 'RecalcStyleCount', 'LayoutCount'];

/**
 * The fewest readings `waitForStableMetrics` needs to confirm stability, which
 * a page whose metrics never change reaches exactly: each metric is read only
 * once the ones before it are stable, and needs `SAME_FRAME_THRESHOLD` readings
 * plus one to compare against them.
 */
export const MIN_STABLE_METRICS_RETRIES: number =
  STABLE_METRIC_NAMES.length * SAME_FRAME_THRESHOLD + 1;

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
  // Checked here rather than with the other options: adapters skip metrics
  // monitoring outside Chromium, where the value is never used. The loop below
  // runs `Math.ceil(retries)` times, so 9.5 still works.
  if (!(Math.ceil(retries) >= MIN_STABLE_METRICS_RETRIES)) {
    throw new RangeError(
      `\`flakiness.metrics.retries\` must be ${MIN_STABLE_METRICS_RETRIES} or more, got ${retries}. Metrics monitoring needs ${MIN_STABLE_METRICS_RETRIES} readings to confirm that even a static page is stable. To skip metrics monitoring, set \`flakiness.metrics.enabled\` to \`false\`.`,
    );
  }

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
