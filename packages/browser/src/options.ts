import type {
  ResolvedScreenshotOptions,
  ScreenshotOptions,
} from '@storycap-testrun/internal';
import type { BrowserPage } from 'vitest/browser';
import type { BrowserScreenshotContext } from './context';

/**
 * Screenshot options for Vitest browser environment
 */
export type BrowserScreenshotOptions = ScreenshotOptions<
  BrowserPage,
  BrowserScreenshotContext
> & {
  /**
   * Experimental. Lays the story out by its `layout` parameter (`padded` when
   * unset) while it is captured, as Storybook's preview does. Off by default,
   * since it changes the images of existing stories.
   */
  layout?: boolean;
  /**
   * Experimental. Captures a story larger than the viewport in one shot, by
   * growing its frame to the size of its content, rather than by scrolling
   * and stitching viewport-sized tiles, which repeats `position: fixed` and
   * `position: sticky` elements in every tile. Off by default, since the
   * story then renders in a frame larger than the viewport.
   */
  growFrame?: boolean;
};

/**
 * Resolved screenshot options for Vitest browser environment
 */
export type BrowserResolvedScreenshotOptions = ResolvedScreenshotOptions<
  BrowserPage,
  BrowserScreenshotContext
>;
