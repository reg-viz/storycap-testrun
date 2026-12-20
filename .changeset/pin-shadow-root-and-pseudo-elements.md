---
'@storycap-testrun/browser': patch
---

Draw fixed and sticky elements inside an open shadow root once in a stitched full-page capture, and fixed `::before`, `::after` and `::backdrop` pseudo-elements too (issues #492 and #493). They were repeated in every chunk, where Playwright's own full-page screenshot paints them once, on the screen shown when the capture starts, so the backdrop of a modal `<dialog>` tinted the whole image instead of that screen. Images of stories larger than the viewport that have such elements change. Elements inside a closed shadow root cannot be reached and are still repeated.
