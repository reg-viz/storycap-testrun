import path from 'node:path';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import storycap from '@storycap-testrun/browser/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import type { UserConfig } from 'vite';
import { defineConfig } from 'vitest/config';
import { createRegressionCommands } from './src/commands.js';
import { outputFile, VIEWPORT } from './src/expectations.js';
import { DIAGNOSTICS_DIR } from './src/warnings.js';

type ProjectOptions = {
  name: string;
  /** Storybook tags that pick the project's stories */
  tags?: { include?: string[]; exclude?: string[] };
  hookTimeout?: number;
  deviceScaleFactor?: number;
};

// The storycap plugin's types load Vitest 5, the version the packages are
// developed with, and both Vitest versions declare the `test` key of Vite's
// config. The values typed by this project's Vitest 4 are cast for that.
const project = ({
  name,
  tags,
  hookTimeout,
  deviceScaleFactor,
}: ProjectOptions): never => {
  const outputDir = path.join(import.meta.dirname, '__screenshots__', name);
  return {
    plugins: [
      storybookTest({
        configDir: path.join(import.meta.dirname, '.storybook'),
        ...(tags != null && { tags }),
      }),
      storycap({
        viewport: VIEWPORT,
        output: { dir: outputDir, file: outputFile },
        diagnostics: { dir: DIAGNOSTICS_DIR },
      }),
    ],
    test: {
      name,
      ...(hookTimeout != null && { hookTimeout }),
      browser: {
        enabled: true,
        provider: playwright(
          deviceScaleFactor == null
            ? undefined
            : { contextOptions: { deviceScaleFactor } },
        ),
        headless: true,
        instances: [{ browser: 'chromium' }],
        commands: createRegressionCommands(outputDir),
      },
      setupFiles: ['./.storybook/vitest.setup.ts'],
    },
  } as never;
};

const config: UserConfig = defineConfig({
  test: {
    // Once for every project: it builds the Storybook the native screenshots
    // are taken of.
    globalSetup: ['./src/global-setup.ts'],
    projects: [
      // Stories tagged for another project are left to it.
      project({ name: 'chromium', tags: { exclude: ['dpr-1.5'] } }),
      // Device pixel ratio 1.5. The native screenshot takes the ratio from
      // the page.
      project({
        name: 'dpr-1.5',
        tags: { include: ['dpr-1.5'] },
        deviceScaleFactor: 1.5,
      }),
    ],
  },
});

export default config;
