---
'@storycap-testrun/browser': minor
'@storycap-testrun/internal': minor
---

Add an experimental `growFrame` option that captures a full-page story in one shot

A full-page capture of a story larger than the viewport scrolls through it
and stitches viewport-sized tiles, which repeats `position: fixed` and
`position: sticky` elements in every tile. With `growFrame: true`,
`screenshot()` grows the story's frame to the size of its content once the
page settles and takes one screenshot of it, so those elements render once.
Viewport units in the page's style sheets and `style` attributes are pinned to
their pixel length while the frame is grown, so `100vh` does not grow with it;
a story whose size still follows the frame, such as through a length computed
from `window.innerHeight`, is put back and stitched as before, with a warning.
The story renders in a frame larger than the viewport while it is captured,
which media queries, `resize` listeners, `matchMedia()` and
`IntersectionObserver` see, so the option is off by default and existing images
do not change. The README lists the differences.

`ScreenshotAdapter` gets an optional `fitCaptureToContent`, called after
`delay` and before the wait for images and fonts and the preCapture hooks.
