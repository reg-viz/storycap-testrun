import type { Meta } from '@storybook/html-vite';
import type { Fixture } from '../src/story.js';

// #505: a capture that the runner gave up on kept scrolling the page, and the
// next story was captured scrolled. The first story is cut off the way a
// Vitest hook timeout cuts it off (`abortCapture`) while its capture is still
// scrolling; the second must be captured at the top of its page.
const meta: Meta = { title: 'HookTimeout' };

export default meta;

export const CutOffFullPage: Fixture = {
  // Tall enough that the capture is still in its chunk loop when the next
  // story renders and is captured.
  render: () => `
    <div style="position:fixed;top:0;left:0;right:0;height:50px;background:#000080"></div>
    <div style="height:150000px;background:repeating-linear-gradient(#ffffff 0 100px,#eeeeff 100px 200px)"></div>`,
  parameters: { regression: { abortCapture: true } },
};

export const AfterCutOffFullPage: Fixture = {
  render: () => `
    <div style="height:3000px;background:linear-gradient(#ffffff 0 100px,#c0392b 100px 200px,#ffffff 200px)"></div>`,
  parameters: {
    screenshot: { fullPage: false },
    regression: {
      size: { width: 1280, height: 720 },
      regions: [
        {
          name: 'top of the page',
          x: 0,
          y: 0,
          width: 1280,
          height: 100,
          color: '#ffffff',
        },
        {
          name: 'band below the top',
          x: 0,
          y: 100,
          width: 1280,
          height: 100,
          color: '#c0392b',
        },
      ],
    },
  },
};

// #507: a cut-off capture of a page the story scrolled puts it back where
// the story left it, not at the top
export const CutOffScrolledFullPage: Fixture = {
  ...CutOffFullPage,
  play: () => {
    window.scrollTo({ top: 300, behavior: 'instant' });
  },
};
