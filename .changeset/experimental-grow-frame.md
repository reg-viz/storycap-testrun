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
While the frame is grown, the story keeps rendering as it does at the viewport
size: viewport units and media queries in its styles are pinned, the root
element keeps its size, `position: fixed` elements stay on the first screen,
and scripts keep reading the viewport size and get no `resize` event. A story
whose layout still changes, such as through a `matchMedia()` listener, is put
back and stitched as before, with a warning naming the element that moved. Off
by default, so existing images do not change.

`ScreenshotAdapter` gets an optional `fitCaptureToContent`, called after
`delay` and before the wait for images and fonts and the preCapture hooks.
