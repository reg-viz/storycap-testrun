import type { Meta } from '@storybook/html-vite';
import type { Fixture } from '../src/story.js';

// Each check must catch what it looks for: these stories break one check
// each and are marked as expected to fail, so the run fails if a check stops
// catching it.
const meta: Meta = { title: 'Checks' };

export default meta;

export const RegionMismatch: Fixture = {
  render: () =>
    '<div style="position:absolute;top:0;left:0;width:100px;height:100px;background:#3366cc"></div>',
  parameters: {
    regression: {
      regions: [
        { name: 'box', x: 0, y: 0, width: 100, height: 100, color: '#cc3366' },
      ],
      fails: 'the region check must catch a box of another color',
    },
  },
};

export const SizeMismatch: Fixture = {
  render: () => '<div></div>',
  parameters: {
    screenshot: { checks: { emptyRender: false } },
    regression: {
      size: { width: 1280, height: 721 },
      fails: 'the size check must catch an image of another size',
    },
  },
};

// A random color could repeat and pass, so each render steps the hue.
let renders = 0;

export const Nondeterministic: Fixture = {
  render: () => {
    renders++;
    return `<div style="position:absolute;top:0;left:0;width:100px;height:100px;background:hsl(${(renders * 137) % 360} 70% 50%)"></div>`;
  },
  parameters: {
    regression: {
      fails:
        'the determinism check must catch a story that renders differently each time',
    },
  },
};

export const ScrollMismatch: Fixture = {
  render: () => '<div style="height:2000px;background:#eeeeee"></div>',
  play: () => {
    window.scrollTo({ top: 100, behavior: 'instant' });
  },
  parameters: {
    screenshot: { fullPage: false },
    regression: {
      scroll: { x: 0, y: 200 },
      fails: 'the scroll check must catch a window scrolled elsewhere',
    },
  },
};
