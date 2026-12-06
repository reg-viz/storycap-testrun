import { describe, test, expect, vi } from 'vitest';
import { MetricsTimeoutError } from './error';
import type { CDPSession } from './wait-for-stable';
import {
  MIN_STABLE_METRICS_RETRIES,
  waitForStableMetrics,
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

  test('should never confirm a static page with fewer readings', async () => {
    const { session } = createStaticSession();

    await expect(
      waitForStableMetrics(session, MIN_STABLE_METRICS_RETRIES - 1, 'story'),
    ).rejects.toThrow(MetricsTimeoutError);
  });
});
