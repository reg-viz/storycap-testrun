---
'@storycap-testrun/browser': minor
---

Capture each CSF Next `.test()` child of a story to its own file

Every test of a story with `.test()` children was written to the story's file,
so the last child overwrote the image and the story's own image showed that
child's final state. Now each child test is written to its own file: `[name]`
in `output.file`, and `name` in the context passed to an `output.file`
function, become the export name and the test name joined by `/`. With the
default `[file]/[name].png`, `Primary.test('reaches state A', …)` in
`Button.stories.tsx` is written to
`Button.stories.tsx/Primary/reaches state A.png`, and
`Button.stories.tsx/Primary.png` shows the story without any child's steps.
Stories without children keep their paths.

The new `[testName]` placeholder, and the `testName` field of the context, hold
the child's test name, with path separators and other characters that are
unsafe in a file name replaced by `_` as in `[displayName]`. It is empty for a
story without children and for the story's own test.

Placeholders are still substituted one key after another, and `[testName]`
comes last, so the text `[testName]` inside another value is now replaced by
the test name: a story file under `stories/[testName]/` loses that folder
name, and a story or test name holding `[testName]` has it replaced. A test
name holding `[displayName]` has it replaced by the display name. No other
path moves.

`screenshot()` also accepts a test context that is a plain object. It used to
fail with "The test context is not an object" unless the context was a
function, as Vitest's own context is.
