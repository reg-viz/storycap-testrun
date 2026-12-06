import type { ScreenshotMaskConfig } from '@storycap-testrun/internal';
import type { Page } from 'playwright';
import type { NodeScreenshotHook } from './types';

/**
 * Overlays a box on each element matching the selector. Runs in the page
 * through `page.evaluate`, which sends only this function's source, so it
 * must not use anything declared outside it.
 */
const drawMasks = async ({ selector, color }: ScreenshotMaskConfig) => {
  // Elements in the top layer paint above every `z-index`, so a mask outside
  // them stays hidden underneath.
  const TOP_LAYER_SELECTOR = 'dialog:modal, :popover-open';

  // The root is the document's viewport, which would clip away everything a
  // full-page capture scrolls to. Growing it this far leaves only the
  // element's own clipping ancestors, which decide whether it is visible.
  const ROOT_MARGIN = '10000000px';

  // The first IntersectionObserver notification arrives with the next
  // rendered frame, which a page that renders none never reaches.
  const CLIP_TIMEOUT = 1000;

  // The observer computes its rect in layout units, so an unclipped element
  // can come back a fraction of a pixel off from `getBoundingClientRect()`.
  const CLIP_TOLERANCE = 0.5;

  /**
   * Reads the part of each element that its clipping ancestors (scroll
   * containers, dialogs) leave visible, or `null` when none of it is.
   * An element missing from the result was not reported and is treated as
   * unclipped, so a mask is still drawn over it.
   */
  const readVisibleRects = (
    elements: Element[],
  ): Promise<Map<Element, DOMRectReadOnly | null>> => {
    const rects = new Map<Element, DOMRectReadOnly | null>();
    if (elements.length === 0) {
      return Promise.resolve(rects);
    }

    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        observer.disconnect();
        resolve(rects);
      };
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            rects.set(
              entry.target,
              entry.isIntersecting ? entry.intersectionRect : null,
            );
          }
          if (rects.size === elements.length) {
            done();
          }
        },
        { root: document, rootMargin: ROOT_MARGIN },
      );
      const timer = setTimeout(done, CLIP_TIMEOUT);
      elements.forEach((el) => observer.observe(el));
    });
  };

  /**
   * Narrows the element's rect to its visible part. An element that is not
   * clipped keeps its own rect, so its mask matches what it was before
   * clipping was taken into account.
   */
  const clipRect = (
    rect: DOMRectReadOnly,
    visible: DOMRectReadOnly | undefined,
  ): { top: number; left: number; width: number; height: number } => {
    if (
      visible == null ||
      (visible.top - rect.top <= CLIP_TOLERANCE &&
        visible.left - rect.left <= CLIP_TOLERANCE &&
        rect.bottom - visible.bottom <= CLIP_TOLERANCE &&
        rect.right - visible.right <= CLIP_TOLERANCE)
    ) {
      return rect;
    }
    const top = Math.max(rect.top, visible.top);
    const left = Math.max(rect.left, visible.left);
    return {
      top,
      left,
      width: Math.min(rect.right, visible.right) - left,
      height: Math.min(rect.bottom, visible.bottom) - top,
    };
  };

  const elements = Array.from(document.querySelectorAll(selector));
  const visibleRects = await readVisibleRects(elements);

  elements.forEach((el) => {
    const visible = visibleRects.get(el);
    if (visible === null) {
      return;
    }

    const { top, left, width, height } = clipRect(
      el.getBoundingClientRect(),
      visible,
    );

    const mask = document.createElement('x-storycap-mask');
    mask.style.position = 'absolute';
    mask.style.top = '0px';
    mask.style.left = '0px';
    mask.style.zIndex = 'calc(infinity)';
    mask.style.display = 'block';
    mask.style.width = `${Math.ceil(width)}px`;
    mask.style.height = `${Math.ceil(height)}px`;
    mask.style.pointerEvents = 'none';
    mask.style.background = color;
    (el.closest(TOP_LAYER_SELECTOR) ?? document.body).appendChild(mask);

    // The element's rect is relative to the viewport, while the mask is
    // positioned from its containing block, which moves with the page's
    // scroll (or is the dialog). Measuring the mask at 0,0 gives the offset
    // between the two.
    const origin = mask.getBoundingClientRect();
    mask.style.top = `${top - origin.top}px`;
    mask.style.left = `${left - origin.left}px`;
  });
};

const removeMasks = async (page: Page) => {
  await page.evaluate(() => {
    document.querySelectorAll('x-storycap-mask').forEach((el) => {
      el.remove();
    });
  });
};

/**
 * Creates hook that overlays colored masks on elements matching the selector using Playwright
 */
export const createMaskingHook = (
  config: ScreenshotMaskConfig,
): NodeScreenshotHook => ({
  async preCapture(page) {
    await page.evaluate(drawMasks, {
      selector: config.selector,
      color: config.color,
    });
  },

  postCapture: removeMasks,

  teardown: removeMasks,
});
