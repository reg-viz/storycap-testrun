---
'@storycap-testrun/browser': patch
---

Name the fix when the storycap plugin is missing or `screenshot()` is not awaited

Without `storycap()` in the Vitest project's plugins, every story failed with
`TypeError: i.__storycap_resetPointer is not a function`, which names a
minified internal command rather than the plugin. `screenshot()` now fails
with an error that names the story, the missing commands, and says to add
`storycap()` from `@storycap-testrun/browser/vitest-plugin` to the project's
`plugins`.

When the hook calling `screenshot()` neither awaited nor returned it, every
test passed and no image was written, so a visual regression step saw nothing
to compare. `screenshot()` now fails a test that finishes while its capture is
still running, with an error that names the story and shows the awaited call.
A hook that times out keeps Vitest's own timeout error. Setups that await or
return `screenshot()` are unchanged.
