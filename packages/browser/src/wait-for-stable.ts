import type {
  ScreenshotContext,
  WaitForStableOptions,
} from '@storycap-testrun/internal';
import {
  readPageMetrics,
  trackRequests,
  waitForStableRequestsAndMetrics,
} from '@storycap-testrun/internal';
import { cdp, commands, server } from 'vitest/browser';

const waitForDOMContentLoaded = () => {
  if (document.readyState !== 'loading') {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        resolve();
      },
      {
        once: true,
      },
    );
  });
};

const waitForLoad = () => {
  if (document.readyState === 'complete') {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    window.addEventListener(
      'load',
      () => {
        resolve();
      },
      { once: true },
    );
  });
};

const waitForNetworkIdle = (timeout = 500) => {
  return new Promise<void>((resolve) => {
    let timer: number | undefined;

    const observer = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      if (entries.length > 0) {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
        timer = window.setTimeout(() => {
          observer.disconnect();
          resolve();
        }, timeout);
      }
    });

    observer.observe({ entryTypes: ['resource'] });

    timer = window.setTimeout(() => {
      observer.disconnect();
      resolve();
    }, timeout);
  });
};

/**
 * @see https://github.com/storybookjs/test-runner/blob/7649ac8f6f574453ce4d4bf2db5d8c90cf317524/src/playwright/hooks.ts#L91-L96
 */
const waitForPageReady = async (minimumWait: boolean) => {
  await waitForDOMContentLoaded();
  await waitForLoad();
  if (minimumWait) {
    await waitForNetworkIdle();
  }
  await document.fonts.ready;
};

/**
 * Returns the images in the document that are still loading. Requests are
 * tracked from the start of the capture, after the story rendered, so the
 * requests of the images in its first render are not seen, but the images
 * are. A lazy image outside the viewport loads only when scrolled to, so lazy
 * images are left out.
 */
const getLoadingImages = (): string[] =>
  Array.from(document.images)
    .filter((image) => !image.complete && image.loading !== 'lazy')
    .map((image) => image.currentSrc || image.src);

/**
 * Returns the web fonts in the document that are still loading. A font starts
 * loading when text using it is laid out, and its request reaches the tracker
 * only through a CDP event that can arrive after the final check, so the
 * text would be captured in the fallback font.
 */
const getLoadingFonts = (): string[] =>
  Array.from(document.fonts)
    .filter((font) => font.status === 'loading')
    .map((font) => `font "${font.family.replace(/^["']|["']$/g, '')}"`);

/**
 * Waits up to `timeout` ms for the images and web fonts in the page that are
 * still loading, and returns the ones still loading after it. It reads the
 * DOM, so it runs in every browser, unlike the wait for in-flight requests.
 */
export const waitForLoadingResources = async ({
  timeout,
  signal,
}: {
  timeout: number;
  signal?: AbortSignal | undefined;
}): Promise<string[]> => {
  const deadline = performance.now() + timeout;
  for (;;) {
    signal?.throwIfAborted();
    // Text that has just mounted starts loading its font only once it is
    // laid out, which reading its layout does at once.
    document.documentElement.getBoundingClientRect();
    const loading = [...getLoadingImages(), ...getLoadingFonts()];
    if (loading.length === 0 || performance.now() >= deadline) {
      return loading;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
};

// Smooth scrolling dispatches a scroll event on every frame, so a gap this
// long means the scroll ended.
const SCROLL_QUIET_PERIOD = 150;
// A page that scrolls without end (a marquee driven by `scrollLeft`) never
// goes quiet. The retakes decide what such a page looks like.
const SCROLL_WAIT_LIMIT = 3000;

type ScrollSettleOptions = {
  quietPeriod?: number;
  limit?: number;
  signal?: AbortSignal | undefined;
};

/**
 * Records when the document, or anything scrolling inside it, last dispatched
 * a scroll event. Scroll events do not bubble, so a capture-phase listener is
 * the only way to see a nested scroll container too. Neither the CDP metrics
 * nor the retake settle a scroll that is still moving, and a scroll started
 * by a play function is in flight before this runs.
 */
export const trackScroll = (
  doc: Document = document,
): {
  settled: (options?: ScrollSettleOptions) => Promise<void>;
  dispose: () => void;
} => {
  // Starts at the time of listening: a scroll in flight dispatches its first
  // event on the next frame, which a wait that ends in the same task misses.
  let lastScrollAt = performance.now();
  const onScroll = () => {
    lastScrollAt = performance.now();
  };
  doc.addEventListener('scroll', onScroll, { capture: true, passive: true });
  return {
    settled: async ({
      quietPeriod = SCROLL_QUIET_PERIOD,
      limit = SCROLL_WAIT_LIMIT,
      signal,
    }: ScrollSettleOptions = {}) => {
      const deadline = performance.now() + limit;
      for (;;) {
        signal?.throwIfAborted();
        const now = performance.now();
        const wait = lastScrollAt + quietPeriod - now;
        if (wait <= 0 || now >= deadline) {
          return;
        }
        await new Promise((resolve) =>
          setTimeout(resolve, Math.min(wait, deadline - now)),
        );
      }
    },
    dispose: () => {
      doc.removeEventListener('scroll', onScroll, { capture: true });
    },
  };
};

/**
 * Reads the page metrics by name, or `null` outside Chromium
 */
export const readMetrics = async (): Promise<Record<string, number> | null> =>
  server.browser === 'chromium' ? readPageMetrics(cdp()) : null;

/**
 * Waits for the page to be ready, then for in-flight requests and metrics
 * monitoring (Chromium only), then for scrolling to end (every browser). `recordPendingRequests` receives the requests
 * still in flight when tracking stops, for the diagnostics of a failure.
 */
export const waitForStable = async (
  context: ScreenshotContext,
  { metrics, network, signal }: WaitForStableOptions,
  recordPendingRequests?: (requests: string[]) => void,
): Promise<void> => {
  const chromium = server.browser === 'chromium';

  if (metrics.enabled && !chromium) {
    console.warn(
      'Prevention of flakiness through metrics is supported only in Chromium',
    );
  }

  const session = cdp();
  const warn = (message: string) => commands.__storycap_warn(message);
  const waitsForRequests = chromium && network.enabled;
  // Started first so that the requests made during the page-ready wait count.
  // It is not kept between captures: Vitest forwards CDP events through a
  // channel that closes with the test file, and an event arriving after that
  // crashes the run.
  const tracker = waitsForRequests ? await trackRequests(session, warn) : null;
  // Listening from the start, so that the wait at the end is usually already
  // over: the other waits take longer than a scroll does.
  const scroll = trackScroll();
  // An abort (the hook or the `flakiness.timeout` limit timed out) moves on
  // without waiting for this step, and after the last story of a file the
  // channel closes soon after, so tracking stops at once rather than when the
  // loop next checks the signal.
  const stopTracking = () => {
    if (tracker != null) {
      recordPendingRequests?.(tracker.getPendingRequests());
    }
    void tracker?.dispose().catch(() => {});
    scroll.dispose();
  };
  signal?.addEventListener('abort', stopTracking, { once: true });

  try {
    // An abort during `Network.enable` fires no listener added after it, so
    // this stops tracking through `finally` now: the later the
    // `Network.disable`, the likelier it turns the domain off for the next
    // capture, which shares the session. It can still do so when the next
    // capture enabled the domain while this `Network.enable` was pending.
    signal?.throwIfAborted();
    // Without the wait for in-flight requests, the fixed wait is the only
    // wait for the network, so `minimumWait: false` does not drop it then.
    await waitForPageReady(tracker == null || network.minimumWait);

    if (chromium && (metrics.enabled || network.enabled)) {
      await waitForStableRequestsAndMetrics(session, {
        metrics,
        getBlockingRequests: waitsForRequests
          ? () => [
              ...getLoadingImages(),
              ...getLoadingFonts(),
              ...(tracker?.getBlockingRequests(network.quietPeriod) ?? []),
            ]
          : null,
        timeout: network.timeout,
        errorContextId: context.id,
        signal,
        warn,
      });
    }
    await scroll.settled({ signal });
  } finally {
    scroll.dispose();
    signal?.removeEventListener('abort', stopTracking);
    // After an abort, `stopTracking` recorded them when tracking stopped.
    if (tracker != null && !signal?.aborted) {
      recordPendingRequests?.(tracker.getPendingRequests());
    }
    // A failure to stop tracking must not hide why the wait failed.
    await tracker?.dispose().catch(() => {});
  }
};
