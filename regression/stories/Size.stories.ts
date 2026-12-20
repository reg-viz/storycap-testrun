import type { Meta } from '@storybook/html-vite';
import type { Fixture } from '../src/story.js';

const meta: Meta = { title: 'Size' };

export default meta;

export const Viewport: Fixture = {
  render: () =>
    '<div style="position:absolute;top:100px;left:200px;width:300px;height:150px;background:#3366cc"></div>',
  parameters: {
    regression: {
      size: { width: 1280, height: 720 },
      regions: [
        {
          name: 'blue box',
          x: 200,
          y: 100,
          width: 300,
          height: 150,
          color: '#3366cc',
        },
        {
          name: 'page',
          x: 600,
          y: 300,
          width: 100,
          height: 100,
          color: '#ffffff',
        },
      ],
      native: true,
    },
  },
};

export const FullPage: Fixture = {
  render: () =>
    '<div style="height:2000px;background:linear-gradient(#ffffff 0 1000px,#cc3366 1000px)"></div>',
  parameters: {
    regression: {
      size: { width: 1280, height: 2000 },
      regions: [
        {
          name: 'lower half',
          x: 0,
          y: 1000,
          width: 1280,
          height: 1000,
          color: '#cc3366',
        },
      ],
      native: true,
    },
  },
};

export const ViewportOnly: Fixture = {
  render: () =>
    '<div style="height:2000px;background:linear-gradient(#ffffff 0 1000px,#cc3366 1000px)"></div>',
  parameters: {
    screenshot: { fullPage: false },
    regression: { size: { width: 1280, height: 720 } },
  },
};

export const ViewportOverride: Fixture = {
  render: () =>
    '<div style="height:2000px;background:linear-gradient(#ffffff 0 1000px,#cc3366 1000px)"></div>',
  parameters: {
    screenshot: { fullPage: false, viewport: { width: 800, height: 1100 } },
    regression: {
      size: { width: 800, height: 1100 },
      regions: [
        {
          name: 'lower half',
          x: 0,
          y: 1000,
          width: 800,
          height: 100,
          color: '#cc3366',
        },
      ],
    },
  },
};
