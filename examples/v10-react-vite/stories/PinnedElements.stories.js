import {
  MaskedFooter as MaskedFooterStory,
  PinnedElements,
  SizedOverlay as SizedOverlayStory,
} from './PinnedElements';

export default {
  title: 'Example/PinnedElements',
  component: PinnedElements,
  parameters: {
    layout: 'fullscreen',
  },
};

/**
 * Sticky and fixed elements are pinned to the viewport, so a naive
 * scroll-and-stitch capture paints them into every chunk. Each one should
 * appear exactly once here, where the first screen shows it, as Playwright
 * paints a full-page screenshot of a page.
 */
export const FullPage = {};

/**
 * The same story without stitching, as the reference for where each pinned
 * element sits on screen.
 */
export const ViewportOnly = {
  parameters: {
    screenshot: {
      fullPage: false,
    },
  },
};

/**
 * A full-screen overlay sized by `width` and `height`, expected over the
 * first screen only.
 */
export const SizedOverlay = {
  render: SizedOverlayStory,
};

/**
 * A fixed footer hidden by the `mask` parameter; the mask has to cover it.
 */
export const MaskedFooter = {
  render: MaskedFooterStory,
  parameters: {
    screenshot: {
      mask: '.pinned-masked-footer',
    },
  },
};
