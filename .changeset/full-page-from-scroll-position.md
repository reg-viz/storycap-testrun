---
'@storycap-testrun/browser': patch
---

Draw sticky and fixed elements in a stitched full-page capture where they are at the scroll position the story left, and scroll the page back there after the capture (issues #498 and #507). When a play function, `scrollIntoView` or autofocus had scrolled the page, they were drawn where they are at the top of the page and the page was left scrolled to the top, unlike Playwright's own full-page screenshot, which `@storycap-testrun/node` takes. A `mask` on a sticky or fixed element also missed it: the mask box was drawn at the scrolled position and the element, unmasked, at the top. Images of stories that scroll before a full-page capture and have such elements change; stories that leave the page at the top are not affected.
