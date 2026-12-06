---
'@storycap-testrun/internal': patch
'@storycap-testrun/browser': patch
'@storycap-testrun/node': patch
---

Require `selector` in a `mask` object, and name the story when its `mask` has none

A `mask` without a selector, such as `''` or `{ color: '#00ff00' }`, failed the
capture with `SyntaxError: ... The provided selector is empty.` from the masking
hook, with no hint that the `mask` was the cause. A common case is a meta with a
string `mask` and a story that sets only `color`: Storybook replaces the string
with the object instead of merging them.

The `ScreenshotParameters` type now requires `selector` in a `mask` object
(`color` stays optional), and a `mask` that still has no selector after Storybook
merged the parameters fails with a `TypeError` that names the story and its id,
says the `mask` needs its own `selector`, and that `mask: null` turns an
inherited mask off. Skipped stories are not affected. The README documents
`color` as optional.

Stories that split an object `mask` between meta and story, such as a meta with
`{ selector: '.a' }` and a story with `{ color: '#00ff00' }`, still capture as
before, since Storybook merges the two objects. Where those parameters are typed
with `ScreenshotParameters`, the half without `selector` is now a type error:
write `selector` in every `mask` object.
