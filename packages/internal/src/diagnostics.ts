import type { ScreenshotContext } from './context';
import type { ScreenshotCheckName } from './validate';

/**
 * Directory for what storycap writes besides screenshots, relative to the
 * current working directory. It stays out of the screenshot output, since
 * tools such as reg-suit compare every image in that directory.
 */
export const DEFAULT_DIAGNOSTICS_DIR = '__storycap_diagnostics__';

/**
 * Configuration for where storycap writes diagnostics
 */
export type ScreenshotDiagnosticsOptions = {
  /**
   * Directory for diagnostics files. A relative path is resolved against the
   * current working directory. Defaults to `DEFAULT_DIAGNOSTICS_DIR`.
   */
  dir?: string;
  /**
   * Records why a capture failed when its page does not settle or its
   * retakes never match: storycap watches the page for a second, writes what
   * it saw under `<dir>/failures/`, and puts a summary in the error.
   * `screenshot()` first removes what an earlier run wrote for the story.
   * Defaults to `true`.
   */
  failures?: boolean;
  /**
   * Writes a record of every capture, passing or failing, to
   * `<dir>/records/`, so that the records of two runs can be compared to find
   * what differed between them: the story's text, the images, fonts and
   * requests it loaded, the time spent in each wait, and the number of
   * captures. `RECORDS_ENVIRONMENT_VARIABLE` wins over this option. Defaults
   * to `false`.
   */
  records?: boolean;
};

/**
 * Environment variable that turns strict mode off (`0`, `false` or an empty
 * value) or on (any other value, such as `1`) for a run without editing the
 * config. It wins over the `strict` option.
 */
export const STRICT_ENVIRONMENT_VARIABLE = 'STORYCAP_STRICT';

/**
 * Environment variable that turns capture records off (`0`, `false` or an
 * empty value) or on (any other value, such as `1`) for a run without editing
 * the config. It wins over the `diagnostics.records` option.
 */
export const RECORDS_ENVIRONMENT_VARIABLE = 'STORYCAP_RECORDS';

/**
 * Reads the value of an on/off environment variable, such as
 * `STRICT_ENVIRONMENT_VARIABLE` or `RECORDS_ENVIRONMENT_VARIABLE`:
 * `undefined` when it is unset, so the option applies; `false` for an empty
 * string, `0` or `false`; `true` for anything else.
 */
export const parseEnvironmentFlag = (
  value: string | undefined,
): boolean | undefined => {
  if (value === undefined) {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  return !(normalized === '' || normalized === '0' || normalized === 'false');
};

/**
 * A capture that passed but may be wrong, reported by one of the checks
 */
export type ScreenshotWarning<Context extends ScreenshotContext> = {
  check: ScreenshotCheckName;
  message: string;
  story: Context;
};
