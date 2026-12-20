import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { BrowserScreenshotContext } from '../context';
import { createMaskingHook } from './masking';

const ctx: BrowserScreenshotContext = {
  id: 'story--id',
  file: 'Story.stories.tsx',
  name: 'Story',
  displayName: 'Story',
  testName: '',
};

type Box = { top: number; left: number; width: number; height: number };

const box = (rect: DOMRectReadOnly): Box => ({
  top: rect.top,
  left: rect.left,
  width: rect.width,
  height: rect.height,
});

const html = (markup: string): void => {
  document.body.innerHTML = markup;
};

const element = (selector: string): HTMLElement =>
  document.querySelector<HTMLElement>(selector)!;

const masks = () =>
  Array.from(document.querySelectorAll<HTMLElement>('x-storycap-mask'));

const maskStyle = (mask: HTMLElement) => ({
  top: mask.style.top,
  left: mask.style.left,
  width: mask.style.width,
  height: mask.style.height,
});

const hook = createMaskingHook({ selector: '.secret', color: 'red' });

beforeEach(() => {
  document.body.style.margin = '0';
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.querySelectorAll('dialog').forEach((dialog) => dialog.close());
  document.body.innerHTML = '';
  window.scrollTo(0, 0);
});

describe('createMaskingHook', () => {
  test('covers an unclipped element with its own rect', async () => {
    html(
      '<div class="secret" style="position:absolute;left:10.5px;top:20.25px;width:99.2px;height:30px"></div>',
    );

    await hook.preCapture!(undefined as never, ctx);

    expect(masks().map(maskStyle)).toEqual([
      { top: '20.25px', left: '10.5px', width: '100px', height: '30px' },
    ]);
    expect(masks()[0]!.parentElement).toBe(document.body);
    expect(masks()[0]!.style.background).toBe('red');
  });

  test('places the mask at the element on a scrolled page', async () => {
    html(`
      <div style="height:3000px"></div>
      <div class="secret" style="position:absolute;left:100px;top:1000px;width:200px;height:100px"></div>`);
    window.scrollTo(0, 900);

    await hook.preCapture!(undefined as never, ctx);

    expect(masks().map(maskStyle)).toEqual([
      { top: '1000px', left: '100px', width: '200px', height: '100px' },
    ]);
    expect(box(masks()[0]!.getBoundingClientRect())).toEqual({
      top: 100,
      left: 100,
      width: 200,
      height: 100,
    });
  });

  test('masks an element below the viewport of a page that is not scrolled', async () => {
    html(`
      <div style="height:6000px"></div>
      <div class="secret" style="position:absolute;left:0;top:5000px;width:10px;height:10px"></div>`);

    await hook.preCapture!(undefined as never, ctx);

    expect(masks().map(maskStyle)).toEqual([
      { top: '5000px', left: '0px', width: '10px', height: '10px' },
    ]);
  });

  test('puts the mask inside the modal dialog that holds the element', async () => {
    html(`
      <dialog style="padding:20px;border:0;margin:0;top:240px;left:480px">
        <div class="secret" style="width:300px;height:38px"></div>
      </dialog>`);
    document.querySelector('dialog')!.showModal();

    await hook.preCapture!(undefined as never, ctx);

    expect(masks()).toHaveLength(1);
    expect(masks()[0]!.parentElement).toBe(element('dialog'));
    expect(box(masks()[0]!.getBoundingClientRect())).toEqual(
      box(element('.secret').getBoundingClientRect()),
    );
  });

  test('puts the mask inside the open popover that holds the element', async () => {
    html(`
      <div popover="manual" style="margin:0;top:10px;left:10px">
        <div class="secret" style="width:50px;height:20px"></div>
      </div>`);
    element('[popover]').showPopover();

    await hook.preCapture!(undefined as never, ctx);

    expect(masks()[0]!.parentElement).toBe(element('[popover]'));
    expect(box(masks()[0]!.getBoundingClientRect())).toEqual(
      box(element('.secret').getBoundingClientRect()),
    );
  });

  test('keeps the mask in the body for a dialog opened without showModal', async () => {
    html(`
      <dialog style="margin:0;top:10px;left:10px">
        <div class="secret" style="width:50px;height:20px"></div>
      </dialog>`);
    document.querySelector('dialog')!.show();

    await hook.preCapture!(undefined as never, ctx);

    expect(masks()[0]!.parentElement).toBe(document.body);
    expect(box(masks()[0]!.getBoundingClientRect())).toEqual(
      box(element('.secret').getBoundingClientRect()),
    );
  });

  test('draws no mask for an element its scroll container hides', async () => {
    html(`
      <div style="width:400px;height:200px;overflow:auto">
        <div style="height:600px"></div>
        <div class="secret" style="width:300px;height:38px"></div>
      </div>`);

    await hook.preCapture!(undefined as never, ctx);

    expect(masks()).toEqual([]);
  });

  test('covers only the part of the element its container leaves visible', async () => {
    html(`
      <div style="position:absolute;top:0;left:0;width:400px;height:102px;overflow:hidden">
        <div class="secret" style="position:absolute;top:82px;left:2px;width:300px;height:80px"></div>
      </div>`);

    await hook.preCapture!(undefined as never, ctx);

    expect(masks().map(maskStyle)).toEqual([
      { top: '82px', left: '2px', width: '300px', height: '20px' },
    ]);
  });

  test('masks an element its clipping parent does not clip, since it escapes it', async () => {
    html(`
      <div style="width:100px;height:100px;overflow:hidden">
        <div class="secret" style="position:fixed;top:50px;left:50px;width:200px;height:200px"></div>
      </div>`);

    await hook.preCapture!(undefined as never, ctx);

    expect(masks().map(maskStyle)).toEqual([
      { top: '50px', left: '50px', width: '200px', height: '200px' },
    ]);
  });

  test('masks every matching element', async () => {
    html(`
      <div class="secret" style="position:absolute;top:0;left:0;width:10px;height:10px"></div>
      <div style="position:absolute;top:0;left:0;width:100px;height:100px;overflow:hidden">
        <div class="secret" style="position:absolute;top:500px;left:0;width:10px;height:10px"></div>
      </div>
      <div class="secret" style="position:absolute;top:0;left:20px;width:10px;height:10px"></div>`);

    await hook.preCapture!(undefined as never, ctx);

    expect(masks().map((mask) => mask.style.left)).toEqual(['0px', '20px']);
  });

  test('masks the whole element when no intersection is reported in time', async () => {
    // Stands in for a page that renders no frame, such as a background tab,
    // where the first notification never arrives.
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.useFakeTimers();
    html(`
      <div style="position:absolute;top:0;left:0;width:10px;height:10px;overflow:hidden">
        <div class="secret" style="position:absolute;left:4px;top:8px;width:20px;height:10px"></div>
      </div>`);

    const pending = hook.preCapture!(undefined as never, ctx);
    await vi.advanceTimersByTimeAsync(1000);
    await pending;

    expect(masks().map(maskStyle)).toEqual([
      { top: '8px', left: '4px', width: '20px', height: '10px' },
    ]);
  });

  test('does nothing when no element matches', async () => {
    html('<div></div>');

    await hook.preCapture!(undefined as never, ctx);

    expect(masks()).toEqual([]);
  });

  test.each(['postCapture', 'teardown'] as const)(
    '%s removes masks from the body and from dialogs',
    async (phase) => {
      html(`
        <dialog><div class="secret" style="width:10px;height:10px"></div></dialog>
        <div class="secret" style="width:10px;height:10px"></div>`);
      document.querySelector('dialog')!.showModal();

      await hook.preCapture!(undefined as never, ctx);
      expect(masks()).toHaveLength(2);

      await hook[phase]!(undefined as never, ctx, '/out/Story.png');
      expect(masks()).toEqual([]);
    },
  );
});
