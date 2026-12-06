---
'@storycap-testrun/internal': patch
'@storycap-testrun/browser': patch
'@storycap-testrun/node': patch
---

Place the built-in mask after user `preCapture` hooks have run

The `mask` parameter's overlays were positioned before user hooks ran their
`preCapture`. When a user `preCapture` changed the layout (for example by
inserting a banner above the masked element), the overlay stayed where the
element used to be and the element was captured unmasked.

The masking hook's `preCapture` now runs after all user `preCapture` hooks, so
the overlays are placed from the final layout right before the capture. The
overlays are still removed before user `postCapture` hooks run. Stories without
user hooks capture exactly as before.
