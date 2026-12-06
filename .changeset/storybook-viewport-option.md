---
'@storycap-testrun/browser': minor
---

Add a `storybookViewport` plugin option to capture a story at the viewport Storybook sets for it

`@storybook/addon-vitest` renders a story with
`globals: { viewport: { value: 'mobile1' } }` in a 320x568 frame, and storycap
then resized the frame to the plugin's `viewport` before the capture. The
image showed a 1280x720 layout with values the story had read at 320 px, such
as `window.innerWidth`.

With `storybookViewport: true`, a story that sets a Storybook viewport is
captured at the size of the frame addon-vitest rendered it in:

```js
storycap({
  viewport: { width: 1280, height: 720 },
  storybookViewport: true,
});
```

A story has one when addon-vitest applies it: the `viewport` global, or else
`parameters.viewport.defaultViewport` on Storybook 9 and 10, unless
`parameters.viewport.disable` is set. The story's
`parameters.screenshot.viewport` still wins, and a dimension it leaves out
comes from the Storybook viewport. Stories without a Storybook viewport, and
stories whose viewport addon-vitest does not apply (it keeps its 1200x900
default frame), are captured at the plugin's `viewport` as before.

The option is off by default, so no image changes until you turn it on. When
`.storybook/preview` sets `parameters.viewport.defaultViewport`, turning it on
changes the images of every story.
