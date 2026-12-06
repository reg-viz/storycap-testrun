---
'@storycap-testrun/browser': patch
---

Fail a story whose test runs concurrently instead of capturing the wrong image

With Vitest's `sequence.concurrent` (the config option or
`--sequence.concurrent`), the stories of one file render into one shared page at
the same time, so every story was captured with the image of whichever story
rendered last, and all tests passed. `screenshot()` now fails a test that runs
concurrently, or that sits in a concurrent suite, with an error that names the
story and says to turn `sequence.concurrent` off. No image is written for it.
Sequential runs are unchanged.
