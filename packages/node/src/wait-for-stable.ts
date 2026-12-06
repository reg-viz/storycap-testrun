import { waitForPageReady } from '@storybook/test-runner';
import type {
  CDPSession,
  RequestTracker,
  WaitForStableOptions,
} from '@storycap-testrun/internal';
import {
  trackRequests,
  waitForStableRequestsAndMetrics,
} from '@storycap-testrun/internal';
import type { Page } from 'playwright';
import type { NodeScreenshotContext } from './context';

const sessions = new WeakMap<Page, Promise<CDPSession>>();

// Kept for the life of the page, so that the requests a story starts while it
// renders, before its capture begins, are seen as well. Chromium reports no
// request that started before tracking did.
const trackers = new WeakMap<Page, Promise<RequestTracker | null>>();

const memoize = <T>(
  cache: WeakMap<Page, Promise<T>>,
  page: Page,
  create: () => Promise<T>,
): Promise<T> => {
  let value = cache.get(page);
  if (value == null) {
    value = create();
    cache.set(page, value);
    value.catch(() => {
      cache.delete(page);
    });
  }
  return value;
};

/**
 * `waitForPageReady` of the test-runner without its `networkidle` step, which
 * waits for 500 ms without requests after each navigation
 */
const waitForPageReadyWithoutIdleTime = async (page: Page) => {
  await page.waitForLoadState('domcontentloaded');
  await page.waitForLoadState('load');
  await page.evaluate(() => document.fonts.ready);
};

/**
 * Waits for the page to be ready, then for in-flight requests and metrics
 * monitoring (Chromium only), using Playwright
 */
export const waitForStable = async (
  page: Page,
  context: NodeScreenshotContext,
  { metrics, network }: WaitForStableOptions,
): Promise<void> => {
  const chromium =
    page.context().browser()?.browserType().name() === 'chromium';

  if (metrics.enabled && !chromium) {
    console.warn(
      'Prevention of flakiness through metrics is supported only in Chromium',
    );
  }

  if (!chromium || !(metrics.enabled || network.enabled)) {
    await waitForPageReady(page);
    return;
  }

  const warn = (message: string) => {
    console.warn(message);
  };
  const session = await memoize(sessions, page, () =>
    page.context().newCDPSession(page),
  );
  const tracker = network.enabled
    ? await memoize(trackers, page, () => trackRequests(session, warn))
    : null;

  // Without the wait for in-flight requests, the `networkidle` step is the
  // only wait for the network, so `minimumWait: false` does not drop it then.
  if (tracker != null && !network.minimumWait) {
    await waitForPageReadyWithoutIdleTime(page);
  } else {
    await waitForPageReady(page);
  }

  try {
    await waitForStableRequestsAndMetrics(session, {
      metrics,
      getBlockingRequests:
        tracker == null
          ? null
          : () => tracker.getBlockingRequests(network.quietPeriod),
      timeout: network.timeout,
      errorContextId: context.id,
      warn,
    });
  } finally {
    tracker?.clear();
  }
};
