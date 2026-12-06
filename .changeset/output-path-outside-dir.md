---
'@storycap-testrun/internal': minor
'@storycap-testrun/browser': patch
'@storycap-testrun/node': patch
---

Fail a story whose screenshot path falls outside `output.dir`, and warn when
the default `output.dir` is not in the Vitest project root

A `..` segment in `output.file` or in a placeholder value used to write the
screenshot outside `output.dir` without an error: in
`@storycap-testrun/node`, the title `Explore/../../Esc/Title` with the default
`[title]/[name].png` wrote one level above `output.dir`. In
`@storycap-testrun/browser`, a story file outside the project root gives
`[file]` a leading `../` and did the same. Now such a story fails with an error
that names the path, `output.dir` and the story. Both packages run this check
through the new `resolveScreenshotFilepath` in `@storycap-testrun/internal`.
Paths inside `output.dir` are written as before.

In `@storycap-testrun/browser`, the default `output.dir` follows the directory
Vitest is run from. When it differs from the project root, as with
`vitest --root packages/web` run from the repository root, the run now prints
a warning once per project, since projects run from one directory share one
`__screenshots__` folder and can overwrite each other's images. The default
does not change. Setting `output.dir` silences the warning.
