// @vitest-environment happy-dom
import type { Page } from 'playwright';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { NodeScreenshotContext } from '../context';
import { createMaskingHook } from './masking';

type Rect = { x: number; y: number; width: number; height: number };

const ctx = {} as NodeScreenshotContext;

// Playwright sends only the function's source to the page, so the fake page
// re-creates it from that source: a reference to anything outside the
// function then fails here as it would in the browser.
const page = {
  evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => {
    // oxlint-disable-next-line typescript/no-implied-eval
    const serialized = new Function(`return (${fn.toString()})`)() as (
      arg: unknown,
    ) => unknown;
    return serialized(arg);
  },
} as unknown as Page;

const rects = new Map<Element, Rect>();
// Where a mask's containing block puts its 0,0 in viewport coordinates.
let maskOrigin = { x: 0, y: 0 };
// What the IntersectionObserver reports per target: a rect, `null` for not
// intersecting, or absent for no notification at all.
let visibleRects = new Map<Element, Rect | null>();

const toDOMRect = ({ x, y, width, height }: Rect) =>
  new DOMRect(x, y, width, height);

class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  readonly options: IntersectionObserverInit | undefined;
  readonly #callback: IntersectionObserverCallback;
  readonly #targets: Element[] = [];

  constructor(
    callback: IntersectionObserverCallback,
    options?: IntersectionObserverInit,
  ) {
    this.#callback = callback;
    this.options = options;
    FakeIntersectionObserver.instances.push(this);
  }

  observe(target: Element) {
    this.#targets.push(target);
    if (this.#targets.length === 1) {
      queueMicrotask(() => this.#notify());
    }
  }

  disconnect() {}

  #notify() {
    const entries = this.#targets
      .filter((target) => visibleRects.has(target))
      .map((target) => {
        const visible = visibleRects.get(target);
        return {
          target,
          isIntersecting: visible != null,
          intersectionRect: toDOMRect(
            visible ?? { x: 0, y: 0, width: 0, height: 0 },
          ),
        } as unknown as IntersectionObserverEntry;
      });
    if (entries.length > 0) {
      this.#callback(entries, this as unknown as IntersectionObserver);
    }
  }
}

const addElement = (
  rect: Rect,
  parent: Element = document.body,
): HTMLElement => {
  const el = document.createElement('div');
  el.className = 'secret';
  parent.appendChild(el);
  rects.set(el, rect);
  return el;
};

// happy-dom matches neither `:modal` nor `:popover-open` and has no popover
// API, so the top-layer state the browser tracks is stood in for by attributes.
const openModal = (el: HTMLElement) => {
  el.setAttribute('data-modal', '');
};
const openPopover = (el: HTMLElement) => {
  el.setAttribute('data-popover-open', '');
};
const closest = Element.prototype.closest;

const masks = () =>
  Array.from(document.querySelectorAll<HTMLElement>('x-storycap-mask'));

const maskBox = (mask: HTMLElement) => ({
  top: mask.style.top,
  left: mask.style.left,
  width: mask.style.width,
  height: mask.style.height,
});

const hook = createMaskingHook({ selector: '.secret', color: 'red' });

beforeEach(() => {
  document.body.innerHTML = '';
  rects.clear();
  maskOrigin = { x: 0, y: 0 };
  visibleRects = new Map();
  FakeIntersectionObserver.instances = [];
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  vi.spyOn(Element.prototype, 'closest').mockImplementation(function (
    this: Element,
    selector: string,
  ) {
    return closest.call(
      this,
      selector
        .replace('dialog:modal', 'dialog[data-modal]')
        .replace(':popover-open', '[data-popover-open]'),
    );
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      if (this instanceof HTMLElement && this.localName === 'x-storycap-mask') {
        return toDOMRect({
          x: maskOrigin.x + parseFloat(this.style.left),
          y: maskOrigin.y + parseFloat(this.style.top),
          width: parseFloat(this.style.width),
          height: parseFloat(this.style.height),
        });
      }
      return toDOMRect(rects.get(this) ?? { x: 0, y: 0, width: 0, height: 0 });
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('createMaskingHook', () => {
  test('covers an unclipped element with its own rect', async () => {
    const rect = { x: 10.5, y: 20.25, width: 99.2, height: 30 };
    const el = addElement(rect);
    visibleRects.set(el, rect);

    await hook.preCapture!(page, ctx);

    expect(masks().map(maskBox)).toEqual([
      { top: '20.25px', left: '10.5px', width: '100px', height: '30px' },
    ]);
    expect(masks()[0]!.parentElement).toBe(document.body);
    expect(masks()[0]!.style.background).toBe('red');
  });

  test('keeps the own rect when the reported visible part is off by a rounding error', async () => {
    const el = addElement({ x: 10.5, y: 20.25, width: 99.2, height: 30 });
    visibleRects.set(el, { x: 10.515625, y: 20.25, width: 99.1, height: 30 });

    await hook.preCapture!(page, ctx);

    expect(masks().map(maskBox)).toEqual([
      { top: '20.25px', left: '10.5px', width: '100px', height: '30px' },
    ]);
  });

  test('places the mask at the element on a scrolled page', async () => {
    // A play function scrolled the window by 900px: the element is 100px
    // below the top of the viewport and the mask's 0,0 is 900px above it.
    const rect = { x: 100, y: 100, width: 200, height: 100 };
    const el = addElement(rect);
    visibleRects.set(el, rect);
    maskOrigin = { x: 0, y: -900 };

    await hook.preCapture!(page, ctx);

    expect(masks().map(maskBox)).toEqual([
      { top: '1000px', left: '100px', width: '200px', height: '100px' },
    ]);
  });

  test('puts the mask inside the modal dialog that holds the element', async () => {
    const dialog = document.createElement('dialog');
    document.body.appendChild(dialog);
    openModal(dialog);
    const rect = { x: 500, y: 260, width: 300, height: 38 };
    const el = addElement(rect, dialog);
    visibleRects.set(el, rect);
    // The dialog's padding box starts at 480,240.
    maskOrigin = { x: 480, y: 240 };

    await hook.preCapture!(page, ctx);

    expect(masks()).toHaveLength(1);
    expect(masks()[0]!.parentElement).toBe(dialog);
    expect(maskBox(masks()[0]!)).toEqual({
      top: '20px',
      left: '20px',
      width: '300px',
      height: '38px',
    });
  });

  test('puts the mask inside the open popover that holds the element', async () => {
    const popover = document.createElement('div');
    popover.setAttribute('popover', 'manual');
    document.body.appendChild(popover);
    openPopover(popover);
    const rect = { x: 10, y: 10, width: 50, height: 20 };
    const el = addElement(rect, popover);
    visibleRects.set(el, rect);

    await hook.preCapture!(page, ctx);

    expect(masks()[0]!.parentElement).toBe(popover);
  });

  test('keeps the mask in the body for a dialog opened without showModal', async () => {
    const dialog = document.createElement('dialog');
    document.body.appendChild(dialog);
    dialog.setAttribute('open', '');
    const rect = { x: 10, y: 10, width: 50, height: 20 };
    const el = addElement(rect, dialog);
    visibleRects.set(el, rect);

    await hook.preCapture!(page, ctx);

    expect(masks()[0]!.parentElement).toBe(document.body);
  });

  test('draws no mask for an element its scroll container hides', async () => {
    const el = addElement({ x: 2, y: 602, width: 300, height: 38 });
    visibleRects.set(el, null);

    await hook.preCapture!(page, ctx);

    expect(masks()).toEqual([]);
  });

  test('covers only the part of the element its container leaves visible', async () => {
    const el = addElement({ x: 2, y: 82, width: 300, height: 80 });
    visibleRects.set(el, { x: 2, y: 82, width: 300, height: 20 });

    await hook.preCapture!(page, ctx);

    expect(masks().map(maskBox)).toEqual([
      { top: '82px', left: '2px', width: '300px', height: '20px' },
    ]);
  });

  test('masks every matching element', async () => {
    const shown = addElement({ x: 0, y: 0, width: 10, height: 10 });
    const hidden = addElement({ x: 0, y: 500, width: 10, height: 10 });
    const other = addElement({ x: 20, y: 0, width: 10, height: 10 });
    visibleRects.set(shown, rects.get(shown)!);
    visibleRects.set(hidden, null);
    visibleRects.set(other, rects.get(other)!);

    await hook.preCapture!(page, ctx);

    expect(masks().map((mask) => mask.style.left)).toEqual(['0px', '20px']);
  });

  test('observes against the document with a margin that clips nothing', async () => {
    const el = addElement({ x: 0, y: 5000, width: 10, height: 10 });
    visibleRects.set(el, rects.get(el)!);

    await hook.preCapture!(page, ctx);

    expect(FakeIntersectionObserver.instances).toHaveLength(1);
    expect(FakeIntersectionObserver.instances[0]!.options).toEqual({
      root: document,
      rootMargin: '10000000px',
    });
  });

  test('masks the whole element when no intersection is reported in time', async () => {
    vi.useFakeTimers();
    addElement({ x: 4, y: 8, width: 20, height: 10 });

    const pending = hook.preCapture!(page, ctx);
    await vi.advanceTimersByTimeAsync(1000);
    await pending;

    expect(masks().map(maskBox)).toEqual([
      { top: '8px', left: '4px', width: '20px', height: '10px' },
    ]);
  });

  test('does nothing when no element matches', async () => {
    await hook.preCapture!(page, ctx);

    expect(masks()).toEqual([]);
    expect(FakeIntersectionObserver.instances).toEqual([]);
  });

  test.each(['postCapture', 'teardown'] as const)(
    '%s removes masks from the body and from dialogs',
    async (phase) => {
      const dialog = document.createElement('dialog');
      document.body.appendChild(dialog);
      openModal(dialog);
      const inDialog = addElement(
        { x: 0, y: 0, width: 10, height: 10 },
        dialog,
      );
      const inBody = addElement({ x: 0, y: 0, width: 10, height: 10 });
      visibleRects.set(inDialog, rects.get(inDialog)!);
      visibleRects.set(inBody, rects.get(inBody)!);

      await hook.preCapture!(page, ctx);
      expect(masks()).toHaveLength(2);

      await hook[phase]!(page, ctx, '/out/Story.png');
      expect(masks()).toEqual([]);
    },
  );
});
