import type { Meta } from '@storybook/html-vite';
import type { Fixture } from '../src/story.js';

// Full-page captures of pages where the window does not scroll to where the
// page's scroll size says it can: the size counts what is not scrollable, or
// the window lands somewhere other than the offset it was sent to.
const meta: Meta = { title: 'ScrollReach' };

export default meta;

const STRIPES =
  'background:repeating-linear-gradient(#eeeeff 0 100px,#ffffff 100px 200px)';
const COLUMNS =
  'background:repeating-linear-gradient(90deg,#eeeeff 0 100px,#ffffff 100px 200px)';

// #494: zoom below 1 on <html>
export const HtmlZoomOut: Fixture = {
  render: () => `
    <style>html{zoom:0.8}</style>
    <div style="height:1480px;${STRIPES}"></div>`,
  parameters: { regression: { native: true } },
};

// #494: zoom of a half on <html>
export const HtmlZoomHalf: Fixture = {
  render: () => `
    <style>html{zoom:0.5}</style>
    <div style="height:1480px;${STRIPES}"></div>`,
  parameters: { regression: { native: true } },
};

// #503: content pulled above the top of the page
export const NegativeTopMargin: Fixture = {
  render: () =>
    `<div style="margin-top:-300px;height:1500px;${STRIPES}"></div>`,
  parameters: { regression: { native: true } },
};

// #503: <html> scaled down, with content wider than the viewport
export const HtmlScaledWide: Fixture = {
  render: () => `
    <style>html{transform:scale(0.5)}</style>
    <div style="width:1300px;height:1800px;${COLUMNS}"></div>`,
  parameters: { regression: { native: true } },
};

// #497: <body> is the scroll container
export const BodyScroller: Fixture = {
  render: () => `
    <style>html{height:100%;overflow:hidden}body{height:100%;overflow:auto;margin:0}</style>
    <div style="height:2000px;${STRIPES}"></div>`,
  parameters: { regression: { native: true } },
};

// #497: right-to-left document wider than the viewport
export const RtlWide: Fixture = {
  render: () => `
    <style>html{direction:rtl}</style>
    <div style="width:2600px;height:1600px;${COLUMNS}"></div>`,
  parameters: { regression: { native: true } },
};

// #497: scroll snapping on the document
export const ScrollSnap: Fixture = {
  render: () => `
    <style>html{scroll-snap-type:y mandatory}section{scroll-snap-align:start;height:600px}</style>
    ${['#eeeeff', '#ffeeee', '#eeffee', '#ffffee', '#eeffff', '#ffeeff']
      .map((color) => `<section style="background:${color}"></section>`)
      .join('')}`,
  parameters: { regression: { native: true } },
};

// #497: a scroll listener sends the window back to the top
export const ScrollLock: Fixture = {
  render: () =>
    Array.from(
      { length: 12 },
      (_, i) =>
        `<div style="height:260px;background:hsl(${i * 30} 60% 80%)"></div>`,
    ).join(''),
  play: ({ canvasElement }) => {
    const lock = () => {
      if (!canvasElement.isConnected) {
        window.removeEventListener('scroll', lock);
        return;
      }
      window.scrollTo(0, 0);
    };
    window.addEventListener('scroll', lock);
  },
  parameters: { regression: { native: true } },
};

const BARS = `
  <div style="position:fixed;top:0;left:0;right:0;height:60px;background:#3366cc"></div>
  <div style="position:fixed;bottom:0;left:0;right:0;height:50px;background:#27ae60"></div>`;

// #494: what lies past the end of the page is painted in the page's
// background color, and fixed bars stay on the first screen
export const HtmlZoomOutColoredWithBars: Fixture = {
  render: () => `
    <style>html{zoom:0.8}body{background:#fdf6e3}</style>
    <div style="height:1480px;${STRIPES}"></div>${BARS}`,
  parameters: { regression: { native: true } },
};

// #503: content pulled above the top, under fixed bars
export const NegativeTopMarginWithBars: Fixture = {
  render: () => `
    <div style="margin-top:-300px;height:1500px;${STRIPES}"></div>${BARS}`,
  parameters: { regression: { native: true } },
};

// #497: right-to-left, scrolled by the story, with a fixed box at the left
export const RtlWideScrolledWithFixed: Fixture = {
  render: () => `
    <style>html{direction:rtl}</style>
    <div style="width:2600px;height:1600px;${COLUMNS}"></div>
    <div style="position:fixed;top:100px;left:40px;width:200px;height:80px;background:#c0392b"></div>`,
  play: () => {
    window.scrollTo({ left: -600, top: 300, behavior: 'instant' });
  },
  parameters: {
    regression: { native: true, scroll: { x: -600, y: 300 } },
  },
};

// #497: snapped to the second slide by the story, with a sticky header
export const ScrollSnapScrolled: Fixture = {
  render: () => `
    <style>html{scroll-snap-type:y mandatory}section{scroll-snap-align:start;height:600px}</style>
    <div style="position:sticky;top:0;height:40px;background:#ffcc66"></div>
    ${['#eeeeff', '#ffeeee', '#eeffee', '#ffffee', '#eeffff', '#ffeeff']
      .map((color) => `<section style="background:${color}"></section>`)
      .join('')}`,
  play: () => {
    window.scrollTo({ top: 640, behavior: 'instant' });
  },
  parameters: {
    regression: { native: true, scroll: { x: 0, y: 640 } },
  },
};

// #497: a scroll lock under a sticky header
export const ScrollLockSticky: Fixture = {
  render: () =>
    `<div style="position:sticky;top:0;height:40px;background:#ffcc66"></div>` +
    Array.from(
      { length: 12 },
      (_, i) =>
        `<div style="height:260px;background:hsl(${i * 30} 60% 80%)"></div>`,
    ).join(''),
  play: ({ canvasElement }) => {
    const lock = () => {
      if (!canvasElement.isConnected) {
        window.removeEventListener('scroll', lock);
        return;
      }
      window.scrollTo(0, 0);
    };
    window.addEventListener('scroll', lock);
  },
  parameters: { regression: { native: true } },
};

// #497: the scroll events of the capture do not reach the page after it,
// here a listener that would send the window to 500
export const ScrollListenerAfterCapture: Fixture = {
  render: () => `<div style="height:3000px;${STRIPES}"></div>`,
  play: ({ canvasElement }) => {
    const jump = () => {
      if (!canvasElement.isConnected) {
        window.removeEventListener('scroll', jump);
        return;
      }
      if (window.scrollY !== 500) {
        window.scrollTo({ top: 500, behavior: 'instant' });
      }
    };
    window.addEventListener('scroll', jump);
  },
  parameters: { regression: { native: true, scroll: { x: 0, y: 0 } } },
};

// #503: a sticky bar at the end of the page whose content overflows it
// extends the page until the capture holds the bar in place, after which the
// window scrolls 20px less
export const StickyOverflowAtEnd: Fixture = {
  render: () => `
    <div style="height:1480px;${STRIPES}"></div>
    <div style="position:sticky;bottom:0;height:40px;background:#aaffff">
      <div style="width:50%;height:60px;background:#c0392b"></div>
    </div>`,
  parameters: { regression: { native: true } },
};
