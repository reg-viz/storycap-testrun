---
'@storycap-testrun/browser': patch
---

Write screenshots only next to the paths the Vitest plugin resolved

Any code running on the story page, including the npm packages a story
imports, can call the plugin's browser commands. The take command wrote an
image to whatever path it was given and created the directories on the way,
so such code could write a file anywhere the Vitest process could write. The
move command also moved a taken image onto any file name in its directory.

The take command now writes only a temporary file (`.storycap-<random>.tmp`)
in the directory of a path that `resolveScreenshotFilepath` or the repeat
capture returned, and the move command moves it only onto that path. Any
other path fails the call with `Cannot take a screenshot to "<path>"` or
`Cannot move "<from>" to "<to>"`, and nothing is written. The remove command
now also accepts a repeat capture path, as it already did an output path.
Captures through `screenshot()` are unchanged.
