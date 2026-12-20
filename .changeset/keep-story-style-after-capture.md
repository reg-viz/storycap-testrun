---
'@storycap-testrun/browser': patch
---

Leave the inline style of sticky and fixed elements as the story's own code last rendered it after a full-page capture (issue #500). The capture put the whole `style` attribute back from before it started, so a style the story wrote during the capture (from an `IntersectionObserver`, a timer or an animation frame; `scroll` listeners are stopped during the capture) was lost: a button the story had made opaque was translucent again and an element it had hidden was visible again, and the retake loop's next take drew that page. The capture now puts back only the properties it wrote (`position`, `top`, `right`, `bottom`, `left`), and leaves one the story has written since without `!important`.
