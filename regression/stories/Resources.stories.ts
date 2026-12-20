import type { Meta } from '@storybook/html-vite';
import type { Fixture } from '../src/story.js';

const meta: Meta = { title: 'Resources' };

export default meta;

// #416, fixed by #462: the capture waits for an image still loading.
export const SlowImage: Fixture = {
  render: () =>
    '<img src="/__slow-image.svg?delay=1500" width="300" height="200" style="position:absolute;top:100px;left:100px">',
  parameters: {
    regression: {
      regions: [
        {
          name: 'loaded image',
          x: 100,
          y: 100,
          width: 300,
          height: 200,
          color: '#2e7d32',
        },
      ],
    },
  },
};
