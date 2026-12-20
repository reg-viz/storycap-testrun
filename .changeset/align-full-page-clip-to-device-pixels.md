---
'@storycap-testrun/browser': patch
---

Place the last chunk of a stitched full-page capture on a device pixel when the device pixel ratio is not a whole number (issue #504). At `deviceScaleFactor: 1.5` a page 1333 px tall is captured in two chunks, and the second sits 107 px, 160.5 device px, below the top of the window; the screenshot rounded that clip up, so everything after the last seam came out one device pixel higher than in Playwright's own full-page screenshot, and the last row of the image was blank. The clip now starts and ends where the browser paints the scrolled page. Images of full-page captures at a device pixel ratio such as 1.5 or 1.25 whose height or width is odd change; at a ratio of 1, 2 or 3 they do not.
