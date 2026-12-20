---
'@storycap-testrun/browser': patch
---

Stop a full-page capture that Vitest's `hookTimeout` cut off (issue #505). It used to go on scrolling the iframe after the next story had rendered, so that story was captured scrolled, and its fixed elements kept the insets set for the current chunk. The capture now stops after the chunk in flight and restores the page. A capture that is cut off can no longer move or restore the elements of a later story either.
