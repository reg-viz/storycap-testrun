/**
 * Where the mouse is in the story's window, in CSS pixels from its top-left
 * corner
 */
export type Pointer = { x: number; y: number };

let current: Pointer | null = null;

/**
 * Follows the mouse in the window, so that a full-page capture can hold it
 * over the same point of the page as it scrolls. Only the page can tell: the
 * Node side of Vitest's commands has no way to ask where the mouse is.
 *
 * Called when this package is imported, from the setup file, since a play
 * function may have hovered an element before the first `screenshot()`.
 */
export const trackPointer = (view: Window): void => {
  view.addEventListener(
    'mousemove',
    (event) => {
      // Only the real mouse that Playwright moves: the synthetic events of
      // Testing Library's `userEvent` and `fireEvent` carry coordinates of 0
      // and do not hover anything.
      if (!event.isTrusted) return;
      current = { x: event.clientX, y: event.clientY };
    },
    { capture: true, passive: true },
  );
  // Leaving the window is the only sign that the mouse was moved off the page,
  // which the capture itself does when it ends.
  view.document.documentElement.addEventListener('mouseleave', (event) => {
    if (!event.isTrusted) return;
    current = null;
  });
};

/**
 * The last place the mouse was seen in the window, or `null` when it left the
 * window or was never seen in it
 */
export const getPointer = (): Pointer | null => current;
