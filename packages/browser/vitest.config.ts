import { configDefaults, mergeConfig } from 'vitest/config';
import { createSharedConfig } from '../../vitest.config.shared';

export default mergeConfig(createSharedConfig({ environment: 'happy-dom' }), {
  test: {
    // Run in Chromium by vitest.browser.config.ts
    exclude: [...configDefaults.exclude, 'src/**/*.browser.test.ts'],
  },
});
