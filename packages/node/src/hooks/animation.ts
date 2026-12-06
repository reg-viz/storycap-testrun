import type { Page } from 'playwright';
import type { NodeScreenshotHook } from './types';

const removeStyle = async (page: Page) => {
  await page.evaluate(() => {
    document.getElementById('::x-storycap-animations')?.remove();
  });
};

/**
 * Creates hook that disables CSS animations and transitions during screenshot capture using Playwright
 */
export const createAnimationsHook = (): NodeScreenshotHook => ({
  async setup(page) {
    await page.evaluate(() => {
      const style = document.createElement('style');
      style.innerHTML = `
        *,
        *::before,
        *::after {
          transition: none !important;
          animation: none !important;
        }
      `;
      style.id = '::x-storycap-animations';
      document.head.appendChild(style);
    });
  },

  postCapture: removeStyle,

  teardown: removeStyle,
});
