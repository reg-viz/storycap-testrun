import type { Preview } from '@storybook/html-vite';

const preview: Preview = {
  parameters: {
    // Fixtures place their boxes from the top-left corner of the page.
    layout: 'fullscreen',
  },
};

export default preview;
