import { TallContent } from './TallContent';
import { ViewportProbe } from './ViewportProbe';

/**
 * Stories that set a Storybook viewport. The `storybook` project captures
 * them at that viewport (`storybookViewport: true`), while the `wide` and
 * `hidpi` projects capture them at their plugin `viewport`.
 */
export default {
  title: 'Example/StorybookViewport',
  component: ViewportProbe,
  parameters: {
    layout: 'fullscreen',
  },
};

const smallMobile = { viewport: { value: 'mobile1', isRotated: false } };

/**
 * The `viewport` global: "Small mobile" (320x568)
 */
export const Mobile = {
  globals: smallMobile,
};

/**
 * `parameters.viewport.defaultViewport`: "Tablet" (834x1112)
 */
export const DefaultViewport = {
  parameters: {
    viewport: { defaultViewport: 'tablet' },
  },
};

/**
 * `parameters.screenshot.viewport` wins over the Storybook viewport: 500x568
 */
export const ScreenshotViewportWins = {
  globals: smallMobile,
  parameters: {
    screenshot: { viewport: { width: 500 } },
  },
};

/**
 * Taller than the viewport: stitched from 320x568 tiles
 */
export const TallMobile = {
  globals: smallMobile,
  render: TallContent,
};
