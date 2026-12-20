import type { Meta } from '@storybook/html-vite';
import { find, type Fixture } from '../src/story.js';

// A sticky element that styles itself with `@container scroll-state(stuck: …)`
// is drawn in the style it has stuck on the first screen, as in Playwright's
// full-page screenshot.
const meta: Meta = { title: 'PinnedScrollState' };

export default meta;

const parameters = {
  layout: 'fullscreen',
  screenshot: { fullPage: true },
  regression: { native: true },
} as const;

const style = `
  <style>
    .ss-wrap { container-type: scroll-state; position: sticky; bottom: 0 }
    .ss-top { top: 0; bottom: auto }
    .ss-bar { background: #ffffff; padding: 12px; border-top: 1px solid #999999 }
    @container scroll-state(stuck: bottom) {
      .ss-bar { background: #ffdddd; box-shadow: 0 -6px 12px rgba(0, 0, 0, 0.4) }
    }
    @container scroll-state(stuck: top) {
      .ss-bar { background: #ddffdd; box-shadow: 0 6px 12px rgba(0, 0, 0, 0.4) }
    }
  </style>`;

// #495: a `bottom: 0` bar below the first screen is stuck to its bottom
export const StuckBottom: Fixture = {
  render: () => `
    <div>${style}
      <div style="height:1800px"></div>
      <div class="ss-wrap"><div class="ss-bar">stuck bottom</div></div>
      <div style="height:600px"></div>
    </div>`,
  parameters,
};

// #495: a `top: 0` header is stuck to the top once the page is scrolled
export const StuckTopAfterScroll: Fixture = {
  render: () => `
    <div>${style}
      <div style="height:300px"></div>
      <div class="ss-wrap ss-top"><div class="ss-bar">stuck top</div></div>
      <div style="height:2000px"></div>
    </div>`,
  play: () => {
    window.scrollTo({ top: 400, behavior: 'instant' });
  },
  parameters,
};

// #495: a bar inside the first screen is not stuck
export const NotStuck: Fixture = {
  render: () => `
    <div>${style}
      <div style="height:300px"></div>
      <div class="ss-wrap"><div class="ss-bar">not stuck</div></div>
      <div style="height:2000px"></div>
    </div>`,
  parameters,
};

// #495: the `top` header of a page that has not scrolled is stuck at y 0
export const StuckTopAtStart: Fixture = {
  render: () => `
    <div>${style}
      <div class="ss-wrap ss-top"><div class="ss-bar">stuck top</div></div>
      <div style="height:2400px"></div>
    </div>`,
  parameters,
};

// #495: the bar sticks within a section that ends below the first screen, so
// each chunk must keep it clamped to that section as the first screen does
export const StuckInSection: Fixture = {
  render: () => `
    <div>${style}
      <section style="height:900px">
        <div class="ss-wrap ss-top"><div class="ss-bar">stuck top</div></div>
        <div style="height:1500px"></div>
      </section>
      <div style="height:1200px"></div>
    </div>`,
  play: () => {
    window.scrollTo({ top: 1200, behavior: 'instant' });
  },
  parameters,
};

// #495: both a `top` and a `bottom` inset on the same element, which the
// capture moves per chunk and puts back
let wrap: HTMLElement | undefined;
export const StuckBothEdges: Fixture = {
  render: () => `
    <div>${style}
      <div style="height:1500px"></div>
      <div class="ss-wrap" style="top:20px;bottom:20px"><div class="ss-bar">both</div></div>
      <div style="height:900px"></div>
    </div>`,
  play: ({ canvasElement }) => {
    wrap = find(canvasElement, '.ss-wrap');
  },
  parameters: {
    ...parameters,
    regression: {
      native: true,
      afterCapture: () => {
        const style = wrap?.style.cssText;
        return style === 'top: 20px; bottom: 20px;'
          ? []
          : [
              `the bar's inline style is "${style}", the story rendered top: 20px; bottom: 20px;`,
            ];
      },
    },
  },
};
