import {
  CPU_SLOWDOWN_ENVIRONMENT_VARIABLE,
  createScreenshotFunction,
  describeStory,
  diffRepeatTexts,
  inspectPage,
  isRepeatCaptureFailure,
  parseCpuSlowdownEnvironment,
  parseRepeatEnvironment,
  renderRepeatCaptureMarkdown,
  REPEAT_ENVIRONMENT_VARIABLE,
  RepeatCaptureError,
  resolveScreenshotOptions,
  summarizeRepeatCapture,
  type DefaultStabilityTimeout,
  type FrameComparison,
  type ObservedText,
  type RepeatCaptureImage,
  type RepeatCaptureResult,
  type ScreenshotAdapter,
  type ScreenshotOptions,
} from '@storycap-testrun/internal';
import type { BrowserPage } from 'vitest/browser';
import { cdp, commands, server } from 'vitest/browser';
import type { BrowserScreenshotContext } from './context';

/**
 * How a repeated capture runs, from `STORYCAP_REPEAT` and
 * `STORYCAP_CPU_SLOWDOWN`
 */
export type RepeatSettings = {
  count: number;
  /** The CPU slowdown factor, 1 for none */
  cpuSlowdown: number;
};

/**
 * Reads the repeat settings from the Vitest process, or `null` when
 * `STORYCAP_REPEAT` asks for no repeat
 */
export const readRepeatSettings = async (): Promise<RepeatSettings | null> => {
  const { repeat, cpuSlowdown } =
    await commands.__storycap_readRepeatEnvironment();
  const count = parseRepeatEnvironment(repeat);
  if (count == null) {
    // Not parsed: a value left over in the environment must not fail the
    // stories of a run that does not repeat.
    const slowdown = cpuSlowdown?.trim().toLowerCase() ?? '';
    if (!['', '0', 'false', '1'].includes(slowdown)) {
      await commands.__storycap_warn(
        `[storycap-testrun] ${CPU_SLOWDOWN_ENVIRONMENT_VARIABLE} is set, but it slows the CPU only while ${REPEAT_ENVIRONMENT_VARIABLE} captures a story repeatedly, so it has no effect in this run.`,
      );
    }
    return null;
  }
  return { count, cpuSlowdown: parseCpuSlowdownEnvironment(cpuSlowdown) };
};

// Left of Vitest's `hookTimeout` after the last capture, for writing the
// report and restoring the page.
const REPEAT_HOOK_MARGIN = 1000;

// The most a comparison with image 1 may take, as for failure diagnostics.
const REPEAT_COMPARE_BUDGET = 5000;

type BrowserAdapter<TContext> = ScreenshotAdapter<
  BrowserPage,
  TContext,
  BrowserScreenshotContext
>;

/**
 * Captures the story `settings.count` times, rendering it again before each
 * capture after the first (and before the first too under a CPU slowdown, so
 * that every render runs at that speed), and writes the captures and a report
 * under `<diagnostics.dir>/repeat/`. Fails with `RepeatCaptureError` when the
 * captures differ, when the next capture would not fit in Vitest's `hookTimeout`, or
 * when fewer than two captures were taken.
 */
export const repeatScreenshot = async <TContext>({
  page,
  context,
  options,
  settings,
  createAdapter,
  rerender,
  getStabilityTimeout,
  startedAt,
  signal,
}: {
  page: BrowserPage;
  context: TContext;
  options: ScreenshotOptions<BrowserPage, BrowserScreenshotContext>;
  settings: RepeatSettings;
  /** Creates the adapter of one capture */
  createAdapter: () => BrowserAdapter<TContext>;
  /** Renders the story again, running its play function */
  rerender: (() => Promise<unknown>) | undefined;
  /** The default time limit for a capture given the time left of the hook */
  getStabilityTimeout: (left: number) => DefaultStabilityTimeout;
  /** When `screenshot()` was called, as `performance.now()` */
  startedAt: number;
  /** Aborts when Vitest gives up on the hook, as on its timeout */
  signal?: AbortSignal | undefined;
}): Promise<void> => {
  const ctx = createAdapter().createContext(context);
  const story = describeStory(ctx);
  if (rerender == null) {
    throw new Error(
      `Cannot capture ${story} repeatedly: its test context has no \`story.run()\` to render it again. ${REPEAT_ENVIRONMENT_VARIABLE} needs the \`@storybook/addon-vitest\` of Storybook 9 or later.`,
    );
  }
  const slowdown = settings.cpuSlowdown !== 1;
  if (slowdown && server.browser !== 'chromium') {
    throw new Error(
      `Cannot slow the CPU for ${story}: ${CPU_SLOWDOWN_ENVIRONMENT_VARIABLE} works only in Chromium, and this project runs ${server.browser}.`,
    );
  }
  // First, so that a story not captured keeps no captures of an earlier run.
  const files = await commands.__storycap_prepareRepeat(ctx, settings.count);
  const warnNotCaptured = () =>
    commands.__storycap_warn(
      `[storycap-testrun] ${story} was not captured, as its test failed or its \`screenshot.skip\` parameter is set, so ${REPEAT_ENVIRONMENT_VARIABLE} did not repeat it.`,
    );
  if (slowdown) {
    // Under a slowdown capture 1 comes from a render of its own, which would
    // run the play function of a story that already failed a second time.
    const first = createAdapter();
    const failed =
      !resolveScreenshotOptions(options).captureFailed &&
      first.hasFailed?.(context) === true;
    // Only `true` skips: another value is left to the capture, whose
    // validation fails the story with a `TypeError` naming it.
    if (failed || (await first.getParameters(page, context)).skip === true) {
      // As `createScreenshotFunction` does for a story it does not capture:
      // a failed story keeps only its own error.
      await first.diagnostics?.prepare(ctx).catch((error: unknown) => {
        if (!failed) {
          console.error(
            `Failed to remove the earlier failure diagnostics of ${story}:`,
            error,
          );
        }
      });
      await warnNotCaptured();
      return;
    }
  }

  const { hookTimeout } = server.config;
  const limited = Number.isFinite(hookTimeout) && hookTimeout > 0;

  let firstImage: string | null = null;
  const images: (RepeatCaptureImage & { hash: string })[] = [];
  const snapshots: (ObservedText[] | null | undefined)[] = [];
  // By capture number, `null` for one not taken, rather than only the files
  // taken: those would shift the later capture numbers in the report.
  const captures: (string | null)[] = [];
  const errors: string[] = [];
  let stopped: string | null = null;
  let longest = 0;

  const captureOnce = async (index: number): Promise<boolean> => {
    const base = createAdapter();
    const filepath = files[index] ?? '';
    let taken: {
      data: string;
      type: 'png' | 'jpeg' | 'webp';
      scale: 'css' | 'device';
      fullPage: boolean;
    } | null = null;
    let snapshot: ObservedText[] | null = null;
    let recorded = false;
    // Fixed here, at the start of the capture, rather than read when asked:
    // the failure diagnostics count `runnerTimeout` from that start, and ask
    // for it only after a failure when `flakiness.timeout` is set, so a value
    // read then would subtract the time spent twice.
    const stabilityTimeout: DefaultStabilityTimeout | null = limited
      ? getStabilityTimeout(
          Math.max(
            1,
            Math.floor(hookTimeout - (performance.now() - startedAt)),
          ),
        )
      : null;
    const adapter: BrowserAdapter<TContext> = {
      ...base,
      getDefaultStabilityTimeout: () =>
        stabilityTimeout ?? base.getDefaultStabilityTimeout(),
      resolveFilepath: async () => filepath,
      takeScreenshot: async (p, path, imageOptions) => {
        // Read just before each take, so the text is that of the image kept.
        snapshot = await (
          inspectPage({ type: 'text' }) as Promise<ObservedText[]>
        ).catch((error: unknown) => {
          errors.push(
            `Text of capture ${index + 1}: ${error instanceof Error ? error.message : String(error)}`,
          );
          return null;
        });
        const data: string = await base.takeScreenshot(p, path, imageOptions);
        taken = {
          data,
          type: imageOptions.type,
          scale: imageOptions.scale,
          fullPage: imageOptions.fullPage,
        };
        return data;
      },
    };
    // A hook rather than after `screenshot()` returns: in postCapture the
    // story is still laid out at the capture's viewport, so the elements of a
    // differing region are found where the image shows them.
    const record = {
      postCapture: async () => {
        if (taken == null) {
          return;
        }
        recorded = true;
        const hash = await base.createHash(taken.data);
        let image = images.find((candidate) => candidate.hash === hash);
        if (image == null) {
          let comparison: FrameComparison | null = null;
          if (firstImage == null) {
            firstImage = taken.data;
          } else {
            comparison = await (
              inspectPage({
                type: 'compare',
                frames: [firstImage, taken.data],
                mime: `image/${taken.type}`,
                scale: taken.scale,
                fullPage: taken.fullPage,
                // The comparison runs on the test's thread without yielding,
                // so it must stop itself before the hook's time runs out.
                budget: limited
                  ? Math.max(
                      0,
                      Math.min(
                        REPEAT_COMPARE_BUDGET,
                        Math.floor(
                          hookTimeout -
                            REPEAT_HOOK_MARGIN -
                            (performance.now() - startedAt),
                        ),
                      ),
                    )
                  : REPEAT_COMPARE_BUDGET,
              }) as Promise<FrameComparison>
            ).catch((error: unknown) => {
              errors.push(
                `Comparison of capture ${index + 1} with image 1: ${error instanceof Error ? error.message : String(error)}`,
              );
              return null;
            });
            if (comparison?.elementsComplete === false) {
              errors.push(
                `Elements at the regions where capture ${index + 1} differs from image 1: not looked up in every region, since the comparison ran out of time`,
              );
            }
          }
          image = { hash, captures: [], comparison };
          images.push(image);
        }
        image.captures.push(index + 1);
        snapshots[index] = snapshot;
        captures[index] = filepath;
      },
    };
    try {
      await createScreenshotFunction(adapter)(page, context, {
        ...options,
        hooks: [...(options.hooks ?? []), record],
      });
    } catch (error) {
      // On abort the error is Vitest's own hook timeout, already reported.
      if (error instanceof Error && signal?.aborted !== true) {
        error.message += `\nThis was capture ${index + 1} of ${settings.count} of the repeated capture (${REPEAT_ENVIRONMENT_VARIABLE}).`;
      }
      throw error;
    } finally {
      await commands.__storycap_resetPointer().catch(() => {});
    }
    return recorded;
  };

  // Once the hook times out, Vitest renders the next story while a render
  // or a capture here may still run, as neither can be cancelled. The
  // slowdown is turned off at once then and never touched again, so that a
  // late reset cannot undo the slowdown of the next story's repeat.
  const session = slowdown ? cdp() : null;
  let throttled = false;
  const restoreSpeed = async (): Promise<void> => {
    if (session == null || !throttled) {
      return;
    }
    throttled = false;
    await session
      .send('Emulation.setCPUThrottlingRate', { rate: 1 })
      .catch((error: unknown) => {
        console.error(
          `Failed to turn off the CPU slowdown after capturing ${story}:`,
          error,
        );
      });
  };
  const onAbort = () => {
    void restoreSpeed();
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  const untilAborted = <T>(promise: Promise<T>): Promise<T> =>
    signal == null
      ? promise
      : Promise.race([
          promise,
          new Promise<never>((_, reject) => {
            const abort = () => {
              reject(signal.reason);
            };
            if (signal.aborted) {
              abort();
            }
            signal.addEventListener('abort', abort, { once: true });
            void promise
              .finally(() => {
                signal.removeEventListener('abort', abort);
              })
              .catch(() => {});
          }),
        ]);
  try {
    signal?.throwIfAborted();
    if (session != null) {
      await session.send('Emulation.setCPUThrottlingRate', {
        rate: settings.cpuSlowdown,
      });
      throttled = true;
      if (signal?.aborted) {
        await restoreSpeed();
      }
    }
    for (let index = 0; index < settings.count; index += 1) {
      signal?.throwIfAborted();
      const iterationStart = performance.now();
      if (
        index > 0 &&
        limited &&
        iterationStart - startedAt + longest > hookTimeout - REPEAT_HOOK_MARGIN
      ) {
        stopped = `another capture would pass Vitest's \`hookTimeout\` of ${hookTimeout} ms, since one capture took up to ${Math.ceil(longest)} ms. Ask for fewer captures with ${REPEAT_ENVIRONMENT_VARIABLE}, or raise \`hookTimeout\` in the test config of the Vitest project that runs the stories`;
        break;
      }
      if (index > 0 || slowdown) {
        await untilAborted(Promise.resolve().then(() => rerender())).catch(
          (error: unknown) => {
            if (signal?.aborted) {
              throw error;
            }
            throw new Error(
              `Could not render ${story} again for capture ${index + 1} of ${settings.count} (${REPEAT_ENVIRONMENT_VARIABLE}): ${error instanceof Error ? error.message : String(error)}`,
              { cause: error },
            );
          },
        );
      }
      if (!(await captureOnce(index))) {
        if (index === 0) {
          await warnNotCaptured();
          return;
        }
        captures[index] = null;
        errors.push(`Capture ${index + 1} was not taken.`);
      }
      longest = Math.max(longest, performance.now() - iterationStart);
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
    // Later stories on this page would otherwise run slowed down.
    await restoreSpeed();
  }

  const result: RepeatCaptureResult<BrowserScreenshotContext> = {
    story: ctx,
    requested: settings.count,
    cpuSlowdown: settings.cpuSlowdown,
    captures,
    images: images.map(({ captures: at, comparison }) => ({
      captures: at,
      comparison,
    })),
    texts: diffRepeatTexts(snapshots),
    stopped,
    errors,
  };
  const [reportPath = ''] = await commands.__storycap_writeRepeatReport(ctx, [
    {
      name: 'report.md',
      content: renderRepeatCaptureMarkdown(result),
      encoding: 'utf8',
    },
    {
      name: 'report.json',
      content: `${JSON.stringify(result, null, 2)}\n`,
      encoding: 'utf8',
    },
  ]);
  const summary = summarizeRepeatCapture(result, reportPath);
  if (isRepeatCaptureFailure(result)) {
    throw new RepeatCaptureError(summary);
  }
  await commands.__storycap_warn(`[storycap-testrun] ${summary}`);
};
