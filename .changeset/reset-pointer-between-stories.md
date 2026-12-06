---
'@storycap-testrun/browser': patch
---

Keep a hover from one story out of the next story's screenshot

Vitest keeps the real mouse where the last story left it, so a story that ran
`userEvent.hover()` in its play function made the next story in the same file
render under the pointer and be captured with its hover styles. The same story
gave a different image depending on which story ran before it.

`screenshot()` now moves the mouse off the page after each capture, and also when
the story is skipped or the capture fails. A hover that a story sets up for
itself still shows in that story's own screenshot.

A story that came right after a hovering story in the same file, and whose
element sat under the pointer, is now captured without the hover style, so its
existing baseline image changes once. Other images are unchanged.
