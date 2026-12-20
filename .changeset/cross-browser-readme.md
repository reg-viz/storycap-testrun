---
'@storycap-testrun/browser': patch
---

Correct the README's limitations: CI now runs one example in Firefox and WebKit too (issue #294), checking that every test passes and that each image has the same dimensions as Chromium's. Pixels are not compared between browsers.
