import path from 'node:path';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import storycap from '@storycap-testrun/browser/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import type { UserConfig } from 'vite';
import { defineConfig } from 'vitest/config';
import { createRegressionCommands } from './src/commands.js';
import { outputFile, VIEWPORT } from './src/expectations.js';

const outputDir = path.join(import.meta.dirname, '__screenshots__');

// The storycap plugin's types load Vitest 5, the version the packages are
// developed with, and both Vitest versions declare the `test` key of Vite's
// config. The values typed by this project's Vitest 4 are cast for that.
const config: UserConfig = defineConfig({
  plugins: [
    storybookTest({ configDir: path.join(import.meta.dirname, '.storybook') }),
    storycap({
      viewport: VIEWPORT,
      output: { dir: outputDir, file: outputFile },
    }),
  ],
  test: {
    name: 'regression',
    globalSetup: ['./src/global-setup.ts'],
    browser: {
      enabled: true,
      provider: playwright() as never,
      headless: true,
      instances: [{ browser: 'chromium' }],
      commands: createRegressionCommands(outputDir) as never,
    },
    setupFiles: ['./.storybook/vitest.setup.ts'],
  },
});

export default config;
