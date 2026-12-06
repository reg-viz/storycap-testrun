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
  /**
   * The name of the CSF Next `.test()` child the test runs, made safe for a
   * file name in the same way as `displayName`, or `''` for a story without
   * children and for the base test of a story with them. In a child test,
   * `name` is `<export name>/<testName>`.
   */
  testName: string;
};
