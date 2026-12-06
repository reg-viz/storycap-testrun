---
'@storycap-testrun/node': patch
---

Cover masked elements on a scrolled page, in a modal dialog or popover, and inside scroll containers

The same fix as `@storycap-testrun/browser` received. `mask` placed its box at
the element's viewport position as if it were a position in the page, and
always inside `<body>`. Three cases left the element uncovered, with no error:

- After the page had scrolled (for example in a play function), the box landed
  that many pixels above the element.
- An element in a dialog opened with `showModal()`, or in an open popover, is
  painted above any `z-index`, so it stayed visible over the box.
- An element hidden by a scroll container got a box over blank space where its
  layout position was.

The box is now positioned from where its containing block actually is, is
placed inside the modal dialog or popover that holds the element, and covers
only the part of the element that its clipping ancestors leave visible. A fully
hidden element gets no box. A mask that already covered its element is drawn
exactly as before.
