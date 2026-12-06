import type { ScreenshotAdapter } from '@storycap-testrun/internal';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { applyStoryLayout, withStoryLayout } from './layout';

const ROOT_ATTRIBUTE = 'data-storycap-story-root';

describe('applyStoryLayout', () => {
  let root: HTMLDivElement;

  beforeEach(() => {
    // The wrappers of Storybook's `previewBody` come before the story root.
    const wrapper = document.createElement('div');
    wrapper.className = 'sb-preparing-story sb-wrapper';
    root = document.createElement('div');
    document.body.append(wrapper, root);
  });

  afterEach(() => {
    document.body.replaceChildren();
    document.body.className = '';
    document.head.replaceChildren();
  });

  test.each([
    ['centered', 'sb-show-main sb-main-centered'],
    ['padded', 'sb-show-main sb-main-padded'],
    ['fullscreen', 'sb-show-main sb-main-fullscreen'],
    [undefined, 'sb-show-main sb-main-padded'],
    [null, 'sb-show-main'],
    ['none', 'sb-show-main'],
    ['unknown', 'sb-show-main'],
    [42, 'sb-show-main'],
  ])('lays out %j with the body classes %j', (layout, className) => {
    const restore = applyStoryLayout(layout);

    expect(document.body.className).toBe(className);

    restore();

    expect(document.body.className).toBe('');
  });

  test('marks the story root for the centering rule, not a Storybook wrapper', () => {
    const restore = applyStoryLayout('centered');

    expect(root.hasAttribute(ROOT_ATTRIBUTE)).toBe(true);
    expect(document.querySelectorAll(`[${ROOT_ATTRIBUTE}]`)).toHaveLength(1);
    const style = document.getElementById('::x-storycap-layout');
    expect(style?.textContent).toContain(
      `.sb-show-main.sb-main-centered > [${ROOT_ATTRIBUTE}]`,
    );
    expect(style?.textContent).toContain('margin: auto');

    restore();

    expect(root.hasAttribute(ROOT_ATTRIBUTE)).toBe(false);
    expect(document.getElementById('::x-storycap-layout')).toBeNull();
  });

  test('skips a portal root that a decorator added before the story root', () => {
    // A decorator that adds `#modal-root` once leaves it in `body`, so the
    // root of every later story in the file is appended after it.
    const portal = document.createElement('div');
    portal.id = 'modal-root';
    root.before(portal);

    const restore = applyStoryLayout('centered');

    expect(portal.hasAttribute(ROOT_ATTRIBUTE)).toBe(false);
    expect(root.hasAttribute(ROOT_ATTRIBUTE)).toBe(true);

    restore();
  });

  test('keeps body classes that were there before', () => {
    document.body.className = 'sb-show-main theme-dark';

    const restore = applyStoryLayout('padded');

    expect(document.body.className).toBe(
      'sb-show-main theme-dark sb-main-padded',
    );

    restore();

    expect(document.body.className).toBe('sb-show-main theme-dark');
  });

  test('applies the body classes when the story root is missing', () => {
    document.body.replaceChildren();

    const restore = applyStoryLayout('centered');

    expect(document.body.className).toBe('sb-show-main sb-main-centered');

    restore();

    expect(document.body.className).toBe('');
  });
});

describe('withStoryLayout', () => {
  afterEach(() => {
    document.body.className = '';
    document.head.replaceChildren();
  });

  type Adapter = ScreenshotAdapter<unknown, unknown, any>;

  const createAdapter = () =>
    ({
      prepareCapture: vi.fn<NonNullable<Adapter['prepareCapture']>>(
        async () => {
          expect(document.body.className).toBe('sb-show-main sb-main-centered');
        },
      ),
      cleanupCapture: vi.fn<NonNullable<Adapter['cleanupCapture']>>(
        async () => {
          expect(document.body.className).toBe('');
        },
      ),
    }) as unknown as Adapter;

  test('lays the story out before the adapter prepares the capture, and undoes it before the adapter cleans up', async () => {
    const adapter = createAdapter();
    const wrapped = withStoryLayout(adapter, 'centered');
    const context = { id: 'a', name: 'A' } as any;

    await wrapped.prepareCapture?.({}, context, null);

    expect(adapter.prepareCapture).toHaveBeenCalledWith({}, context, null);
    expect(document.body.className).toBe('sb-show-main sb-main-centered');

    await wrapped.cleanupCapture?.({}, context);

    expect(adapter.cleanupCapture).toHaveBeenCalledWith({}, context);
    expect(document.body.className).toBe('');
  });

  test('undoes the layout when the adapter cleanup fails', async () => {
    const adapter = createAdapter();
    vi.mocked(adapter.cleanupCapture!).mockRejectedValueOnce(
      new Error('restore failed'),
    );
    const wrapped = withStoryLayout(adapter, 'centered');

    await wrapped.prepareCapture?.({}, {} as any, null);
    await expect(wrapped.cleanupCapture?.({}, {} as any)).rejects.toThrow(
      'restore failed',
    );

    expect(document.body.className).toBe('');
    expect(document.getElementById('::x-storycap-layout')).toBeNull();
  });
});
