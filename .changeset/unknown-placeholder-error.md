---
'@storycap-testrun/internal': patch
'@storycap-testrun/browser': patch
'@storycap-testrun/node': patch
---

Fail a story whose string `output.file` holds a placeholder the package does
not support

A placeholder the package does not know used to stay in the path as literal
text, so a template moved from `@storycap-testrun/node` to
`@storycap-testrun/browser` wrote every screenshot under a directory named
`[title]`, and one moved the other way wrote under `[file]`, while the tests
passed. Now any name in square brackets in a string `output.file` that is not a
supported placeholder makes the story fail with an error that lists the
placeholders the package supports:

```
Unknown placeholder [title] in `output.file` "[title]/[name].png". Supported placeholders: [id], [file], [name], [displayName], [testName]. To write brackets literally, pass a function as `output.file`.
```

Only the template is checked: a placeholder value holding brackets, such as a
story file under `app/[slug]/` with the default `[file]/[name].png`, is written
as before. A template that uses only supported placeholders writes the same
paths as before. An `output.file` function is not checked, so it can still
return a path with brackets.
