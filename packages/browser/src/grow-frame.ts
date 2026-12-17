import {
  freezeViewportUnits,
  type UnfreezeViewportUnits,
} from './viewport-units';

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

type Axis = 'width' | 'height';

/**
 * The outcome of fitting the frame to its content: `fits` when the content
 * already fits the viewport and nothing was changed, `grown` when the frame
 * now matches the content, and `unstable` when the content kept following
 * the frame on the named axes, in which case everything was put back.
 */
export type FitResult =
  | { status: 'fits' }
  | { status: 'grown'; size: Size }
  | { status: 'unstable'; axes: Axis[] };

/**
 * Grows the iframe to the content it holds and puts it back
 */
export type FrameGrower = {
  fit: () => Promise<FitResult>;
  restore: () => void;
};

/**
 * Creates a grower that resizes the iframe so its box matches the content,
 * which lets a single Playwright element screenshot capture everything, with
 * no scrolling, tiling or stitching.
 *
 * Growing is only sound once the layout no longer depends on the box being
 * grown, so viewport-relative units are pinned first — see
 * `freezeViewportUnits`. That covers units written in CSS; a length computed
 * in JavaScript from `window.innerHeight`, or one in a stylesheet the tester
 * cannot read, still moves. So the grown box is checked against a fresh
 * measurement, and when it moved the frame and the units are put back, so
 * that the story is captured the way it is without the grower.
 */
export const createFrameGrower = (
  captureFrame: CaptureFrame | null,
): FrameGrower => {
  let saved: { frame: string; wrapper: string | null } | null = null;
  let unfreeze: UnfreezeViewportUnits | null = null;
  let restored = false;

  const undo = () => {
    // Undone before the frame is resized back so the story is never left
    // holding pixel lengths that were derived from a viewport it no longer
    // has.
    unfreeze?.();
    unfreeze = null;
    if (captureFrame != null && saved != null) {
      captureFrame.frame.style.cssText = saved.frame;
      if (captureFrame.wrapper != null && saved.wrapper != null) {
        captureFrame.wrapper.style.cssText = saved.wrapper;
      }
    }
    saved = null;
  };

  return {
    fit: async () => {
      if (captureFrame == null || restored) {
        return { status: 'fits' };
      }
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

      const { frame, wrapper } = captureFrame;
      saved = {
        frame: frame.style.cssText,
        wrapper: wrapper?.style.cssText ?? null,
      };
      unfreeze = freezeViewportUnits(document, viewport);
      // Never smaller than the viewport, matching the stitched capture.
      const grown = {
        width: Math.max(content.width, viewport.width),
        height: Math.max(content.height, viewport.height),
      };
      resizeCaptureFrame(captureFrame, grown);
      await waitForReflow();
      // The capture ended while this waited, and `restore` already put the
      // frame back.
      if (restored) {
        return { status: 'fits' };
      }

      const verified = measureContentSize(document);
      const axes: Axis[] = [];
      if (verified.width !== grown.width || window.innerWidth !== grown.width) {
        axes.push('width');
      }
      if (
        verified.height !== grown.height ||
        window.innerHeight !== grown.height
      ) {
        axes.push('height');
      }
      if (axes.length > 0) {
        undo();
        await waitForReflow();
        return { status: 'unstable', axes };
      }
      return { status: 'grown', size: grown };
    },

    restore: () => {
      restored = true;
      undo();
    },
  };
};
