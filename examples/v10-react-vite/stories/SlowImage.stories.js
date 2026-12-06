import { LateSlowImage, SlowImage } from './SlowImage';

/**
 * The capture waits for an image that is still loading when it starts, so
 * both stories show the green image rather than an empty frame.
 */
export default {
  title: 'Example/SlowImage',
  parameters: {
    screenshot: {
      fullPage: false,
    },
  },
};

export const InFirstRender = {
  render: SlowImage,
};

export const RenderedLater = {
  render: LateSlowImage,
};
