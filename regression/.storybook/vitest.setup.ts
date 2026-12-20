import { screenshot } from '@storycap-testrun/browser';
import type { TestContext } from 'vitest';
import { afterEach, beforeEach } from 'vitest';
import { commands, page } from 'vitest/browser';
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
const capture = (context: StoryContext): Promise<void> =>
  screenshot(
    page as unknown as Parameters<typeof screenshot>[0],
    context as unknown as Parameters<typeof screenshot>[1],
  );

const describeError = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

/**
 * Captures the story and returns what its expectations found wrong. A
 * rejected capture is one of those, so that a bug that makes it throw can be
 * marked with `fails`; an error of the checks themselves is thrown.
 */
const check = async (context: StoryContext): Promise<string[]> => {
  const { story } = context;
  const expectations = story.parameters.regression ?? {};
  const captureError = await capture(context).then(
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

  const { failures, hash } = await commands.regression_checkImage(
    { id: story.id },
    expectations,
    window.devicePixelRatio,
  );

  if (expectations.deterministic !== false) {
    if (story.run == null) {
      throw new Error(
        'The test context has no story.run() to render the story again',
      );
    }
    await story.run();
    const againError = await capture(context).then(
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
