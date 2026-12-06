---
'@storycap-testrun/browser': minor
---

Add an experimental `layout` option that applies the story's `layout` parameter

`@storybook/addon-vitest` renders a story without the body classes that
Storybook's preview sets from the `layout` parameter, so a `centered` story
was captured in the top-left corner and every story missed the `1rem` padding
of Storybook's default `padded` layout. With `layout: true`, `screenshot()`
adds those classes to `body` while it captures the story, together with the
centering rule Storybook gives `#storybook-root`, and removes both when the
capture ends, whether or not it succeeded. Off by default, so existing images
do not change.
