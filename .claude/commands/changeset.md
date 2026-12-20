---
allowed-tools: Bash(git diff:*), Write, Read, Grep, Glob
argument-hint: [patch|minor|major] (optional)
description: Write a changeset for the current branch, picking patch, minor or major
---

Changed files:
!`git diff --name-status main...HEAD`

Write one changeset file, `.changeset/<short-kebab-name>.md`, for what this branch changes in the published packages under `packages/`. List only the packages whose users see a change: their behavior, API or README. If nothing a user of a published package sees changed (tests, `regression/`, `examples/`, CI, docs outside the packages), write no changeset and say so.

Use the version type given as an argument ($1). Otherwise pick it by these criteria and state the reason in one line:

- **major**: a user must change their code, config or setup to keep what they had: a removed or renamed export or option, a changed signature or return type, a dropped Storybook, Vitest, test-runner or Node version, or a new default that changes correct images or paths.
- **minor**: something new a user can opt into without changing anything else: a new export, option, hook or check. An optional member of an exported type that only the packages' own adapters use, and that changes nothing when left out, is a patch.
- **patch**: a fix or an internal change that keeps the public API and the defaults, including README changes in a package. A fix that changes images only where they were wrong is a patch too; its changeset names those images.

The body is one paragraph for the changelog, written for users: what changed, what it fixes or adds (with the issue number), and which images change, if any. Follow the files already in `.changeset/`:

```markdown
---
'@storycap-testrun/browser': patch
---

Wait for images and web fonts in every browser before the capture (issue #123). ...
```
