import { playwright } from '@vitest/browser-playwright';
import { defineProject } from 'vitest/config';

// The hooks read layout, observe intersections and match `:modal`, which
// happy-dom does not implement, so they are tested in Chromium.
export default defineProject({
  test: {
    name: 'browser-dom',
    include: ['src/**/*.browser.test.ts'],
    globals: true,
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      instances: [{ browser: 'chromium' }],
    },
  },
});
