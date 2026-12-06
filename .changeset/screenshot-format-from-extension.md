---
'@storycap-testrun/internal': patch
'@storycap-testrun/browser': patch
'@storycap-testrun/node': patch
---

Write screenshots in the format their file extension names

The image format was chosen from the `output.file` extension, but only
lowercase JPEG extensions were recognized: `Story.JPG`, `Story.webp` and a name
without an extension all received PNG data under that name.

The extension is now compared case-insensitively, `.webp` writes lossless WebP
(pixel-identical to the PNG it replaces; needs Playwright 1.62 or later), and
`.png` and `.jpg` / `.jpeg` behave as before. Any other extension, or none,
still writes PNG data and prints a warning naming the first such file: once
per run with `@storycap-testrun/browser`, once per story file with
`@storycap-testrun/node`.
