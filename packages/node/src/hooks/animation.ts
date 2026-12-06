import type { Page } from 'playwright';
import type { NodeScreenshotHook } from './types';

const removeStyle = async (page: Page) => {
  await page.evaluate(() => {
    document.getElementById('::x-storycap-animations')?.remove();
  });
};

/**
 * Creates hook that ends CSS animations and disables transitions during screenshot capture using Playwright
 */
export const createAnimationsHook = (): NodeScreenshotHook => ({
  async setup(page) {
    // `animation: none` would drop the animation, so an element shown by one
    // with `animation-fill-mode: forwards` or `both` would keep its hidden
    // base style. A zero duration ends it at once in its fill state instead.
    await page.evaluate(() => {
      const style = document.createElement('style');
      style.innerHTML = `
        *,
        *::before,
        *::after {
          transition: none !important;
          animation-duration: 0s !important;
          animation-delay: 0s !important;
        }
      `;
      style.id = '::x-storycap-animations';
      document.head.appendChild(style);
    });
  },

  postCapture: removeStyle,

  teardown: removeStyle,
});
