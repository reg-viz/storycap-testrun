---
'@storycap-testrun/internal': minor
'@storycap-testrun/browser': minor
'@storycap-testrun/node': minor
---

Add strict mode, warn about misspelled `screenshot` parameters, and print the warnings of a run as one summary

- **Misspelled parameters.** A key of `parameters.screenshot` close to a
  parameter name, such as `skipp` or `fullpage`, now produces a warning that
  names the story and the parameter it was probably meant to be. Other unknown
  keys are still not checked, since custom hooks may read their own keys.
- **Strict mode.** The new `strict` option, or the `STORYCAP_STRICT`
  environment variable (any value but `0`, `false` or an empty one; it wins
  over the option), fails a story
  on what is otherwise a warning: a misspelled parameter, or a `mask` or
  `remove` selector that matches no element. Wrong types and invalid values
  still fail without it.
- **Per-story opt-out.** `parameters.screenshot.checks` turns a warning off for
  one story, in strict mode too:
  `checks: { unmatchedSelector: false, misspelledKey: false }`.
- **Browser: one summary per run.** The warnings of these checks are no
  longer printed while the story runs. The Vitest plugin collects them and prints one summary after
  Vitest's own summary, which also shows under the `agent` and `minimal`
  reporters that Vitest picks for coding agents. It writes the same list to
  `warnings.json` in a diagnostics directory, `__storycap_diagnostics__` by
  default, set with the new plugin option `diagnostics.dir`. A run without
  warnings prints nothing and removes the file.
- **Node: per-story warnings.** `@storycap-testrun/node` now also warns about
  a `mask` or `remove` selector that matches no element. Each warning is
  written to stderr with a `[storycap-testrun]` prefix while the story is
  captured.
- **Warning text.** Each warning, the no-match selector one included, now ends
  with the `checks` setting that turns it off for the story.

Other warnings, such as an unsupported image extension or a capture taken
with requests still in flight, are printed as before and are not part of the
summary or strict mode.

For adapter implementors: `ScreenshotAdapter` gets the optional
`reportWarning(warning)`, which receives the warnings of the checks above with
the check's name and the story, and `readStrictEnvironment()`. An adapter
without `reportWarning` gets these warnings through `warn(message)`, which
still prints the other warnings.

Screenshots and their paths do not change. Each README has a new section for
coding agents on where these reports appear and how to act on them.
