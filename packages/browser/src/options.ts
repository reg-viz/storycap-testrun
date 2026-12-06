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
};

/**
 * Resolved screenshot options for Vitest browser environment
 */
export type BrowserResolvedScreenshotOptions = ResolvedScreenshotOptions<
  BrowserPage,
  BrowserScreenshotContext
>;
