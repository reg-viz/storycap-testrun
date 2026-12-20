import type { Meta } from '@storybook/html-vite';
import { find, type Fixture } from '../src/story.js';

// #496: pages that change when the window scrolls. The capture scrolls the
// window for each chunk, and Playwright's own full-page screenshot does not,
// so the page must be captured as the screen before the capture shows it.
const meta: Meta = { title: 'ScrollReaction' };

export default meta;

const sections = Array.from(
  { length: 12 },
  (_, i) =>
    `<section style="height:260px;background:${i % 2 === 0 ? '#ffffff' : '#eeeeee'}">${i}</section>`,
).join('');

// The scroll listener of the story rendered last, removed before the next
// story renders in the same page
let stop = (): void => {};

const onScroll = (listener: () => void): void => {
  stop();
  window.addEventListener('scroll', listener);
  stop = () => window.removeEventListener('scroll', listener);
};

// #496: a sticky header that a scroll listener shrinks once scrolled
export const ShrinkingHeader: Fixture = {
  render: () => `
    <div>
      <header style="position:sticky;top:0;padding:40px;background:#0099ff;color:#fff">hero</header>
      <div style="height:2200px;background:repeating-linear-gradient(#fff 0 50px,#eee 50px 100px)"></div>
    </div>`,
  play: ({ canvasElement }) => {
    const header = find(canvasElement, 'header');
    onScroll(() => {
      const scrolled = window.scrollY > 10;
      header.style.padding = scrolled ? '8px' : '40px';
      header.style.background = scrolled ? '#990000' : '#0099ff';
      header.textContent = scrolled ? 'compact' : 'hero';
    });
  },
  parameters: { screenshot: { fullPage: true }, regression: { native: true } },
};

// #496: a back-to-top button rendered once scrolled, a task after the
// scroll event as a React state update renders it
export const BackToTop: Fixture = {
  render: () => `<div>${sections}</div>`,
  play: ({ canvasElement }) => {
    const page = find(canvasElement, 'div');
    onScroll(() => {
      const show = window.scrollY > 300;
      setTimeout(() => {
        page.querySelector('button')?.remove();
        if (show) {
          page.insertAdjacentHTML(
            'beforeend',
            '<button style="position:fixed;right:24px;bottom:24px;padding:12px 20px;background:#cc0000;color:#fff">Back to top</button>',
          );
        }
      });
    });
  },
  parameters: { screenshot: { fullPage: true }, regression: { native: true } },
};

// #496: a header in the flow that a scroll listener makes fixed once scrolled
export const HeaderTurnsFixed: Fixture = {
  render: () => `
    <div>
      <header style="height:56px;background:#9fdf9f">Header</header>
      ${sections}
    </div>`,
  play: ({ canvasElement }) => {
    const header = find(canvasElement, 'header');
    onScroll(() => {
      const scrolled = window.scrollY > 0;
      header.style.position = scrolled ? 'fixed' : '';
      header.style.top = scrolled ? '0' : '';
      header.style.width = scrolled ? '100%' : '';
      header.style.background = scrolled ? '#cc3333' : '#9fdf9f';
    });
  },
  parameters: { screenshot: { fullPage: true }, regression: { native: true } },
};

// #496: a fixed header under a banner, whose `top` a scroll listener writes
export const FixedHeaderUnderBanner: Fixture = {
  render: () => `
    <div>
      <div style="height:40px;background:#ffcc66">Banner</div>
      <header style="position:fixed;top:40px;left:0;right:0;height:56px;background:#3366cc;color:#fff">Header</header>
      ${sections}
    </div>`,
  play: ({ canvasElement }) => {
    const header = find(canvasElement, 'header');
    onScroll(() => {
      header.style.top = `${Math.max(0, 40 - window.scrollY)}px`;
    });
  },
  parameters: { screenshot: { fullPage: true }, regression: { native: true } },
};

// #496: a list virtualized on the window renders the rows the window shows in
// a scroll listener, so below the first screen it stays empty, as in
// Playwright's screenshot, which does not scroll
export const WindowVirtualizedList: Fixture = {
  render: () => '<div style="position:relative;height:4000px"></div>',
  play: ({ canvasElement }) => {
    const list = find(canvasElement, 'div');
    const rowHeight = 40;
    const draw = () => {
      const first = Math.floor(window.scrollY / rowHeight);
      // The rows of the 720px window of the capture: the story renders
      // before the capture resizes the window to it
      const count = 19;
      list.innerHTML = Array.from({ length: count }, (_, i) => {
        const row = first + i;
        return `<div style="position:absolute;top:${row * rowHeight}px;left:0;right:0;height:${rowHeight}px;background:${row % 2 === 0 ? '#ddeeff' : '#ffffff'}">${row}</div>`;
      }).join('');
    };
    draw();
    onScroll(draw);
  },
  parameters: { screenshot: { fullPage: true }, regression: { native: true } },
};

// The observer of the story rendered last
let disconnect = (): void => {};

// Renders a sticky header and a sentinel 300px down the page, and calls
// `onLeave` or `onEnter` when the page is scrolled past the sentinel or back
const observeSentinel = (
  canvasElement: HTMLElement,
  { onLeave, onEnter }: { onLeave: () => void; onEnter?: () => void },
): void => {
  const sentinel = document.createElement('div');
  sentinel.style.cssText = 'position:absolute;top:300px;height:1px;width:1px';
  canvasElement.append(sentinel);
  const observer = new IntersectionObserver((entries) => {
    const entry = entries.at(-1)!;
    if (entry.isIntersecting) onEnter?.();
    else onLeave();
  });
  observer.observe(sentinel);
  disconnect();
  disconnect = () => observer.disconnect();
};

const stickyHeader =
  '<header style="position:sticky;top:0;height:56px;background:#9fdf9f">Header</header>';

// #496: an IntersectionObserver removes the sticky header from the layout
// once the page is scrolled past 300px. The page gets shorter while the
// capture scrolls through it, and is taken again as it is then.
export const StickyRemovedOnScroll: Fixture = {
  render: () => `<div>${stickyHeader}${sections}</div>`,
  play: ({ canvasElement }) => {
    const header = find(canvasElement, 'header');
    observeSentinel(canvasElement, {
      onLeave: () => {
        header.style.display = 'none';
      },
    });
  },
  parameters: {
    screenshot: { fullPage: true },
    regression: {
      size: { width: 1280, height: 3120 },
      // Every section where it lies without the header, so that a seam of
      // chunks taken before and after the header went away fails
      regions: Array.from({ length: 12 }, (_, i) => ({
        name: `section ${i}`,
        x: 100,
        y: i * 260,
        width: 1180,
        height: 260,
        color: i % 2 === 0 ? '#ffffff' : '#eeeeee',
      })),
    },
  },
};

// #496: the header comes back when the page is scrolled to the top, so the
// page gets shorter in every capture
export const StickyToggledOnScroll: Fixture = {
  render: () => `<div>${stickyHeader}${sections}</div>`,
  play: ({ canvasElement }) => {
    const header = find(canvasElement, 'header');
    observeSentinel(canvasElement, {
      onLeave: () => {
        header.style.display = 'none';
      },
      onEnter: () => {
        header.style.display = '';
      },
    });
  },
  parameters: {
    screenshot: { fullPage: true },
    regression: {
      captureError: 'The page got smaller in each of 3 full-page captures',
      deterministic: false,
    },
  },
};
