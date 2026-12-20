import type { Meta } from '@storybook/html-vite';
import { find, type Fixture } from '../src/story.js';

// #386, fixed by #442: the stories of a file share one page, so what a failed
// capture leaves in it shows up in the next story's image.
const meta: Meta = { title: 'Cleanup' };

export default meta;

const MASKED = { x: 100, y: 100, width: 200, height: 100 };

export const FailedCapture: Fixture = {
  render: () => `
    <div class="secret" style="position:absolute;top:${MASKED.y}px;left:${MASKED.x}px;width:${MASKED.width}px;height:${MASKED.height}px"></div>
    <canvas width="100" height="100" style="position:absolute;top:400px;left:100px"></canvas>`,
  // Repainting a canvas changes no page metric, so the capture waits only for
  // the retakes, which never match.
  play: ({ canvasElement }) => {
    const context = find<HTMLCanvasElement>(canvasElement, 'canvas').getContext(
      '2d',
    )!;
    let frame = 0;
    const paint = () => {
      if (!canvasElement.isConnected) {
        return;
      }
      frame++;
      context.fillStyle = `rgb(${frame % 256} ${Math.floor(frame / 256) % 256} 0)`;
      context.fillRect(0, 0, 100, 100);
      requestAnimationFrame(paint);
    };
    paint();
  },
  parameters: {
    screenshot: {
      mask: '.secret',
      flakiness: { retake: { retries: 3, interval: 50 } },
    },
    regression: { captureError: 'RetakeExceededError' },
  },
};

export const AfterFailedCapture: Fixture = {
  render: () => '<div></div>',
  parameters: {
    screenshot: { checks: { emptyRender: false } },
    regression: {
      regions: [
        {
          name: 'page where the failed capture drew its mask',
          ...MASKED,
          color: '#ffffff',
        },
      ],
    },
  },
};

// #493: the stylesheet that holds a pseudo-element in place
export const PinnedPseudoElementsCapture: Fixture = {
  render: () => `
    <style>
      .pf::before { content: ''; position: fixed; top: 120px; left: 100px; width: 200px; height: 60px; background: #c0392b; }
      #dd::backdrop { background: rgba(0, 0, 128, .3); }
    </style>
    <div style="height:1480px"><div class="pf"></div><dialog id="dd"></dialog></div>`,
  play: ({ canvasElement }) => {
    find<HTMLDialogElement>(canvasElement, '#dd').showModal();
  },
  parameters: {
    regression: { size: { width: 1280, height: 1480 }, native: true },
  },
};

export const AfterPinnedPseudoElementsCapture: Fixture = {
  render: () => '<div></div>',
  play: () => {
    if (document.adoptedStyleSheets.length > 0) {
      throw new Error('the capture left a stylesheet in the page');
    }
  },
  parameters: {
    screenshot: { checks: { emptyRender: false } },
  },
};
