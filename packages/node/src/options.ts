import type {
  ResolvedScreenshotOptions,
  ScreenshotDiagnosticsOptions,
  ScreenshotOptions,
  ScreenshotOutputOptions,
} from '@storycap-testrun/internal';
import type { Page } from 'playwright';
import type { NodeScreenshotContext } from './context';

/**
 * Screenshot options for Node.js environment with Playwright
 */
export type NodeScreenshotOptions = ScreenshotOptions<
  Page,
  NodeScreenshotContext
> & {
  output?: ScreenshotOutputOptions<NodeScreenshotContext>;
  /**
   * Where storycap writes diagnostics, and whether it diagnoses a failed
   * capture. `dir` defaults to `__storycap_diagnostics__` in the current
   * working directory.
   */
  diagnostics?: ScreenshotDiagnosticsOptions;
};

/**
 * Resolved screenshot options for Node.js environment with Playwright
 */
export type NodeResolvedScreenshotOptions = ResolvedScreenshotOptions<
  Page,
  NodeScreenshotContext
>;
