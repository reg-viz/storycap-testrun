---
'@storycap-testrun/internal': patch
'@storycap-testrun/browser': patch
'@storycap-testrun/node': patch
---

Fail a story whose `screenshot` parameters have the wrong type or an invalid value, and warn when a `mask` or `remove` selector matches nothing

`parameters.screenshot` was not checked at runtime, so a wrong value from a
plain JS story file produced a wrong image while the test passed:
`skip: 'false'` skipped the story, `fullPage: 'false'` captured the full page,
`viewport: '400x300'` was ignored, and `mask: { selector: '.a', color: 'not-a-color' }`
drew no mask. `scale: 'retina'` failed only inside Playwright, with a message
that named neither the story nor the parameter.

Each parameter is now checked before the capture starts, after Storybook merged
the meta's parameters with the story's. A value of the wrong type or an invalid
value fails the story with a `TypeError` such as:

```
Invalid `screenshot.skip` parameter in story "SkipFalseString" (c2--skip-false-string): expected `true` or `false`, got "false".
```

- `parameters.screenshot` itself: an object (`screenshot: false` used to capture
  with every default)
- `skip`, `fullPage`, `omitBackground`: `true` or `false`
- `delay`: a number of milliseconds, `0` or more
- `scale`: `'css'` or `'device'`
- `mask`, `remove`: a non-empty selector; in `@storycap-testrun/browser` it must
  also parse as a CSS selector, and a `mask` color must be a value the CSS
  `background` property accepts (colors and gradients both work)
- `viewport`: an object whose `width` and `height` are integers from 1 to 10000000. `@storycap-testrun/node` checks it too, although it does not apply
  the parameter yet.

`null` still turns any parameter off, a skipped story is checked only for
`skip`, and keys storycap does not know (`skipp`, `fullpage`) are not checked,
since custom hooks may read their own keys from `parameters.screenshot`.

In `@storycap-testrun/browser`, a `mask` or `remove` selector that matches no
element prints a warning that names the story and the selector. The story still
passes, since some stories render an element only under some conditions. The
warning is printed by the Vitest process, once per run for the same message, so
Vitest's default reporter shows it and a story captured by several projects
warns once.

A `mask` object with `color: undefined` or `color: null` now uses the default
color, where the spread of the object used to carry that value over it.
