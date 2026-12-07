---
'@storycap-testrun/internal': minor
'@storycap-testrun/browser': minor
---

Capture one story many times in a local run to find a flake and confirm its fix

Set `STORYCAP_REPEAT` to a number of captures (2 to 100, or `true` for 10) and
pick the story with Vitest's filters, such as
`STORYCAP_REPEAT=10 npx vitest run src/Clock.stories.tsx -t "Default"`.
`screenshot()` then renders the story again with `context.story.run()` before
each capture after the first and captures it the usual way. Two or more
distinct images fail the test with `RepeatCaptureError`, which names how many
there were, the regions where they differ, the elements there, and the text
that changed between captures. Identical captures pass, and the result is
printed. The captures, `report.md` and `report.json` go to
`<diagnostics.dir>/repeat/<project>/<story id>/`; the screenshot output
directory is not touched.

`STORYCAP_CPU_SLOWDOWN=4` slows the CPU by that factor through CDP while a
story is captured repeatedly (Chromium only), so a flake that depends on timing
shows up on a fast machine. The result states the slowdown used.

All the captures run within Vitest's `hookTimeout`; the repeat stops and fails
before a capture that would not fit. Captures after the first run with images
and fonts already cached, so flakes from a slow first load do not reproduce.
Without `STORYCAP_REPEAT`, captures are unchanged; `screenshot()` makes one
more browser command call per story to read the variables.
