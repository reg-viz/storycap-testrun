import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import storycap from '@storycap-testrun/browser/vitest-plugin';
import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig, defineProject } from 'vitest/config';

const dirname =
  typeof __dirname !== 'undefined'
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

// Set only by scripts/check-cross-browser.js, so the images scripts/e2e.js
// sends to the visual regression test stay Chromium's.
const browser = process.env.E2E_BROWSER ?? 'chromium';

const screenshotFile = (context) =>
  path.join(
    context.file
      .slice(`stories${path.sep}`.length)
      .replaceAll('.stories.js', ''),
    `${context.name}.png`,
  );

const project = ({ name, viewport, storybookViewport, dir, contextOptions }) =>
  defineProject({
    extends: true,
    plugins: [
      storybookTest({
        // The location of your Storybook config, main.js|ts
        configDir: path.join(dirname, '.storybook'),
        // This should match your package.json script to run Storybook
        // The --ci flag will skip prompts and not open a browser
        storybookScript: 'pnpm storybook --ci',
      }),
      storycap({
        viewport,
        storybookViewport,
        output: {
          ...(dir != null && {
            dir: path.join(process.cwd(), '__screenshots__', dir),
          }),
          file: screenshotFile,
        },
      }),
    ],
    test: {
      name,
      // Enable browser mode
      browser: {
        enabled: true,
        // Make sure to install Playwright
        provider: playwright(
          contextOptions == null ? undefined : { contextOptions },
        ),
        headless: true,
        // addon-vitest turns both off when the root config enables browser
        // mode, and Vitest refuses CDP sessions, which storycap uses for the
        // stability metrics, without both. Set on each project that uses
        // storycap, as the README requires, so the run does not depend on
        // where browser mode is on.
        api: { allowWrite: true, allowExec: true },
        instances: [{ browser }],
      },
      setupFiles: ['./.storybook/vitest.setup.ts'],
    },
  });

export default defineConfig({
  plugins: [react()],
  test: {
    // Use `workspace` field in Vitest < 3.2
    projects: [
      project({
        name: 'storybook',
        viewport: { width: 1280, height: 720 },
        // Changes only the images of stories that set a Storybook viewport.
        storybookViewport: true,
      }),
      // A viewport larger than the Playwright context viewport, and a scale
      // factor other than 1, are the two configurations where a capture can be
      // cropped without any error being raised.
      project({
        name: 'storybook-wide',
        viewport: { width: 1600, height: 1080 },
        dir: 'wide',
      }),
      project({
        name: 'storybook-hidpi',
        viewport: { width: 1280, height: 720 },
        dir: 'hidpi',
        contextOptions: { deviceScaleFactor: 2 },
      }),
    ],
  },
});
