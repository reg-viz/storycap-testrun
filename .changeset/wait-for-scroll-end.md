---
'@storycap-testrun/browser': patch
---

Wait until scroll events stop before the capture (issue #293). A story whose play function starts a smooth scroll (`window.scrollTo({ behavior: 'smooth' })`, or `scrollTo` under `scroll-behavior: smooth`) was captured partway through it with `flakiness.retake.enabled: false`, and with a retake it passed only after one and warned about a flaky capture. The wait listens for `scroll` events of the page and of the scroll containers in it (not those inside a shadow root or an iframe), usually ends together with the other waits, and gives up after 3 s, which counts against `flakiness.timeout`.
