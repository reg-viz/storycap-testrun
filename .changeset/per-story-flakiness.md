---
'@storycap-testrun/internal': minor
'@storycap-testrun/browser': minor
'@storycap-testrun/node': minor
---

Set `flakiness` per story with `parameters.screenshot.flakiness`

`parameters.screenshot.flakiness` was ignored without any message, so a story
that needed its own metrics or retake setting, such as a looping video that
never passes the metrics check, could only get one by branching on
`context.story.parameters` in your own hook.

It now overrides the `flakiness` option passed to `screenshot()` for that
story. Each key set under `metrics` or `retake` replaces the same key of the
option, the other keys keep the option's value, and `null` keeps the option's
value too:

```js
export const LoopingVideo = {
  parameters: {
    screenshot: {
      flakiness: { metrics: { enabled: false }, retake: { enabled: false } },
      mask: 'video',
    },
  },
};
```

A value of the wrong type, such as `retries: '3'`, fails the story with a
`TypeError` naming the story and the parameter. The minimum retry counts are
checked on the merged value, so `retake: { retries: 1 }` fails the story while
retake is enabled.
