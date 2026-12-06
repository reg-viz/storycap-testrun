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
 * Waits for the page to be ready, then for in-flight requests and metrics
 * monitoring (Chromium only), using Playwright. `network.minimumWait` is not
 * read: the 500 ms `networkidle` step of the test-runner's page-ready wait
 * runs only after a page load, and the story of that capture rendered before
 * requests were tracked on the page, so it is the only wait for its requests.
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

  // Clears what the tracker of this page saw, whether or not this capture
  // waits for requests: a request this story left pending must not hold the
  // next story on the page.
  const clearTracker = async () => {
    (await trackers.get(page)?.catch(() => null))?.clear();
  };

  if (!chromium || !(metrics.enabled || network.enabled)) {
    await waitForPageReady(page);
    await clearTracker();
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

  try {
    await waitForPageReady(page);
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
    await clearTracker();
  }
};
