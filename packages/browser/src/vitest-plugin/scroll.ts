import type { BrowserCommandContext } from 'vitest/node';
import type { Offset } from './pinned';

type Frame = BrowserCommandContext['iframe'];

/**
 * The scroll offsets the window can take. `min` is where the image of a
 * full-page capture starts: `0` unless the document scrolls from its end, as
 * a right-to-left one does horizontally, where it is negative.
 */
export type ScrollRange = { min: Offset; max: Offset };

export type PreparedScroll = {
  range: ScrollRange;
  /**
   * The background color the browser paints beyond the end of the page: the
   * root element's, or `<body>`'s when it is propagated. The parts of a
   * full-page capture the window cannot scroll to are filled with it.
   */
  background: string;
};

/**
 * Gets the window ready to be scrolled chunk by chunk, and measures how far
 * it can scroll.
 *
 * Playwright's own full-page screenshot paints the page without scrolling it,
 * so the page never sees a scroll event. Here the window has to move, so
 * scroll events are kept from the page until `restoreScroll`: a page that
 * scrolls itself back on scroll would otherwise be taken at the same offset
 * in every chunk. Scroll snapping on the document is turned off too, which
 * would otherwise move the window to a snap point instead of the chunk.
 *
 * A capture that replaced an earlier one, cut off before it restored, undoes
 * what that one did first.
 */
export const prepareScroll = async (
  frame: Frame,
  token: string,
): Promise<PreparedScroll> =>
  frame.locator('body').evaluate((body, token): PreparedScroll => {
    const doc = body.ownerDocument;
    const view = doc.defaultView;
    if (view == null) {
      return {
        range: { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } },
        background: 'transparent',
      };
    }
    const state = view as unknown as {
      __storycapScroll?: { token: string; undo: () => void };
    };
    state.__storycapScroll?.undo();

    const stop = (event: Event) => event.stopImmediatePropagation();
    const types = ['scroll', 'scrollend'];
    for (const type of types) {
      view.addEventListener(type, stop, { capture: true });
    }
    const root = doc.documentElement;
    const snap = {
      value: root.style.getPropertyValue('scroll-snap-type'),
      priority: root.style.getPropertyPriority('scroll-snap-type'),
    };
    root.style.setProperty('scroll-snap-type', 'none', 'important');
    state.__storycapScroll = {
      token,
      undo: () => {
        for (const type of types) {
          view.removeEventListener(type, stop, { capture: true });
        }
        if (snap.value === '') {
          root.style.removeProperty('scroll-snap-type');
        } else {
          root.style.setProperty('scroll-snap-type', snap.value, snap.priority);
        }
      },
    };

    const start = { x: view.scrollX, y: view.scrollY };
    const far = 1e7;
    view.scrollTo({ left: -far, top: -far, behavior: 'instant' });
    const min = { x: view.scrollX, y: view.scrollY };
    view.scrollTo({ left: far, top: far, behavior: 'instant' });
    const max = { x: view.scrollX, y: view.scrollY };
    view.scrollTo({ left: start.x, top: start.y, behavior: 'instant' });

    const rootStyle = view.getComputedStyle(root);
    const propagated =
      ['transparent', 'rgba(0, 0, 0, 0)'].includes(rootStyle.backgroundColor) &&
      rootStyle.backgroundImage === 'none';
    const background =
      propagated && doc.body != null
        ? view.getComputedStyle(doc.body).backgroundColor
        : rootStyle.backgroundColor;

    return { range: { min, max }, background };
  }, token);

/**
 * Gives scroll events back to the page and its scroll snapping, unless a
 * later capture has replaced this one's state.
 */
export const restoreScroll = async (
  frame: Frame,
  token: string,
): Promise<void> => {
  await frame.locator('body').evaluate((body, token) => {
    const view = body.ownerDocument.defaultView as
      | (Window & { __storycapScroll?: { token: string; undo: () => void } })
      | null;
    const state = view?.__storycapScroll;
    if (view == null || state?.token !== token) return;
    state.undo();
    delete view.__storycapScroll;
  }, token);
};
