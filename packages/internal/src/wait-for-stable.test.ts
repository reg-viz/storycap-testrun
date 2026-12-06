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
