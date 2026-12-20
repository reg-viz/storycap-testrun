import { afterEach, describe, expect, test, vi } from 'vitest';
import { trackScroll, waitForLoadingResources } from './wait-for-stable';

const browser = vi.hoisted(() => ({ name: 'chromium' }));

vi.mock('vitest/browser', () => ({
  cdp: vi.fn<() => never>(),
  commands: {},
  server: {
    get browser() {
      return browser.name;
    },
  },
}));

// happy-dom has neither `document.images` nor `document.fonts`.
const setDocument = (
  images: { complete: boolean; loading: string; src: string }[],
  fonts: Partial<FontFace>[],
) => {
  Object.defineProperty(document, 'images', {
    value: images,
    configurable: true,
  });
  Object.defineProperty(document, 'fonts', {
    value: fonts,
    configurable: true,
  });
};

describe('waitForLoadingResources', () => {
  afterEach(() => {
    browser.name = 'chromium';
    Reflect.deleteProperty(document, 'images');
    Reflect.deleteProperty(document, 'fonts');
  });

  test.each(['chromium', 'firefox', 'webkit'])(
    'lists an image and a font still loading in %s',
    async (name) => {
      browser.name = name;
      setDocument(
        [
          { complete: false, loading: 'eager', src: 'http://localhost/a.png' },
          { complete: true, loading: 'eager', src: 'http://localhost/b.png' },
          { complete: false, loading: 'lazy', src: 'http://localhost/c.png' },
        ],
        [
          { family: '"Slow"', status: 'loading' },
          { family: 'Fast', status: 'loaded' },
        ],
      );

      await expect(waitForLoadingResources({ timeout: 0 })).resolves.toEqual([
        'http://localhost/a.png',
        'font "Slow"',
      ]);
    },
  );

  test('waits in Firefox until the loading image completes', async () => {
    browser.name = 'firefox';
    const image = {
      complete: false,
      loading: 'eager',
      src: 'http://localhost/a.png',
    };
    setDocument([image], []);
    setTimeout(() => {
      image.complete = true;
    }, 80);

    await expect(waitForLoadingResources({ timeout: 2000 })).resolves.toEqual(
      [],
    );
  });
});

describe('trackScroll', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test('returns after the quiet period when nothing scrolled', async () => {
    vi.useFakeTimers();
    const tracker = trackScroll();
    let settled = false;
    void tracker.settled({ quietPeriod: 100 }).then(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(80);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(30);
    expect(settled).toBe(true);
    tracker.dispose();
  });

  test('waits until scroll events stop, also those of a nested container', async () => {
    vi.useFakeTimers();
    const container = document.createElement('div');
    document.body.append(container);
    const tracker = trackScroll();
    // Scroll events do not bubble, so only a capture-phase listener sees it.
    container.dispatchEvent(new Event('scroll'));
    let settled = false;
    void tracker.settled({ quietPeriod: 100 }).then(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(80);
    container.dispatchEvent(new Event('scroll'));
    await vi.advanceTimersByTimeAsync(80);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(30);
    expect(settled).toBe(true);
    tracker.dispose();
    container.remove();
  });

  test('gives up after the limit when the page never stops scrolling', async () => {
    vi.useFakeTimers();
    const tracker = trackScroll();
    const timer = setInterval(() => {
      document.dispatchEvent(new Event('scroll'));
    }, 16);
    document.dispatchEvent(new Event('scroll'));
    let settled = false;
    void tracker.settled({ quietPeriod: 100, limit: 500 }).then(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(400);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(150);
    expect(settled).toBe(true);
    clearInterval(timer);
    tracker.dispose();
  });

  test('stops listening after dispose', async () => {
    vi.useFakeTimers();
    const tracker = trackScroll();
    let settled = false;
    void tracker.settled({ quietPeriod: 100 }).then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(60);
    tracker.dispose();
    document.dispatchEvent(new Event('scroll'));

    await vi.advanceTimersByTimeAsync(50);
    expect(settled).toBe(true);
  });

  test('rejects when aborted while waiting', async () => {
    vi.useFakeTimers();
    const tracker = trackScroll();
    document.dispatchEvent(new Event('scroll'));
    const controller = new AbortController();
    const result = tracker.settled({
      quietPeriod: 100,
      signal: controller.signal,
    });
    controller.abort(new Error('aborted'));
    await Promise.all([
      expect(result).rejects.toThrow('aborted'),
      vi.advanceTimersByTimeAsync(100),
    ]);
    tracker.dispose();
  });
});
