import { freezeViewportStyles } from './viewport-styles';

/**
 * A width/height pair in CSS pixels
 */
export type Size = {
  width: number;
  height: number;
};

/**
 * The iframe the story renders in, together with its parent element.
 */
export type CaptureFrame = {
  frame: HTMLIFrameElement;
  wrapper: HTMLElement | null;
};

/**
 * Resolves the iframe the current tester runs in.
 *
 * Vitest serves the tester same-origin, so `window.frameElement` reaches the
 * orchestrator's iframe element directly and the resizing below needs no
 * round trip to Node.
 */
export const getCaptureFrame = (): CaptureFrame | null => {
  const frame = window.frameElement as HTMLIFrameElement | null | undefined;
  if (frame == null) {
    return null;
  }
  return { frame, wrapper: frame.parentElement };
};

/**
 * Measures the size the content occupies, including anything overflowing the
 * current viewport.
 */
export const measureContentSize = (document: Document): Size => ({
  width: Math.max(
    document.body.scrollWidth,
    document.documentElement.scrollWidth,
  ),
  height: Math.max(
    document.body.scrollHeight,
    document.documentElement.scrollHeight,
  ),
});

/**
 * Sizes the iframe box.
 *
 * Vitest 4 sizes and scales the iframe through its parent, while Vitest 5
 * sizes the iframe itself and, in UI mode, applies its `transform: scale()`
 * to the iframe too. Both elements are sized and unscaled, since a scale left
 * on either would scale the capture down, and the parent is kept from
 * clipping the grown iframe. The iframe is captured as an element, so its
 * border is removed too: `prepareViewport` replaces the `border: none` Vitest
 * gives it when it rewrites the iframe style.
 */
export const resizeCaptureFrame = (
  { frame, wrapper }: CaptureFrame,
  { width, height }: Size,
): void => {
  for (const element of [wrapper, frame]) {
    if (element == null) {
      continue;
    }
    element.style.setProperty('width', `${width}px`, 'important');
    element.style.setProperty('height', `${height}px`, 'important');
    element.style.setProperty('transform', 'none', 'important');
  }
  frame.style.setProperty('border', 'none', 'important');
  wrapper?.style.setProperty('overflow', 'visible', 'important');
};

/**
 * Waits for the browser to lay out and paint the pending size change.
 */
export const waitForReflow = async (): Promise<void> => {
  await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
};

type Undo = () => void;

/**
 * The outcome of fitting the frame to its content: `fits` when the content
 * already fits the viewport and nothing was changed, `grown` when the frame
 * now matches the content, and `unstable` when the layout changed as the
 * frame grew, in which case everything was put back. `moved` describes the
 * first element that moved.
 */
export type FitResult =
  | { status: 'fits' }
  | { status: 'grown'; size: Size }
  | { status: 'unstable'; moved: string };

/**
 * Grows the iframe to the content it holds and puts it back
 */
export type FrameGrower = {
  fit: () => Promise<FitResult>;
  restore: () => void;
};

/**
 * Where an element was laid out before the frame grew
 */
type Box = {
  element: Element;
  x: number;
  y: number;
  width: number;
  height: number;
};

// A layout moved by less than this is the same layout, rounded differently.
const TOLERANCE = 0.5;

const snapshotLayout = (document: Document): Box[] =>
  Array.from(document.querySelectorAll('*'), (element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { element, x, y, width, height };
  });

const hasMoved = ({ element, x, y, width, height }: Box): boolean => {
  const rect = element.getBoundingClientRect();
  return (
    Math.abs(rect.x - x) > TOLERANCE ||
    Math.abs(rect.y - y) > TOLERANCE ||
    Math.abs(rect.width - width) > TOLERANCE ||
    Math.abs(rect.height - height) > TOLERANCE
  );
};

/**
 * Names an element for a warning, such as `div#app.header`
 */
export const describeElement = (element: Element): string =>
  [
    element.localName,
    element.id === '' ? '' : `#${element.id}`,
    ...Array.from(element.classList, (name) => `.${name}`).slice(0, 2),
  ].join('');

/**
 * Sets inline style properties as `!important`, recording how to put back
 * what was there
 */
const setStyle = (
  element: HTMLElement,
  properties: Record<string, string>,
  undo: Undo[],
): void => {
  const { style } = element;
  if (element instanceof Element && !element.hasAttribute('style')) {
    // Pushed first, so it runs once the properties are gone.
    undo.push(() => {
      if (element.getAttribute('style') === '') {
        element.removeAttribute('style');
      }
    });
  }
  for (const [property, value] of Object.entries(properties)) {
    const previous = style.getPropertyValue(property);
    const priority = style.getPropertyPriority(property);
    undo.push(() => {
      if (previous === '') {
        style.removeProperty(property);
      } else {
        style.setProperty(property, previous, priority);
      }
    });
    style.setProperty(property, value, 'important');
  }
};

/**
 * Makes a property of `target` read `value`, recording how to put it back
 */
const defineValue = (
  target: object | null | undefined,
  key: string,
  value: number,
  undo: Undo[],
): void => {
  if (target == null) {
    return;
  }
  const own = Object.getOwnPropertyDescriptor(target, key);
  try {
    Object.defineProperty(target, key, {
      get: () => value,
      configurable: true,
    });
  } catch {
    // A property the page made non-configurable keeps reporting the frame.
    return;
  }
  undo.push(() => {
    if (own == null) {
      Reflect.deleteProperty(target, key);
    } else {
      Object.defineProperty(target, key, own);
    }
  });
};

/**
 * Makes scripts read the size the story has before the frame grows, wherever
 * they commonly read the viewport size from
 */
const pinWindowSize = (undo: Undo[]): void => {
  const root = document.documentElement;
  const { visualViewport } = window;
  defineValue(window, 'innerWidth', window.innerWidth, undo);
  defineValue(window, 'innerHeight', window.innerHeight, undo);
  defineValue(root, 'clientWidth', root.clientWidth, undo);
  defineValue(root, 'clientHeight', root.clientHeight, undo);
  if (visualViewport != null) {
    defineValue(visualViewport, 'width', visualViewport.width, undo);
    defineValue(visualViewport, 'height', visualViewport.height, undo);
  }
};

/**
 * Keeps the `resize` events of growing the frame and of putting it back from
 * the story, which still reads the size it had before. Returns a function
 * that stops, once those events had their chance to fire.
 */
const blockResize = (shouldBlock: () => boolean): (() => void) => {
  const block = (event: Event) => {
    if (shouldBlock()) {
      event.stopImmediatePropagation();
    }
  };
  const targets = [window, window.visualViewport].filter(
    (target): target is Window & VisualViewport => target != null,
  );
  for (const target of targets) {
    target.addEventListener('resize', block, true);
  }
  return () => {
    for (const target of targets) {
      target.removeEventListener('resize', block, true);
    }
  };
};

/**
 * Keeps the root element at the size it had before the frame grew. Its width
 * follows the frame when it is `auto`, which would widen every block in the
 * story, and so does a percentage height.
 */
const pinRoot = (box: Box, undo: Undo[]): void => {
  const root = document.documentElement;
  const rect = root.getBoundingClientRect();
  const properties: Record<string, string> = {};
  if (Math.abs(rect.width - box.width) > TOLERANCE) {
    const width = `${box.width}px`;
    Object.assign(properties, {
      width,
      'min-width': width,
      'max-width': width,
    });
  }
  if (Math.abs(rect.height - box.height) > TOLERANCE) {
    const height = `${box.height}px`;
    Object.assign(properties, {
      height,
      'min-height': height,
      'max-height': height,
    });
  }
  if (Object.keys(properties).length > 0) {
    setStyle(root, { 'box-sizing': 'border-box', ...properties }, undo);
  }
};

/**
 * Puts `position: fixed` and `position: absolute` elements back where they
 * were. Those placed against the viewport, or against the initial containing
 * block, move and stretch with the frame, so a footer at `bottom: 0` would
 * land at the bottom of the content instead of the first screen.
 */
const pinOutOfFlow = (boxes: Box[], undo: Undo[]): void => {
  // In document order, so an element inside a pinned one is checked after it
  // has moved back along with it.
  for (const box of boxes) {
    const { element } = box;
    if (!(element instanceof HTMLElement) || !hasMoved(box)) {
      continue;
    }
    const style = getComputedStyle(element);
    if (
      (style.position !== 'fixed' && style.position !== 'absolute') ||
      // A `translate` of its own would need composing; such an element is
      // left to the layout check. Browsers report `none`, happy-dom `''`.
      (style.translate !== 'none' && style.translate !== '')
    ) {
      continue;
    }
    let rect = element.getBoundingClientRect();
    const size: Record<string, string> = {};
    if (Math.abs(rect.width - box.width) > TOLERANCE) {
      size['width'] = `${box.width}px`;
    }
    if (Math.abs(rect.height - box.height) > TOLERANCE) {
      size['height'] = `${box.height}px`;
    }
    if (Object.keys(size).length > 0) {
      setStyle(element, { 'box-sizing': 'border-box', ...size }, undo);
      rect = element.getBoundingClientRect();
    }
    // `translate` applies outside `transform`, so the offset is in the page's
    // own pixels.
    setStyle(
      element,
      { translate: `${box.x - rect.x}px ${box.y - rect.y}px` },
      undo,
    );
  }
};

/**
 * Creates a grower that resizes the iframe so its box matches the content,
 * which lets a single Playwright element screenshot capture everything, with
 * no scrolling, tiling or stitching.
 *
 * The story must not notice. Before growing, the styles that depend on the
 * viewport are pinned (see `freezeViewportStyles`) and scripts keep reading
 * the viewport size and get no `resize` event. After growing, the root
 * element and the elements placed against the viewport are put back where
 * they were. Then every element is compared with where it was laid out before
 * growing: when one moved, through something none of this reaches, such as a
 * `matchMedia()` listener or a style sheet the tester cannot read, everything
 * is put back so that the story is captured the way it is without the
 * grower.
 */
export const createFrameGrower = (
  captureFrame: CaptureFrame | null,
): FrameGrower => {
  const undos: Undo[] = [];
  let unblockResize: (() => void) | null = null;
  let grown = false;
  let restored = false;

  const undo = () => {
    grown = false;
    // In reverse, so that the styles are put back before the frame is
    // resized back, and the story never holds pixel lengths derived from a
    // viewport it no longer has.
    for (const restore of undos.splice(0).reverse()) {
      restore();
    }
    const unblock = unblockResize;
    unblockResize = null;
    if (unblock != null) {
      // The `resize` of putting the frame back fires on the next frame.
      void waitForReflow().then(unblock);
    }
  };

  return {
    fit: async () => {
      if (captureFrame == null || restored) {
        return { status: 'fits' };
      }
      const { frame, wrapper } = captureFrame;
      // The frame `prepareViewport` sized, which is what viewport units
      // resolve against.
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const content = measureContentSize(document);
      // Rewriting the iframe style makes Chromium re-rasterize it, which
      // changes the image even when the size stays, so a story that fits is
      // left alone.
      if (
        content.width <= viewport.width &&
        content.height <= viewport.height
      ) {
        return { status: 'fits' };
      }

      const frameStyle = frame.style.cssText;
      const wrapperStyle = wrapper?.style.cssText ?? null;
      undos.push(() => {
        frame.style.cssText = frameStyle;
        if (wrapper != null && wrapperStyle != null) {
          wrapper.style.cssText = wrapperStyle;
        }
      });
      // Read through the iframe, since the window size is pinned below.
      unblockResize = blockResize(
        () =>
          grown ||
          (frame.clientWidth === viewport.width &&
            frame.clientHeight === viewport.height),
      );
      // The stitched capture starts at the top too.
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      undos.push(freezeViewportStyles(document, viewport));
      pinWindowSize(undos);
      const boxes = snapshotLayout(document);

      // Never smaller than the viewport, matching the stitched capture.
      const size = {
        width: Math.max(content.width, viewport.width),
        height: Math.max(content.height, viewport.height),
      };
      grown = true;
      resizeCaptureFrame(captureFrame, size);
      const [rootBox] = boxes;
      if (rootBox != null) {
        pinRoot(rootBox, undos);
      }
      pinOutOfFlow(boxes, undos);
      await waitForReflow();
      // The capture ended while this waited, and `restore` already put the
      // frame back.
      if (restored) {
        return { status: 'fits' };
      }

      const moved = boxes.filter(hasMoved);
      if (moved.length > 0) {
        // The innermost, since its ancestors only moved along with it.
        const [first] = moved.filter(
          ({ element }) =>
            !moved.some(
              (other) =>
                other.element !== element && element.contains(other.element),
            ),
        );
        undo();
        await waitForReflow();
        return {
          status: 'unstable',
          moved: describeElement((first ?? moved[0]!).element),
        };
      }
      return { status: 'grown', size };
    },

    restore: () => {
      restored = true;
      undo();
    },
  };
};
