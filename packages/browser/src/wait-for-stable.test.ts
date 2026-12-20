import { afterEach, describe, expect, test, vi } from 'vitest';
import { waitForLoadingResources } from './wait-for-stable';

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
