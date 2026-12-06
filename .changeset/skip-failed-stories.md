---
'@storycap-testrun/internal': minor
'@storycap-testrun/browser': minor
'@storycap-testrun/node': minor
---

Do not capture a story whose test failed, and add a `captureFailed` option to capture it anyway

A story whose play function threw was still captured, and the image of its
broken state was written to the output directory. In a flow that compares or
updates baselines from that directory, it could replace a good baseline or show
up as a visual diff unrelated to the real failure.

`screenshot()` now returns without capturing such a story, and writes no file
for it:

- In `@storycap-testrun/browser`, when the Vitest test already failed as
  `afterEach` runs: the play function threw, an assertion failed
  (`expect.soft` included), or the test timed out. With `--retry`, only the
  attempt that is ending counts, so a story that passes on a retry is captured
  from that attempt.
- In `@storycap-testrun/node`, when `@storybook/test-runner` calls `postVisit`
  with `hasFailure: true`, which it does after the play function threw
  (`@storybook/test-runner` 0.21.0 and later; earlier versions capture every
  story as before).

An image an earlier run wrote at the same path is removed, so it is not
compared as this run's result, unless the story sets `skip: true`.

Set the new `captureFailed` option to `true` to capture failed stories as
before, for example to see the broken state while debugging:

```ts
await screenshot(page, context, { captureFailed: true });
```

`ScreenshotAdapter` gets an optional `hasFailed(context)`, which both adapters
implement.
