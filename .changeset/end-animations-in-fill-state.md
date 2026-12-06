---
'@storycap-testrun/browser': patch
'@storycap-testrun/node': patch
---

Capture elements shown by a CSS animation with `animation-fill-mode: forwards` or `both` in their end state

The built-in animation hook removed every CSS animation with
`animation: none`, so an element that a `forwards` or `both` animation makes
visible (a toast, an entrance animation) kept its hidden base style and was
captured invisible. The hook now ends animations at once with
`animation-duration: 0s` and `animation-delay: 0s` instead.

Screenshots change only for stories with an animation whose fill mode is
`forwards` or `both`:

- A finite animation was captured in the element's base style, and is now
  captured in the state the animation ends in.
- An infinite animation was captured in the element's base style, a frame the
  page never shows, and is now captured as at the end of an iteration (for
  `animation-direction: normal`, its last keyframe).

Other screenshots do not change. Infinite animations without a fill mode, such
as spinners, are still captured in their base style, and so are finite
animations without a fill mode or with `backwards`. Transitions still jump to
their end value.
