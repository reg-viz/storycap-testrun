import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      'packages/internal',
      'packages/browser',
      'packages/browser/vitest.browser.config.ts',
      'packages/node',
    ],
  },
});
