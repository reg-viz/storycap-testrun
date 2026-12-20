import { afterEach, describe, expect, test } from 'vitest';
import type { BrowserScreenshotContext } from '../context';
import { createAnimationsHook } from './animation';

const ctx: BrowserScreenshotContext = {
  id: 'story--id',
  file: 'Story.stories.tsx',
  name: 'Story',
  displayName: 'Story',
  testName: '',
};

const hook = createAnimationsHook();

const style = (selector: string) =>
  getComputedStyle(document.querySelector(selector)!);

afterEach(async () => {
  await hook.teardown!(undefined as never, ctx);
  document.head.querySelectorAll('style[data-test]').forEach((el) => {
    el.remove();
  });
  document.body.innerHTML = '';
});

const addStyle = (css: string) => {
  const el = document.createElement('style');
  el.dataset['test'] = '';
  el.textContent = css;
  document.head.appendChild(el);
};

describe('createAnimationsHook', () => {
  test('ends an animation with fill-mode forwards in its end state', async () => {
    addStyle(
      '@keyframes show { from { opacity: 0 } to { opacity: 1 } } .box { opacity: 0; animation: show 10s forwards }',
    );
    document.body.innerHTML = '<div class="box"></div>';
    expect(Number(style('.box').opacity)).toBeLessThan(1);

    await hook.setup!(undefined as never, ctx);

    expect(style('.box').opacity).toBe('1');
  });

  test('shows the end value of a transition at once', async () => {
    document.body.innerHTML =
      '<div class="box" style="width:10px;transition:width 10s linear"></div>';
    expect(style('.box').width).toBe('10px');

    await hook.setup!(undefined as never, ctx);
    document.querySelector<HTMLElement>('.box')!.style.width = '200px';

    expect(style('.box').width).toBe('200px');
  });

  test.each(['postCapture', 'teardown'] as const)(
    '%s lets animations run again',
    async (phase) => {
      addStyle('.box { animation: spin 10s infinite }');
      document.body.innerHTML = '<div class="box"></div>';

      await hook.setup!(undefined as never, ctx);
      expect(style('.box').animationDuration).toBe('0s');

      await hook[phase]!(undefined as never, ctx, '/out/Story.png');
      expect(style('.box').animationDuration).toBe('10s');
    },
  );
});
