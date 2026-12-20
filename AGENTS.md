# AGENTS.md

Guidance for coding agents in this repository. It holds only what no config, lint or test enforces.

## Commands

```bash
pnpm install
pnpm build                   # before lint and every test, and again after changing a package
pnpm lint                    # also type-checks
pnpm test:unit
pnpm test:regression
pnpm test:e2e
```

- Run `pnpm build` before `pnpm lint` and before any test, and again after changing a package's source. The packages import each other through `dist`, `pnpm lint` type-checks against it, and `regression/` and `examples/` capture with the built `packages/browser` (`packages/node` in `examples/v8-react`). Without a build, lint fails with "Cannot find module '@storycap-testrun/internal'", and a stale `dist` silently tests the old code.
- `pnpm test:unit` runs `packages/browser/src/**/*.browser.test.ts` in Chromium, so it needs `pnpm exec playwright install chromium`.
- One regression story: `pnpm test:regression stories/Masks.stories.ts -t "In Modal Dialog"`. `regression/README.md` has the rest.
- One example: `pnpm test:e2e v10-react-vite`. Each example under `examples/` has its own lockfile, which the script installs.
- Firefox or WebKit: `E2E_BROWSER=firefox pnpm test` in `examples/v10-react-vite` after `pnpm install` and `pnpm exec playwright install firefox webkit` there; no other example reads it. CI's Cross-browser capture job runs `node scripts/check-cross-browser.js`, which runs it in all three browsers and compares image sizes with Chromium's.

## Policies

- **Defaults stay put.** A change to the default output paths or the default rendering ships as an opt-in option, not as a new default. Tools like reg-suit match images by relative path, so a new default turns every user's images into diffs. An error for invalid input is fine, since it changes no existing image.
- **`@storycap-testrun/node` gets little maintenance.** Do not add node-only features or docs by default; offer node parity as an option. A fix in `@storycap-testrun/internal` still reaches node.
- **A capture fix comes with a regression story.** A fix to capture behavior in `@storycap-testrun/browser` adds a story under `regression/` that fails without the fix. `regression/README.md` has the steps.

## Release

Versions and changelogs come from [changesets](https://github.com/changesets/changesets). A change that users of a published package see (its behavior, API or README) adds a file under `.changeset/`. `pnpm changelog` asks for it interactively; `.claude/commands/changeset.md` has the criteria for patch, minor and major and the file's form.
