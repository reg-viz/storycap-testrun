import type { Meta } from '@storybook/html-vite';
import { find, type Fixture } from '../src/story.js';

// The capture scrolls the window, scroll listeners render again, and the page
// must be left as the story's own code last rendered it.
const meta: Meta = { title: 'PinnedStyle' };

export default meta;

const sections = Array.from(
  { length: 12 },
  (_, i) =>
    `<section style="height:260px;background:${i % 2 === 0 ? '#ffffff' : '#eeeeee'}">${i}</section>`,
).join('');

// What the story rendered last, kept by `play` for `afterCapture`, and the
// way to remove its scroll listener from the page the next story renders in.
let stop = (): void => {};
let rendered: { button?: HTMLElement; header?: HTMLElement } = {};

// #500: the story writes the fixed button's `opacity` once an animation frame finds the page scrolled
export const FixedStyleFromScroll: Fixture = {
  render: () => `
    <div>${sections}
      <button style="position:fixed;right:24px;bottom:24px;opacity:0.15">Top</button>
    </div>`,
  play: ({ canvasElement }) => {
    const button = find(canvasElement, 'button');
    rendered = { button };
    // Not a `scroll` listener: the capture stops those at the window
    let frame = requestAnimationFrame(function poll() {
      if (window.scrollY > 50) {
        button.style.opacity = '1';
      }
      frame = requestAnimationFrame(poll);
    });
    stop();
    stop = () => cancelAnimationFrame(frame);
  },
  parameters: {
    screenshot: { fullPage: true, checks: { flakyCapture: false } },
    regression: {
      deterministic: false,
      afterCapture: () => {
        const { opacity } = rendered.button!.style;
        return opacity === '1'
          ? []
          : [
              `the button's inline opacity is "${opacity}", the story set it to 1 when the page was scrolled`,
            ];
      },
    },
  },
};

// #500: the story hides the sticky header once an animation frame finds the page scrolled
export const StickyHiddenOnScroll: Fixture = {
  render: () => `
    <div>
      <header style="position:sticky;top:0;height:56px;background:#9fdf9f;visibility:visible">Header</header>
      ${sections}
    </div>`,
  play: ({ canvasElement }) => {
    const header = find(canvasElement, 'header');
    rendered = { header };
    // A sentinel 300 px down the page, for an observer that fires when the
    // page is scrolled past it
    const sentinel = document.createElement('div');
    sentinel.style.cssText = 'position:absolute;top:300px;height:1px;width:1px';
    canvasElement.append(sentinel);
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => !entry.isIntersecting)) {
        header.style.visibility = 'hidden';
      }
    });
    observer.observe(sentinel);
    stop();
    stop = () => observer.disconnect();
  },
  parameters: {
    screenshot: { fullPage: true, checks: { flakyCapture: false } },
    regression: {
      deterministic: false,
      afterCapture: () => {
        const { visibility } = rendered.header!.style;
        return visibility === 'hidden'
          ? []
          : [
              `the header's inline visibility is "${visibility}", the story set it to hidden when the page was scrolled`,
            ];
      },
    },
  },
};

// #500: the capture puts back an `inset` shorthand that holds `var()`, which no
// longhand reads back
export const StickyInsetFromVariable: Fixture = {
  render: () => `
    <div style="--offset:0px">
      <header style="position:sticky;inset:var(--offset) auto auto auto;height:56px;background:#9fdf9f">Header</header>
      ${sections}
    </div>`,
  play: ({ canvasElement }) => {
    rendered = { header: find(canvasElement, 'header') };
  },
  parameters: {
    screenshot: { fullPage: true },
    regression: {
      native: true,
      afterCapture: () => {
        const { header } = rendered;
        return header!.getAttribute('style')?.includes('var(--offset)') === true
          ? []
          : [
              `the header's style is "${header!.getAttribute('style')}", the story's inset: var(--offset) is gone`,
            ];
      },
    },
  },
};
