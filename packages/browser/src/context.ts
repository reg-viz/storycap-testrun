import type { ScreenshotContext } from '@storycap-testrun/internal';

/**
 * Screenshot context for browser environment with test file information
 */
export type BrowserScreenshotContext = ScreenshotContext & {
  file: string;
  /**
   * The story's display name (`name` in the story, or the name Storybook
   * derives from the export name), with path separators and other characters
   * that are unsafe in a file name replaced by `_`. `name` is the export name.
   */
  displayName: string;
};
