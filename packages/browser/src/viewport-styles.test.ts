import { describe, test, expect, afterEach, vi } from 'vitest';
import { freezeValue, freezeViewportStyles } from './viewport-styles';

const VIEWPORT = { width: 1280, height: 720 };
const BASIS = { ...VIEWPORT, vertical: false };

const addStyle = (css: string) => {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  return style;
};

const ruleOf = (style: HTMLStyleElement, index = 0) =>
  (style.sheet!.cssRules[index] as CSSStyleRule).style;

afterEach(() => {
  document.head.querySelectorAll('style').forEach((el) => el.remove());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

// happy-dom computes styles from every stylesheet, so a sheet whose rules
// throw would throw here too, which a browser never does.
const stubWritingMode = (writingMode: string) => {
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({
    writingMode,
  } as CSSStyleDeclaration);
};

describe('freezeValue', () => {
  test.each([
    ['100vh', '720px'],
    ['50vw', '640px'],
    ['100vmin', '720px'],
    ['100vmax', '1280px'],
    ['100dvh', '720px'],
    ['100svh', '720px'],
    ['100lvh', '720px'],
    ['100dvw', '1280px'],
    ['100dvmin', '720px'],
    ['100svmin', '720px'],
    ['100lvmin', '720px'],
    ['100dvmax', '1280px'],
    ['100svmax', '1280px'],
    ['100lvmax', '1280px'],
    ['50vi', '640px'],
    ['50vb', '360px'],
    ['50dvi', '640px'],
    ['50svb', '360px'],
    ['100VH', '720px'],
    ['-10vh', '-72px'],
    ['12.5vh', '90px'],
    ['.5vh', '3.6px'],
    ['calc(100% - 10vh)', 'calc(100% - 72px)'],
    ['10vh 5vw', '72px 64px'],
    ['url(/100vw.png) 0 10vh', 'url(/100vw.png) 0 72px'],
    ['10vh "100vh" 10vh', '72px "100vh" 72px'],
  ])('rewrites %s as %s', (input, expected) => {
    expect(freezeValue(input, BASIS)).toBe(expected);
  });

  test.each([
    ['10px'],
    ['1fr'],
    ['url(logo100vh.png)'],
    ['url(/100vw.png)'],
    ['url("/100vw.png")'],
    ["url('/a b/100vh.png')"],
    ['url(/a\\)100vh.png)'],
    ['image-set("/100vw.png" 1x, "/200vw.png" 2x)'],
    ['"100vh"'],
    ['/100vw.png'],
    ['a100vh'],
    ['100vhx'],
    ['var(--x)'],
    ['revert'],
  ])('leaves %s alone', (input) => {
    expect(freezeValue(input, BASIS)).toBe(input);
  });

  test('swaps the axes of vi and vb in a vertical writing mode', () => {
    const vertical = { ...VIEWPORT, vertical: true };

    expect(freezeValue('50vi', vertical)).toBe('360px');
    expect(freezeValue('50vb', vertical)).toBe('640px');
    expect(freezeValue('50vh 50vw', vertical)).toBe('360px 640px');
  });
});

describe('freezeViewportStyles', () => {
  test('rewrites a stylesheet rule and restores it', () => {
    const style = addStyle('.a { height: 100vh; color: red }');

    const unfreeze = freezeViewportStyles(document, VIEWPORT);
    expect(ruleOf(style).getPropertyValue('height')).toBe('720px');
    expect(ruleOf(style).getPropertyValue('color')).toBe('red');

    unfreeze();
    expect(ruleOf(style).getPropertyValue('height')).toBe('100vh');
  });

  test('rewrites inline styles and restores them', () => {
    const el = document.createElement('div');
    el.setAttribute('style', 'width: 50vw');
    document.body.appendChild(el);

    const unfreeze = freezeViewportStyles(document, VIEWPORT);
    expect(el.style.getPropertyValue('width')).toBe('640px');

    unfreeze();
    expect(el.style.getPropertyValue('width')).toBe('50vw');
  });

  test('rewrites custom properties, which is where frameworks stash lengths', () => {
    const style = addStyle(':root { --app-height: 100vh }');

    const unfreeze = freezeViewportStyles(document, VIEWPORT);
    expect(ruleOf(style).getPropertyValue('--app-height').trim()).toBe('720px');

    unfreeze();
    expect(ruleOf(style).getPropertyValue('--app-height').trim()).toBe('100vh');
  });

  test('reaches into grouping rules such as @media', () => {
    const style = addStyle('@media screen { .a { height: 100vh } }');
    const media = style.sheet!.cssRules[0] as CSSMediaRule;

    const unfreeze = freezeViewportStyles(document, VIEWPORT);
    expect(
      (media.cssRules[0] as CSSStyleRule).style.getPropertyValue('height'),
    ).toBe('720px');

    unfreeze();
    expect(
      (media.cssRules[0] as CSSStyleRule).style.getPropertyValue('height'),
    ).toBe('100vh');
  });

  test('preserves !important', () => {
    const style = addStyle('.a { height: 100vh !important }');

    const unfreeze = freezeViewportStyles(document, VIEWPORT);
    expect(ruleOf(style).getPropertyPriority('height')).toBe('important');
    expect(ruleOf(style).getPropertyValue('height')).toBe('720px');

    unfreeze();
    expect(ruleOf(style).getPropertyValue('height')).toBe('100vh');
    expect(ruleOf(style).getPropertyPriority('height')).toBe('important');
  });

  test('leaves a background image whose path names a unit alone', () => {
    const style = addStyle('.a { background: url(/100vw.png) }');
    const before = ruleOf(style).cssText;

    const unfreeze = freezeViewportStyles(document, VIEWPORT);
    expect(ruleOf(style).cssText).toBe(before);

    unfreeze();
    expect(ruleOf(style).cssText).toBe(before);
  });

  test('reads the writing mode of the root element for vi and vb', () => {
    stubWritingMode('vertical-rl');
    // Custom properties, since happy-dom drops `vi` and `vb` as lengths.
    const style = addStyle(':root { --inline: 50vi; --block: 50vb }');

    freezeViewportStyles(document, VIEWPORT);

    expect(ruleOf(style).getPropertyValue('--inline').trim()).toBe('360px');
    expect(ruleOf(style).getPropertyValue('--block').trim()).toBe('640px');
    expect(window.getComputedStyle).toHaveBeenCalledWith(
      document.documentElement,
    );
  });

  test('pins each media query to whether it matches now', () => {
    // happy-dom's window is 1024px wide.
    const style = addStyle(
      '@media (min-width: 600px) { .a { color: red } } @media (min-width: 5000px) { .b { color: red } }',
    );
    const media = (index: number) =>
      (style.sheet!.cssRules[index] as CSSMediaRule).media.mediaText;

    const unfreeze = freezeViewportStyles(document, VIEWPORT);
    expect(media(0)).toBe('all');
    expect(media(1)).toBe('not all');

    unfreeze();
    expect(media(0)).toBe('(min-width: 600px)');
    expect(media(1)).toBe('(min-width: 5000px)');
  });

  test('pins the media of a picture source', () => {
    document.body.innerHTML =
      '<picture><source media="(min-width: 5000px)" srcset="wide.png"><img src="narrow.png"></picture>';
    const source = document.querySelector('source')!;

    const unfreeze = freezeViewportStyles(document, VIEWPORT);
    expect(source.getAttribute('media')).toBe('not all');

    unfreeze();
    expect(source.getAttribute('media')).toBe('(min-width: 5000px)');
  });

  test('is a no-op for a document with no viewport units', () => {
    const style = addStyle('.a { height: 400px }');

    const unfreeze = freezeViewportStyles(document, VIEWPORT);
    expect(ruleOf(style).getPropertyValue('height')).toBe('400px');

    unfreeze();
    expect(ruleOf(style).getPropertyValue('height')).toBe('400px');
  });

  test('skips a stylesheet whose rules cannot be read', () => {
    stubWritingMode('horizontal-tb');
    const style = addStyle('.a { height: 100vh }');
    Object.defineProperty(style.sheet!, 'cssRules', {
      get() {
        throw new DOMException('cross-origin', 'SecurityError');
      },
      configurable: true,
    });

    expect(() => freezeViewportStyles(document, VIEWPORT)()).not.toThrow();
  });
});
