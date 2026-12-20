---
'@storycap-testrun/browser': patch
---

Wait for `<img>` elements and web fonts that are still loading in Firefox and WebKit too (issue #509). The check reads the page, so only the wait for in-flight requests and metrics monitoring stay Chromium-only. In Firefox and WebKit, a slow image or font is no longer captured missing or in the fallback font, and an `unloadedResource` warning now lists the images and fonts still loading there as well. Chromium output does not change.
