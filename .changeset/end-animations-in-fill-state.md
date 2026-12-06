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
`forwards` or `both`. Such an element is now captured in the state the
animation ends in. An infinite animation with one of these fill modes, which
was captured in its base style before, is now captured as at the end of an
iteration (for `animation-direction: normal`, its `to` keyframe). Animations without a fill mode, or with `backwards`, end in
their base style as before, so spinners and other infinite animations without
a fill mode are captured as before. Transitions still jump to their end value.
