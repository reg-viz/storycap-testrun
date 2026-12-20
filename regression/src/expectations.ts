/**
 * A rectangle in CSS pixels of the captured image, from its top-left corner
 */
export type Rect = { x: number; y: number; width: number; height: number };

/**
 * A rectangle of the image that must be one color throughout
 */
export type SolidRegion = Rect & {
  /** Named in the failure message, such as `mask over .secret` */
  name: string;
  /** `#rrggbb` */
  color: string;
};

/**
 * What a story's capture must look like, set as `parameters.regression`
 */
export type RegressionExpectations = {
  /** Size of the image in CSS pixels; the device pixel ratio is applied */
  size?: { width: number; height: number };
  /** Rectangles that must each be one color */
  regions?: SolidRegion[];
  /**
   * The image must equal, pixel for pixel, Playwright's own
   * `page.screenshot({ fullPage: true })` of the story's `iframe.html` in a
   * built Storybook, taken in the same browser context at the storycap
   * viewport
   */
  native?: boolean;
  /**
   * Hovers the first element this selector matches with the real mouse before
   * each capture, since a story's own play function cannot import
   * `vitest/browser` and still be built for the native screenshot. A story
   * with this key cannot be `native`.
   */
  hover?: string;
  /**
   * Where the window must be scrolled to, in CSS pixels, once
   * `screenshot()` resolved
   */
  scroll?: { x: number; y: number };
  /**
   * Capturing the story, rendering it again and capturing it again gives the
   * same bytes. On by default; turn it off only for a story whose capture
   * fails on purpose.
   */
  deterministic?: boolean;
  /**
   * `screenshot()` must reject with an error whose name or message contains
   * this text. The image checks are skipped, since no image is written.
   */
  captureError?: string;
  /**
   * The test ends the capture the way a Vitest `hookTimeout` does: it aborts
   * the test's signal once the capture has scrolled the page. `screenshot()`
   * must reject with the abort. No image is checked, and the story after it
   * must find its page as if the capture had never run. A real hook timeout
   * would fail the run, so the signal is aborted by hand.
   */
  abortCapture?: boolean;
  /**
   * Runs in the page once `screenshot()` resolved and returns what the page
   * got wrong, for a story whose capture must leave the DOM as the story's
   * own code last rendered it
   */
  afterCapture?: () => string[];
  /**
   * Marks the story as expected to fail, with the reason and the issue that
   * tracks it. The run fails when the story passes, so that the fix removes
   * the mark. A rejected `screenshot()` counts as a failure of the story; an
   * error in the checks themselves fails the run.
   */
  fails?: string;
};

/**
 * Where the storycap plugin writes each story's image, relative to
 * `OUTPUT_DIR`
 */
export const outputFile = (story: { id: string }): string => `${story.id}.png`;

/**
 * The storycap plugin viewport, which the native screenshot uses as well
 */
export const VIEWPORT: { width: number; height: number } = {
  width: 1280,
  height: 720,
};
