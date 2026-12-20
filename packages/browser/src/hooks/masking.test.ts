import { afterEach, describe, expect, test, vi } from 'vitest';
import type { BrowserScreenshotContext } from '../context';
import { clipRect, createMaskingHook } from './masking';

// The hook against real layout is tested in Chromium
// (masking.browser.test.ts). happy-dom has no layout and its
// IntersectionObserver never notifies, which is what a page that renders no
// frame looks like to the hook.

const ctx: BrowserScreenshotContext = {
  id: 'story--id',
  file: 'Story.stories.tsx',
  name: 'Story',
  displayName: 'Story',
  testName: '',
};

const rect = (x: number, y: number, width: number, height: number) =>
  new DOMRect(x, y, width, height);

describe('clipRect', () => {
  test('keeps the own rect when nothing was reported', () => {
    const own = rect(10.5, 20.25, 99.2, 30);

    expect(clipRect(own, undefined)).toBe(own);
  });

  test('keeps the own rect when the visible part is off by a rounding error', () => {
    const own = rect(10.5, 20.25, 99.2, 30);

    expect(clipRect(own, rect(10.515625, 20.25, 99.1, 30))).toBe(own);
  });

  test('narrows the rect to the visible part beyond the tolerance', () => {
    expect(clipRect(rect(2, 82, 300, 80), rect(2, 82, 300, 20))).toEqual({
      top: 82,
      left: 2,
      width: 300,
      height: 20,
    });
  });

  test('narrows every side that is clipped', () => {
    expect(clipRect(rect(0, 0, 100, 100), rect(10, 20, 60, 50))).toEqual({
      top: 20,
      left: 10,
      width: 60,
      height: 50,
    });
  });
});

describe('createMaskingHook', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  test('masks every element after 1 s when no intersection is reported', async () => {
    vi.useFakeTimers();
    document.body.innerHTML =
      '<div class="secret"></div><div class="secret"></div>';
    const hook = createMaskingHook({ selector: '.secret', color: 'red' });

    let done = false;
    const pending = hook.preCapture!(undefined as never, ctx).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(999);
    expect(done).toBe(false);
    expect(document.querySelectorAll('x-storycap-mask')).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(document.querySelectorAll('x-storycap-mask')).toHaveLength(2);
  });
});
