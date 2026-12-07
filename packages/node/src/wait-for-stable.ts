import { waitForPageReady } from '@storybook/test-runner';
import type {
  CDPSession,
  RequestTracker,
  WaitForStableOptions,
} from '@storycap-testrun/internal';
import {
  readPageMetrics,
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

const isChromium = (page: Page): boolean =>
  page.context().browser()?.browserType().name() === 'chromium';

const getSession = (page: Page): Promise<CDPSession> =>
  memoize(sessions, page, () => page.context().newCDPSession(page));

/**
 * Reads the page metrics by name, or `null` outside Chromium
 */
export const readMetrics = async (
  page: Page,
): Promise<Record<string, number> | null> =>
  isChromium(page) ? readPageMetrics(await getSession(page)) : null;

/**
 * Waits up to `timeout` ms for the images and web fonts in the page that are
 * still loading, and returns the ones still loading after it. Chromium only,
 * like the wait for in-flight requests.
 */
export const waitForLoadingResources = async (
  page: Page,
  { timeout, signal }: { timeout: number; signal?: AbortSignal | undefined },
): Promise<string[]> => {
  if (page.context().browser()?.browserType().name() !== 'chromium') {
    return [];
  }
  const deadline = performance.now() + timeout;
  for (;;) {
    signal?.throwIfAborted();
    const loading = await page.evaluate(() => {
      // Text that has just mounted starts loading its font only once it is
      // laid out, which reading its layout does at once.
      document.documentElement.getBoundingClientRect();
      return [
        ...Array.from(document.images)
          .filter((image) => !image.complete && image.loading !== 'lazy')
          .map((image) => image.currentSrc || image.src),
        ...Array.from(document.fonts)
          .filter((font) => font.status === 'loading')
          .map((font) => `font "${font.family.replace(/^["']|["']$/g, '')}"`),
      ];
    });
    if (loading.length === 0 || performance.now() >= deadline) {
      return loading;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
};

/**
 * Waits for the page to be ready, then for in-flight requests and metrics
 * monitoring (Chromium only), using Playwright. `network.minimumWait` is not
 * read: the 500 ms `networkidle` step of the test-runner's page-ready wait
 * runs only after a page load, and the story of that capture rendered before
 * requests were tracked on the page, so it is the only wait for its requests.
 * `recordPendingRequests` receives the requests still in flight when the wait
 * ends, for the diagnostics of a failure.
 */
export const waitForStable = async (
  page: Page,
  context: NodeScreenshotContext,
  { metrics, network, signal }: WaitForStableOptions,
  recordPendingRequests?: (requests: string[]) => void,
): Promise<void> => {
  const chromium = isChromium(page);

  if (metrics.enabled && !chromium) {
    console.warn(
      'Prevention of flakiness through metrics is supported only in Chromium',
    );
  }

  // Clears what the tracker of this page saw, whether or not this capture
  // waits for requests: a request this story left pending must not hold the
  // next story on the page.
  const clearTracker = async () => {
    const tracker = await trackers.get(page)?.catch(() => null);
    if (tracker != null && network.enabled) {
      recordPendingRequests?.(tracker.getPendingRequests());
    }
    tracker?.clear();
  };

  const wait = async () => {
    if (!chromium || !(metrics.enabled || network.enabled)) {
      await waitForPageReady(page);
      return;
    }

    const warn = (message: string) => {
      console.warn(message);
    };
    const session = await getSession(page);
    const tracker = network.enabled
      ? await memoize(trackers, page, () => trackRequests(session, warn))
      : null;
    // An abort before the tracker was cached found nothing to clear. After
    // it was cached, the abort clears it too; clearing twice is harmless.
    if (signal?.aborted) {
      tracker?.clear();
      signal.throwIfAborted();
    }

    await waitForPageReady(page);
    signal?.throwIfAborted();
    await waitForStableRequestsAndMetrics(session, {
      metrics,
      getBlockingRequests:
        tracker == null
          ? null
          : () => tracker.getBlockingRequests(network.quietPeriod),
      timeout: network.timeout,
      errorContextId: context.id,
      signal,
      warn,
    });
  };

  // After an abort (the time limit passed) the capture moves on without this
  // wait, which may end while the next story on the page is being captured,
  // and clearing then would drop that story's requests. So the tracker is
  // cleared at the abort instead.
  const clearOnAbort = () => {
    void clearTracker();
  };
  signal?.addEventListener('abort', clearOnAbort, { once: true });
  try {
    await wait();
  } finally {
    signal?.removeEventListener('abort', clearOnAbort);
    if (!signal?.aborted) {
      await clearTracker();
    }
  }
};
