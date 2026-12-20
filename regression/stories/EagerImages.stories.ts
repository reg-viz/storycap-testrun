import type { Meta } from '@storybook/html-vite';
import type { Fixture } from '../src/story.js';

// #506: images that start loading with the page are waited for before the
// first take, so no chunk of a full-page capture is taken while one loads.
const meta: Meta = { title: 'EagerImages' };

export default meta;

export const SlowImages: Fixture = {
  render: () =>
    Array.from(
      { length: 8 },
      (_, i) =>
        `<div style="height:600px"><img width="300" height="200" src="/__slow-image.svg?delay=1500&id=eager${i}"></div>`,
    ).join(''),
  parameters: {
    regression: {
      size: { width: 1280, height: 4800 },
      // Not `native`: Playwright's own screenshot does not wait for images
      // that the story renders after the page loaded.
      regions: Array.from({ length: 8 }, (_, i) => ({
        name: `image of row ${i}`,
        x: 0,
        y: 600 * i,
        width: 300,
        height: 200,
        color: '#2e7d32',
      })),
    },
  },
};
