type Rect = { x: number; y: number; width: number; height: number };

/**
 * The clip of a chunk of a full-page capture, in CSS px, that covers the
 * device pixels the page paints for `part` while the window shows `visible`.
 *
 * The browser paints a scrolled page at whole device pixels: an offset of
 * 919.5 device px is painted as 920. A clip that starts at 160.5 device px is
 * rounded up by the screenshot to 161, and the content comes one device px
 * higher in the stitched image than where Playwright's own full-page
 * screenshot puts it. Both ends are rounded the way the painting is, so the
 * clip starts and ends on a device pixel.
 */
export const alignClipToDevicePixels = ({
  part,
  visible,
  ratio,
}: {
  part: Rect;
  /** The page area in the window, in the coordinates of `part` */
  visible: Rect;
  /** Device pixels per CSS px */
  ratio: number;
}): Rect => {
  const axis = (
    start: number,
    size: number,
    origin: number,
  ): { start: number; size: number } => {
    const from = Math.round(start * ratio) - Math.round(origin * ratio);
    const to = Math.round((start + size) * ratio) - Math.round(origin * ratio);
    return { start: from / ratio, size: (to - from) / ratio };
  };
  const x = axis(part.x, part.width, visible.x);
  const y = axis(part.y, part.height, visible.y);
  return { x: x.start, y: y.start, width: x.size, height: y.size };
};
