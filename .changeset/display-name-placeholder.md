---
'@storycap-testrun/internal': patch
'@storycap-testrun/browser': minor
'@storycap-testrun/node': patch
---

Add a `[displayName]` placeholder to `output.file` in `@storycap-testrun/browser`

`[name]` is the story's export name (`DotDot` for `export const DotDot`), not
the `name` the story sets, and the README now says so. `[name]` and the default
file names are unchanged.

The new `[displayName]` placeholder, and the `displayName` field in the context
passed to an `output.file` function, hold the story's display name: the `name`
it sets as a string literal, or the name Storybook derives from the export
name. A story with `.test()` children has the story's name in every test. Path
separators and other characters that are unsafe in a file name are replaced by
`_`, so `name: 'Forms/Login'` writes `Forms_Login.png` and `name: '../x'`
cannot leave `output.dir`.

In both `@storycap-testrun/browser` and `@storycap-testrun/node`, a `$` in a
placeholder value is now written as it is, instead of being read as a
replacement pattern. This moves the file of a story whose placeholder value
contains `$$`, `$&`, `` $` `` or `$'`, whose path was garbled before. With
node's default `[title]/[name].png`, story `Plain` in `title: "Probe/It$'s"`
was written to `Probe/It/Plain.pngs/Plain.png` and is now written to
`Probe/It$'s/Plain.png`. With browser's default
`[file]/[name].png`, the same applies to a story file path holding such a
sequence, such as `stories/a$$b/Button.stories.js` (written under
`stories/a$b/…` before).

Placeholders are still substituted one key after another, so a placeholder
written inside an earlier value is substituted as before (a story file under
`src/app/[name]/` keeps its path). One new case follows from that: in
`@storycap-testrun/browser`, a story file path holding the text
`[displayName]`, such as `stories/[displayName]/Button.stories.js`, now has it
replaced by the display name. No other path moves.
