import { afterEach, describe, expect, test } from 'vitest';
import type { BrowserScreenshotContext } from '../context';
import { createRemovalHook } from './removal';

const ctx: BrowserScreenshotContext = {
  id: 'story--id',
  file: 'Story.stories.tsx',
  name: 'Story',
  displayName: 'Story',
  testName: '',
};

const hook = createRemovalHook('.ad');

afterEach(() => {
  document.body.innerHTML = '';
});

describe('createRemovalHook', () => {
  test.each(['setup', 'preCapture'] as const)(
    '%s removes every matching element and keeps the rest',
    async (phase) => {
      document.body.innerHTML =
        '<div class="ad"></div><p>kept</p><section><div class="ad"></div></section>';

      await hook[phase]!(undefined as never, ctx);

      expect(document.querySelectorAll('.ad')).toHaveLength(0);
      expect(document.body.innerHTML).toBe('<p>kept</p><section></section>');
    },
  );
});
