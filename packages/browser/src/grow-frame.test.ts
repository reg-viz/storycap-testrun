import { describe, test, expect, afterEach, vi } from 'vitest';
import {
  createFrameGrower,
  getCaptureFrame,
  measureContentSize,
  resizeCaptureFrame,
  type CaptureFrame,
  type Size,
} from './grow-frame';

const VIEWPORT: Size = { width: 1280, height: 720 };

// What Vitest 4 leaves on the page: the wrapper sized and scaled.
const VITEST4_WRAPPER_STYLE =
  'width: 1280px; height: 720px; transform: scale(0.8); transform-origin: left top;';

// What Vitest 5 leaves on the page in UI mode: the iframe sized from CSS
// variables and scaled itself, inside a wrapper with no style.
const VITEST5_FRAME_STYLE =
  'width: var(--viewport-width); height: var(--viewport-height); transform: scale(0.5); transform-origin: left top;';

const createFrame = ({
  frameStyle = '',
  wrapperStyle = VITEST4_WRAPPER_STYLE,
} = {}): CaptureFrame => {
  const wrapper = document.createElement('div');
  const frame = document.createElement('iframe');
  wrapper.style.cssText = wrapperStyle;
  frame.style.cssText = frameStyle;
  wrapper.appendChild(frame);
  return { frame, wrapper };
};

/**
 * The size of the iframe box: the one this grew it to, or the viewport
 */
const boxOf = ({ frame }: CaptureFrame): Size => ({
  width: Number.parseFloat(frame.style.width) || VIEWPORT.width,
  height: Number.parseFloat(frame.style.height) || VIEWPORT.height,
});

/**
 * Makes the window report the iframe box as its size and the document report
 * a content size derived from it, which is what lets these tests reproduce
 * viewport-relative units.
 */
const stubContent = (
  captureFrame: CaptureFrame,
  content: (box: Size) => Size,
) => {
  Object.defineProperty(window, 'innerWidth', {
    get: () => boxOf(captureFrame).width,
    configurable: true,
  });
  Object.defineProperty(window, 'innerHeight', {
    get: () => boxOf(captureFrame).height,
    configurable: true,
  });
  const read = () => content(boxOf(captureFrame));
  for (const node of [document.body, document.documentElement]) {
    Object.defineProperty(node, 'scrollWidth', {
      get: () => read().width,
      configurable: true,
    });
    Object.defineProperty(node, 'scrollHeight', {
      get: () => read().height,
      configurable: true,
    });
  }
};

/**
 * Makes an element report a layout box, by default an empty one at the origin
 */
const stubRect = (
  element: Element,
  rect: () => Partial<{ x: number; y: number; width: number; height: number }>,
) => {
  Object.defineProperty(element, 'getBoundingClientRect', {
    value: () => ({ x: 0, y: 0, width: 0, height: 0, ...rect() }) as DOMRect,
    configurable: true,
  });
};

afterEach(() => {
  Reflect.deleteProperty(document.documentElement, 'getBoundingClientRect');
  document.documentElement.removeAttribute('style');
  document.body.innerHTML = '';
  document.head.querySelectorAll('style').forEach((el) => el.remove());
});

describe('measureContentSize', () => {
  test('takes the larger of body and documentElement', () => {
    Object.defineProperty(document.body, 'scrollWidth', {
      get: () => 800,
      configurable: true,
    });
    Object.defineProperty(document.body, 'scrollHeight', {
      get: () => 1400,
      configurable: true,
    });
    Object.defineProperty(document.documentElement, 'scrollWidth', {
      get: () => 1920,
      configurable: true,
    });
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      get: () => 900,
      configurable: true,
    });

    expect(measureContentSize(document)).toEqual({
      width: 1920,
      height: 1400,
    });
  });
});

describe('resizeCaptureFrame', () => {
  test('sizes the wrapper and drops the scale Vitest 4 puts on it', () => {
    const captureFrame = createFrame();

    resizeCaptureFrame(captureFrame, { width: 1920, height: 1440 });

    expect(captureFrame.wrapper!.style.width).toBe('1920px');
    expect(captureFrame.wrapper!.style.height).toBe('1440px');
    expect(captureFrame.wrapper!.style.transform).toBe('none');
    expect(captureFrame.wrapper!.style.overflow).toBe('visible');
    expect(captureFrame.frame.style.width).toBe('1920px');
    expect(captureFrame.frame.style.height).toBe('1440px');
  });

  test('sizes the iframe and drops the scale Vitest 5 puts on it', () => {
    const captureFrame = createFrame({
      frameStyle: VITEST5_FRAME_STYLE,
      wrapperStyle: '',
    });

    resizeCaptureFrame(captureFrame, { width: 1920, height: 1440 });

    expect(captureFrame.frame.style.width).toBe('1920px');
    expect(captureFrame.frame.style.height).toBe('1440px');
    expect(captureFrame.frame.style.transform).toBe('none');
    // `prepareViewport` drops the `border: none` Vitest sets, and an element
    // screenshot would include the default iframe border.
    expect(captureFrame.frame.style.borderStyle).toBe('none');
  });

  test('sizes the iframe when there is no wrapper', () => {
    const frame = document.createElement('iframe');

    resizeCaptureFrame({ frame, wrapper: null }, { width: 640, height: 480 });

    expect(frame.style.width).toBe('640px');
    expect(frame.style.height).toBe('480px');
  });
});

describe('getCaptureFrame', () => {
  test('returns null when not running inside an iframe', () => {
    expect(getCaptureFrame()).toBeNull();
  });

  test('pairs the frame with its wrapper', () => {
    const { frame, wrapper } = createFrame();
    Object.defineProperty(window, 'frameElement', {
      get: () => frame,
      configurable: true,
    });

    try {
      expect(getCaptureFrame()).toEqual({ frame, wrapper });
    } finally {
      Object.defineProperty(window, 'frameElement', {
        get: () => null,
        configurable: true,
      });
    }
  });
});

describe('createFrameGrower', () => {
  test('leaves the frame alone when the content fits', async () => {
    const captureFrame = createFrame({ frameStyle: VITEST5_FRAME_STYLE });
    const frameStyle = captureFrame.frame.style.cssText;
    stubContent(captureFrame, () => ({ width: 1000, height: 720 }));

    const result = await createFrameGrower(captureFrame).fit();

    expect(result).toEqual({ status: 'fits' });
    expect(captureFrame.frame.style.cssText).toBe(frameStyle);
  });

  test('does nothing outside an iframe', async () => {
    await expect(createFrameGrower(null).fit()).resolves.toEqual({
      status: 'fits',
    });
  });

  test('grows both axes for content with a fixed size', async () => {
    const captureFrame = createFrame();
    stubContent(captureFrame, () => ({ width: 1920, height: 1440 }));

    const result = await createFrameGrower(captureFrame).fit();

    expect(result).toEqual({
      status: 'grown',
      size: { width: 1920, height: 1440 },
    });
    expect(boxOf(captureFrame)).toEqual({ width: 1920, height: 1440 });
  });

  test('never shrinks an axis below the viewport', async () => {
    const captureFrame = createFrame();
    stubContent(captureFrame, () => ({ width: 1280, height: 300 + 1200 }));

    const result = await createFrameGrower(captureFrame).fit();

    expect(result).toEqual({
      status: 'grown',
      size: { width: 1280, height: 1500 },
    });
  });

  test('puts back the styles Vitest set when restored', async () => {
    const captureFrame = createFrame({
      frameStyle: VITEST5_FRAME_STYLE,
      wrapperStyle: VITEST4_WRAPPER_STYLE,
    });
    const frameStyle = captureFrame.frame.style.cssText;
    const wrapperStyle = captureFrame.wrapper!.style.cssText;
    stubContent(captureFrame, () => ({ width: 1280, height: 1440 }));
    const grower = createFrameGrower(captureFrame);

    await grower.fit();
    grower.restore();

    expect(captureFrame.frame.style.cssText).toBe(frameStyle);
    expect(captureFrame.wrapper!.style.cssText).toBe(wrapperStyle);
  });

  test('puts everything back when an element moves as the frame grows', async () => {
    const captureFrame = createFrame();
    const frameStyle = captureFrame.frame.style.cssText;
    const wrapperStyle = captureFrame.wrapper!.style.cssText;
    stubContent(captureFrame, () => ({ width: 1280, height: 1440 }));
    // Stands in for a layout a `matchMedia()` listener changes, which
    // nothing pins: the element and its parent follow the frame.
    const parent = document.createElement('div');
    const child = document.createElement('div');
    child.className = 'follows';
    parent.appendChild(child);
    document.body.appendChild(parent);
    stubRect(parent, () => ({ height: boxOf(captureFrame).height }));
    stubRect(child, () => ({ height: boxOf(captureFrame).height / 2 }));

    const result = await createFrameGrower(captureFrame).fit();

    expect(result).toEqual({ status: 'unstable', moved: 'div.follows' });
    expect(captureFrame.frame.style.cssText).toBe(frameStyle);
    expect(captureFrame.wrapper!.style.cssText).toBe(wrapperStyle);
  });

  test('keeps scripts reading the viewport size while the frame is grown', async () => {
    const captureFrame = createFrame();
    stubContent(captureFrame, () => ({ width: 1920, height: 1440 }));
    const grower = createFrameGrower(captureFrame);

    await grower.fit();

    expect(boxOf(captureFrame)).toEqual({ width: 1920, height: 1440 });
    expect(window.innerWidth).toBe(1280);
    expect(window.innerHeight).toBe(720);

    grower.restore();
    expect(window.innerWidth).toBe(boxOf(captureFrame).width);
  });

  test('keeps resize events from the story while the frame is grown', async () => {
    const captureFrame = createFrame();
    stubContent(captureFrame, () => ({ width: 1280, height: 1440 }));
    const onResize = vi.fn<() => void>();
    window.addEventListener('resize', onResize);
    const grower = createFrameGrower(captureFrame);

    try {
      await grower.fit();
      window.dispatchEvent(new Event('resize'));
      expect(onResize).not.toHaveBeenCalled();
      grower.restore();
    } finally {
      window.removeEventListener('resize', onResize);
    }
  });

  test('keeps the root element at its size when it follows the frame', async () => {
    const captureFrame = createFrame();
    stubContent(captureFrame, () => ({ width: 1920, height: 1440 }));
    const root = document.documentElement;
    // An `auto` width, which follows the frame until it is pinned.
    stubRect(root, () => ({
      width: Number.parseFloat(root.style.width) || boxOf(captureFrame).width,
    }));
    const grower = createFrameGrower(captureFrame);

    const result = await grower.fit();

    expect(result.status).toBe('grown');
    expect(root.style.width).toBe('1280px');
    expect(root.style.getPropertyPriority('width')).toBe('important');

    grower.restore();
    expect(root.hasAttribute('style')).toBe(false);
  });

  test('puts a fixed element back on the first screen', async () => {
    const captureFrame = createFrame();
    stubContent(captureFrame, () => ({ width: 1280, height: 1440 }));
    const footer = document.createElement('div');
    footer.style.position = 'fixed';
    document.body.appendChild(footer);
    // At `bottom: 0`, shifted by whatever `translate` it is given.
    stubRect(footer, () => ({
      y:
        boxOf(captureFrame).height -
        30 +
        Number.parseFloat(footer.style.translate.split(' ')[1] ?? '0'),
      height: 30,
    }));
    const grower = createFrameGrower(captureFrame);

    const result = await grower.fit();

    expect(result.status).toBe('grown');
    expect(footer.style.translate).toBe('0px -720px');

    grower.restore();
    expect(footer.style.translate).toBe('');
    expect(footer.style.position).toBe('fixed');
  });

  test('leaves a fixed element that has a translate of its own to the layout check', async () => {
    const captureFrame = createFrame();
    stubContent(captureFrame, () => ({ width: 1280, height: 1440 }));
    const footer = document.createElement('div');
    footer.style.cssText = 'position: fixed; translate: 10px 0px;';
    document.body.appendChild(footer);
    stubRect(footer, () => ({
      y: boxOf(captureFrame).height - 30,
      height: 30,
    }));

    const result = await createFrameGrower(captureFrame).fit();

    expect(result).toEqual({ status: 'unstable', moved: 'div' });
    expect(footer.style.translate).toBe('10px 0px');
  });

  test('freezes viewport units so `100vh` content can be grown into', async () => {
    const captureFrame = createFrame();
    const style = document.createElement('style');
    style.textContent = '.section { height: 100vh }';
    document.head.appendChild(style);
    const rule = () => (style.sheet!.cssRules[0] as CSSStyleRule).style;

    // Reproduces the real feedback loop: two 100vh sections, where the
    // content height tracks whatever the CSS currently resolves to.
    const sectionHeight = () => {
      const value = rule().getPropertyValue('height');
      return value.endsWith('vh')
        ? (Number.parseFloat(value) / 100) * boxOf(captureFrame).height
        : Number.parseFloat(value);
    };
    stubContent(captureFrame, () => ({
      width: 1280,
      height: sectionHeight() * 2,
    }));
    const grower = createFrameGrower(captureFrame);

    const result = await grower.fit();

    expect(result).toEqual({
      status: 'grown',
      size: { width: 1280, height: 1440 },
    });
    expect(rule().getPropertyValue('height')).toBe('720px');

    grower.restore();
    expect(rule().getPropertyValue('height')).toBe('100vh');
  });

  test('does not grow the frame again once restored mid-fit', async () => {
    const captureFrame = createFrame();
    const frameStyle = captureFrame.frame.style.cssText;
    stubContent(captureFrame, () => ({ width: 1280, height: 1440 }));
    const grower = createFrameGrower(captureFrame);

    // A capture that is aborted restores while the fit waits for a reflow.
    const fitting = grower.fit();
    grower.restore();

    await expect(fitting).resolves.toEqual({ status: 'fits' });
    expect(captureFrame.frame.style.cssText).toBe(frameStyle);
  });
});
