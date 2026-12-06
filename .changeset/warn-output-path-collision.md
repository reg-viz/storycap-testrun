---
'@storycap-testrun/browser': patch
---

Warn when two stories write their screenshots to the same file

Stories whose `output.file` resolves to the same path overwrote each other's
image while their tests passed. The run now prints a warning that names both
stories and the file when a story writes to the path of another story from
earlier in the run, across test files, projects and browser instances. The base
test of a story and its CSF Next `.test()` children count as different stories,
so `[id].png` warns for them; the same test writing again, as on a `--retry`,
does not. Images are still written as before.

The README now recommends `[id]` for a flat layout, with `[testName]` for
stories that have `.test()` children, and notes that runs split across
machines are not compared.
