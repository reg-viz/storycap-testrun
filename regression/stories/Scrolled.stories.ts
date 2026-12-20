import type { Meta } from '@storybook/html-vite';
import type { Fixture } from '../src/story.js';

// Full-page captures of a page the story scrolled before the capture.
// Playwright's own full-page screenshot draws fixed and sticky elements where
// the scrolled screen shows them, and leaves the page scrolled.
const meta: Meta = { title: 'Scrolled' };

export default meta;

const STRIPES =
  'background:repeating-linear-gradient(#eeeeff 0 100px,#ffffff 100px 200px)';

const scrollTo = (x: number, y: number) => () => {
  window.scrollTo({ top: y, left: x, behavior: 'instant' });
};

// #507: a sticky header is drawn where the scrolled screen shows it
export const StickyHeader: Fixture = {
  render: () => `
    <div style="position:sticky;top:0;height:40px;background:#ffcc66"></div>
    <div style="height:2200px;${STRIPES}"></div>`,
  play: scrollTo(0, 300),
  parameters: {
    regression: {
      size: { width: 1280, height: 2240 },
      native: true,
      scroll: { x: 0, y: 300 },
    },
  },
};

// #507: fixed bars at the top and bottom, and a sticky bar below the top one
export const FixedAndStickyBars: Fixture = {
  render: () => `
    <div style="position:fixed;top:0;left:0;right:0;height:60px;background:#3366cc"></div>
    <div style="position:sticky;top:60px;height:40px;background:#ffcc66"></div>
    <div style="height:2400px;${STRIPES}"></div>
    <div style="position:fixed;bottom:0;left:0;right:0;height:50px;background:#27ae60"></div>`,
  play: scrollTo(0, 300),
  parameters: {
    regression: {
      size: { width: 1280, height: 2440 },
      native: true,
      scroll: { x: 0, y: 300 },
    },
  },
};

// #507: scrolled on both axes, with a fixed box at the right edge
export const FixedBothAxes: Fixture = {
  render: () => `
    <div style="width:2600px;height:1480px;${STRIPES}"></div>
    <div style="position:fixed;top:100px;right:40px;width:200px;height:80px;background:#c0392b"></div>
    <div style="position:fixed;bottom:0;left:0;right:0;height:50px;background:#27ae60"></div>`,
  play: scrollTo(400, 300),
  parameters: {
    regression: {
      size: { width: 2600, height: 1480 },
      native: true,
      scroll: { x: 400, y: 300 },
    },
  },
};

// #507: scrolled to the end of the page, so that no chunk scrolls past the
// start. The story renders in a taller frame than the capture's, so it
// scrolls to the end again when the capture resizes the frame. The frame is
// sized back after the capture, so where it is scrolled then is not checked.
export const FixedAtEnd: Fixture = {
  render: () => `
    <div style="height:1480px;${STRIPES}"></div>
    <div style="position:fixed;top:100px;left:40px;width:200px;height:80px;background:#c0392b"></div>`,
  play: ({ canvasElement }) => {
    const scrollToEnd = () => {
      if (!canvasElement.isConnected) {
        window.removeEventListener('resize', scrollToEnd);
        return;
      }
      window.scrollTo({ top: 1480, behavior: 'instant' });
    };
    scrollToEnd();
    window.addEventListener('resize', scrollToEnd);
  },
  parameters: {
    regression: {
      size: { width: 1280, height: 1480 },
      native: true,
    },
  },
};

// #507: fixed ::before and ::after
export const PseudoElementFixed: Fixture = {
  render: () => `
    <style>
      .pf::before { content: ''; position: fixed; top: 120px; left: 100px; width: 200px; height: 60px; background: #c0392b; }
      .pf::after { content: ''; position: fixed; bottom: 30px; right: 50px; width: 200px; height: 60px; background: #2980b9; }
    </style>
    <div style="height:1480px;${STRIPES}"><div class="pf" style="height:300px"></div></div>`,
  play: scrollTo(0, 300),
  parameters: {
    regression: {
      size: { width: 1280, height: 1480 },
      native: true,
      scroll: { x: 0, y: 300 },
    },
  },
};

const MASK = '#ff00ff';
const HEADER = 'height:44px;background:#ff9900';

// #498: a mask on a sticky header covers it
export const MaskedStickyHeader: Fixture = {
  render: () => `
    <div class="secret" style="position:sticky;top:0;${HEADER}"></div>
    <div style="height:2200px;background:#eeeeee"></div>`,
  play: scrollTo(0, 300),
  parameters: {
    screenshot: { mask: '.secret' },
    regression: {
      size: { width: 1280, height: 2244 },
      regions: [
        {
          name: 'mask over the header',
          x: 0,
          y: 300,
          width: 1280,
          height: 44,
          color: MASK,
        },
        {
          name: 'empty slot the header leaves at the top',
          x: 0,
          y: 0,
          width: 1280,
          height: 44,
          color: '#ffffff',
        },
      ],
      scroll: { x: 0, y: 300 },
    },
  },
};

// #498: a mask on a fixed header covers it
export const MaskedFixedHeader: Fixture = {
  render: () => `
    <div class="secret" style="position:fixed;top:0;left:0;right:0;${HEADER}"></div>
    <div style="height:2200px;background:#eeeeee"></div>`,
  play: scrollTo(0, 300),
  parameters: {
    screenshot: { mask: '.secret' },
    regression: {
      size: { width: 1280, height: 2200 },
      regions: [
        {
          name: 'mask over the header',
          x: 0,
          y: 300,
          width: 1280,
          height: 44,
          color: MASK,
        },
        {
          name: 'page at the top',
          x: 0,
          y: 0,
          width: 1280,
          height: 44,
          color: '#eeeeee',
        },
      ],
      scroll: { x: 0, y: 300 },
    },
  },
};

// #507: a story that does not scroll, after one that the capture left
// scrolled. Storybook swaps the previous story's canvas for an empty one
// before rendering the next, which shrinks the page and scrolls it back to
// the top, so this one is captured from the top.
export const AfterScrolledStory: Fixture = {
  render: () => `
    <div style="position:sticky;top:0;height:40px;background:#ffcc66"></div>
    <div style="height:2200px;${STRIPES}"></div>
    <div style="position:fixed;bottom:0;left:0;right:0;height:50px;background:#27ae60"></div>`,
  parameters: {
    regression: {
      size: { width: 1280, height: 2240 },
      native: true,
      scroll: { x: 0, y: 0 },
    },
  },
};
