import type { BrowserCommandContext } from 'vitest/node';

type Frame = BrowserCommandContext['iframe'];

/**
 * Lists the images and web fonts that are still loading in the part of the
 * page the window shows now, named as `waitForLoadingResources` names them.
 * An image counts when its box meets the window, a font when any is loading,
 * since the text that uses it cannot be located.
 *
 * It runs in the page and must not use anything outside its own body.
 */
export const readLoadingInView = async (frame: Frame): Promise<string[]> =>
  frame.locator('body').evaluate((body): string[] => {
    const doc = body.ownerDocument;
    const view = doc.defaultView;
    if (view == null) return [];
    const images = Array.from(doc.images)
      .filter((image) => {
        if (image.complete) return false;
        const box = image.getBoundingClientRect();
        return (
          box.width > 0 &&
          box.height > 0 &&
          box.right > 0 &&
          box.left < view.innerWidth &&
          box.bottom > 0 &&
          box.top < view.innerHeight
        );
      })
      .map((image) => image.currentSrc || image.src);
    const fonts = Array.from(doc.fonts)
      .filter((font) => font.status === 'loading')
      .map((font) => `font "${font.family.replace(/^["']|["']$/g, '')}"`);
    return [...images, ...fonts];
  });
