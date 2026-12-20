import type { BrowserScreenshotHook } from '@storycap-testrun/browser';
import { screenshot } from '@storycap-testrun/browser';
import type { TestContext } from 'vitest';
import { afterEach, beforeEach } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import type {
  CheckImageParams,
  CheckImageResult,
  HashImageParams,
  HashImageResult,
} from '../src/commands.js';
import type { RegressionExpectations } from '../src/expectations.js';
import { VIEWPORT } from '../src/expectations.js';

declare module 'vitest/browser' {
  interface BrowserCommands {
    regression_checkImage: (...params: CheckImageParams) => CheckImageResult;
    regression_hashImage: (...params: HashImageParams) => HashImageResult;
  }
}

type StoryContext = TestContext & {
  story: {
    id: string;
    parameters: { regression?: RegressionExpectations };
    run?: () => Promise<unknown>;
  };
};

beforeEach(async () => {
  await page.viewport(VIEWPORT.width, VIEWPORT.height);
});

// @storycap-testrun/browser is typed against the Vitest 5 it is developed
// with, and this project runs the Vitest 4 of the examples, whose page has
// the same shape at runtime.
const capture = (
  context: StoryContext,
  options?: Parameters<typeof screenshot>[2],
): Promise<void> =>
  screenshot(
    page as unknown as Parameters<typeof screenshot>[0],
    context as unknown as Parameters<typeof screenshot>[1],
    options,
  );

const describeError = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

/**
 * Lets the capture run until it has scrolled the page, then aborts the test's
 * signal, which is what Vitest does when the hook that calls `screenshot()`
 * times out. Returns what is wrong with the way the capture ended.
 */
const captureUntilAborted = async (
  context: StoryContext,
): Promise<string[]> => {
  const reason = new Error('the capture was aborted by the regression setup');
  const controller = new AbortController();
  // The context is a function object in Vitest, and a proxy keeps what it
  // has apart from the signal.
  const aborted = new Proxy(context, {
    get: (target, key) =>
      key === 'signal' ? controller.signal : Reflect.get(target, key),
  });
  const start = { x: window.scrollX, y: window.scrollY };
  const watch = setInterval(() => {
    if (window.scrollX !== start.x || window.scrollY !== start.y) {
      controller.abort(reason);
    }
  }, 5);
  // What a user's teardown hook finds: it runs right after the abort, and the
  // README promises the page as the story left it.
  const seen: string[] = [];
  const teardown = async (): Promise<void> => {
    if (window.scrollX !== start.x || window.scrollY !== start.y) {
      seen.push(
        `the page is scrolled to ${window.scrollX},${window.scrollY}, the story left it at ${start.x},${start.y}`,
      );
    }
    const pinned = document.querySelector<HTMLElement>('[style*="fixed"]');
    if (pinned?.getAttribute('style')?.includes('!important') === true) {
      seen.push(
        `a fixed element still has the insets of a chunk: ${pinned.getAttribute('style')}`,
      );
    }
  };
  try {
    const error = await capture(aborted, { hooks: [{ teardown }] }).then(
      () => null,
      (rejected: unknown) => rejected,
    );
    if (error == null) {
      return [
        'screenshot() resolved before the page was scrolled for the capture',
      ];
    }
    return [
      ...(error === reason
        ? []
        : [
            `screenshot() rejected with ${describeError(error)}, expected the abort`,
          ]),
      ...seen.map((what) => `at its teardown hook ${what}`),
    ];
  } finally {
    clearInterval(watch);
  }
};

/**
 * A hook that puts the real mouse over the element `expectations.hover`
 * names, as a play function's `userEvent.hover` does. It runs in `setup`,
 * after the capture has resized the viewport, so that the pointer stays where
 * the capture finds the page, and again for every capture, since the capture
 * moves the mouse off the page when it ends.
 */
const hoverHook = (
  expectations: RegressionExpectations,
): BrowserScreenshotHook[] => {
  const { hover } = expectations;
  if (hover == null) return [];
  return [
    {
      setup: async () => {
        const element = document.querySelector<HTMLElement>(hover);
        if (element == null) {
          throw new Error(`The story rendered no ${hover} to hover`);
        }
        await userEvent.hover(element);
      },
    },
  ];
};

/**
 * Captures the story and returns what its expectations found wrong. A
 * rejected capture is one of those, so that a bug that makes it throw can be
 * marked with `fails`; an error of the checks themselves is thrown.
 */
const check = async (context: StoryContext): Promise<string[]> => {
  const { story } = context;
  const expectations = story.parameters.regression ?? {};
  if (expectations.abortCapture === true) {
    return captureUntilAborted(context);
  }
  const captureError = await capture(context, {
    hooks: hoverHook(expectations),
  }).then(
    () => null,
    (error: unknown) => describeError(error),
  );

  if (expectations.captureError != null) {
    if (captureError == null) {
      return [
        `screenshot() resolved, expected it to reject with "${expectations.captureError}"`,
      ];
    }
    return captureError.includes(expectations.captureError)
      ? []
      : [
          `screenshot() rejected with "${captureError}", expected "${expectations.captureError}"`,
        ];
  }
  if (captureError != null) {
    return [`screenshot() rejected with "${captureError}"`];
  }
  const scrollFailures =
    expectations.scroll != null &&
    (window.scrollX !== expectations.scroll.x ||
      window.scrollY !== expectations.scroll.y)
      ? [
          `the window is scrolled to ${window.scrollX},${window.scrollY} after the capture, expected ${expectations.scroll.x},${expectations.scroll.y}`,
        ]
      : [];

  const { failures: imageFailures, hash } =
    await commands.regression_checkImage(
      { id: story.id },
      expectations,
      window.devicePixelRatio,
    );
  const failures = [
    ...scrollFailures,
    ...(expectations.afterCapture?.() ?? []),
    ...imageFailures,
  ];

  if (expectations.deterministic !== false) {
    if (story.run == null) {
      throw new Error(
        'The test context has no story.run() to render the story again',
      );
    }
    await story.run();
    const againError = await capture(context, {
      hooks: hoverHook(expectations),
    }).then(
      () => null,
      (error: unknown) => describeError(error),
    );
    if (againError != null) {
      failures.push(
        `screenshot() rejected after rendering the story again with "${againError}"`,
      );
      return failures;
    }
    const again = await commands.regression_hashImage({ id: story.id });
    if (again !== hash) {
      failures.push(
        `capturing the story again after rendering it again gave a different image (sha256 ${hash.slice(0, 12)}, then ${again.slice(0, 12)})`,
      );
    }
  }
  return failures;
};

afterEach(async (rawContext) => {
  const context = rawContext as StoryContext;
  const { id, parameters } = context.story;
  const fails = parameters.regression?.fails;

  const failures = await check(context);

  if (fails != null) {
    if (failures.length === 0) {
      throw new Error(
        `${id} passes now, but it is marked as expected to fail: ${fails}. Remove \`fails\` from its \`parameters.regression\`.`,
      );
    }
    return;
  }
  if (failures.length > 0) {
    throw new Error(`${id}:\n- ${failures.join('\n- ')}`);
  }
});
