import type { BrowserCommandContext } from 'vitest/node';
import type { Pointer } from '../pointer';

type Frame = BrowserCommandContext['iframe'];
type Offset = { x: number; y: number };
type Size = { width: number; height: number };

/**
 * Where the mouse must be for a chunk of a full-page capture so that it stays
 * over the point of the page it was over when the capture began, or `null`
 * when that point is not in the window then.
 *
 * Playwright's own full-page screenshot does not scroll the page, so the
 * element under the mouse is hovered once. The real mouse stays at one window
 * position while the capture scrolls, and would hover whatever the window
 * shows there in each chunk.
 */
export const pointerInChunk = ({
  pointer,
  start,
  reached,
  viewport,
}: {
  pointer: Pointer;
  /** Where the story left the page scrolled */
  start: Offset;
  /** Where the page is scrolled for this chunk */
  reached: Offset;
  viewport: Size;
}): Pointer | null => {
  const x = pointer.x + start.x - reached.x;
  const y = pointer.y + start.y - reached.y;
  return x >= 0 && x < viewport.width && y >= 0 && y < viewport.height
    ? { x, y }
    : null;
};

type HoverState = { token: string; chain: Element[] };
type HoverWindow = Window & { __storycapHover?: HoverState };

/**
 * Notes the elements the mouse is over, from the innermost one up, before the
 * capture scrolls the page. A chunk that does not show the point the mouse is
 * over can still hold the mouse over one of them (`findHoveredPoint`).
 */
export const noteHoveredElements = async (
  frame: Frame,
  { pointer, token }: { pointer: Pointer; token: string },
): Promise<void> => {
  await frame.locator('body').evaluate(
    (body, { pointer, token }) => {
      const doc = body.ownerDocument;
      const view = doc.defaultView as HoverWindow | null;
      if (view == null) return;
      // Through the shadow roots, which `elementFromPoint` of the document
      // stops at.
      let el = doc.elementFromPoint(pointer.x, pointer.y);
      while (el?.shadowRoot != null) {
        const inner = el.shadowRoot.elementFromPoint(pointer.x, pointer.y);
        if (inner == null || inner === el) break;
        el = inner;
      }
      const chain: Element[] = [];
      while (el != null) {
        chain.push(el);
        const root = el.getRootNode();
        el =
          el.assignedSlot ??
          el.parentElement ??
          (root instanceof ShadowRoot ? root.host : null);
      }
      view.__storycapHover = { token, chain };
    },
    { pointer, token },
  );
};

/**
 * A point in the window, for a chunk that does not show the point the mouse
 * was over, where the mouse hovers the same elements as far up as the chunk
 * shows them: the innermost noted element that has a point of its own, which
 * is one where it is the topmost element. A point on a child of it would
 * hover that child as well, the very thing a chunk must not show. `null`
 * when no noted element has one.
 */
export const findHoveredPoint = async (
  frame: Frame,
  { token, viewport }: { token: string; viewport: Size },
): Promise<Pointer | null> =>
  frame.locator('body').evaluate(
    (body, { token, viewport }): Pointer | null => {
      const doc = body.ownerDocument;
      const state = (doc.defaultView as HoverWindow | null)?.__storycapHover;
      if (state?.token !== token) return null;
      const topmostAt = (x: number, y: number): Element | null => {
        let el = doc.elementFromPoint(x, y);
        while (el?.shadowRoot != null) {
          const inner = el.shadowRoot.elementFromPoint(x, y);
          if (inner == null || inner === el) break;
          el = inner;
        }
        return el;
      };
      const STEPS = 16;
      for (const el of state.chain) {
        if (!el.isConnected) continue;
        const rect = el.getBoundingClientRect();
        const left = Math.max(rect.left, 0);
        const top = Math.max(rect.top, 0);
        const right = Math.min(rect.right, viewport.width);
        const bottom = Math.min(rect.bottom, viewport.height);
        if (right - left < 1 || bottom - top < 1) continue;
        for (let row = 0; row <= STEPS; row++) {
          for (let column = 0; column <= STEPS; column++) {
            // Inside the rectangle, on its edges as well, where a margin of
            // a parent shows.
            const x = Math.min(
              left + ((right - left) * column) / STEPS,
              right - 0.5,
            );
            const y = Math.min(
              top + ((bottom - top) * row) / STEPS,
              bottom - 0.5,
            );
            if (topmostAt(x, y) === el) return { x, y };
          }
        }
      }
      return null;
    },
    { token, viewport },
  );

/**
 * Forgets the noted elements, unless a later capture has replaced them
 */
export const forgetHoveredElements = async (
  frame: Frame,
  token: string,
): Promise<void> => {
  await frame.locator('body').evaluate((body, token) => {
    const view = body.ownerDocument.defaultView as HoverWindow | null;
    if (view?.__storycapHover?.token === token) {
      delete view.__storycapHover;
    }
  }, token);
};
