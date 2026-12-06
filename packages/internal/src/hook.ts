import type { ScreenshotContext } from './context';

/**
 * Lifecycle hooks for screenshot operations.
 *
 * `teardown` runs once the capture has started, whether it succeeded, failed,
 * or was stopped, so it is the place to undo page changes made in `setup` or
 * `preCapture`. It may run when no other phase of the hook ran, so it must be
 * safe to call when there is nothing to undo.
 */
export type ScreenshotHook<Page, Context extends ScreenshotContext> = {
  setup?: (page: Page, context: Context) => Promise<void>;
  preCapture?: (page: Page, context: Context) => Promise<void>;
  postCapture?: (
    page: Page,
    context: Context,
    filepath: string,
  ) => Promise<void>;
  teardown?: (page: Page, context: Context) => Promise<void>;
};

/**
 * Processed hook that ensures all lifecycle methods are present
 */
export type ScreenshotHookProcessor<
  Page,
  Context extends ScreenshotContext,
> = Required<ScreenshotHook<Page, Context>>;

/**
 * Creates a processor that executes hooks sequentially during screenshot lifecycle.
 * Once `signal` aborts, no further hook starts and the phase rejects with the signal's reason.
 * `teardown` ignores the signal, runs the hooks in reverse order, and runs every
 * hook even when one rejects; it then rejects with the error, or an
 * `AggregateError` when more than one hook rejected.
 */
export const createHookProcessor = <Page, Context extends ScreenshotContext>(
  hooks: ScreenshotHook<Page, Context>[],
  signal?: AbortSignal,
): ScreenshotHookProcessor<Page, Context> => ({
  async setup(page: Page, context: Context) {
    for (const hook of hooks) {
      signal?.throwIfAborted();
      await hook.setup?.(page, context);
    }
  },

  async preCapture(page: Page, context: Context) {
    for (const hook of hooks) {
      signal?.throwIfAborted();
      await hook.preCapture?.(page, context);
    }
  },

  async postCapture(page: Page, context: Context, filepath: string) {
    for (const hook of hooks) {
      signal?.throwIfAborted();
      await hook.postCapture?.(page, context, filepath);
    }
  },

  async teardown(page: Page, context: Context) {
    const errors: unknown[] = [];
    for (const hook of [...hooks].reverse()) {
      try {
        await hook.teardown?.(page, context);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length === 1) {
      throw errors[0];
    }
    if (errors.length > 1) {
      throw new AggregateError(errors, 'Multiple teardown hooks failed');
    }
  },
});
