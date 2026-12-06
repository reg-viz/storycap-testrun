import type { ScreenshotContext } from './context';

/**
 * Formats a value read from a story file for an error message. Story files
 * are often plain JS, so the value can be of any type.
 */
const describeValue = (value: unknown): string => {
  switch (typeof value) {
    case 'number':
      return String(value);
    case 'undefined':
      return 'undefined';
    case 'function':
      return 'a function';
    case 'bigint':
      return `${value}n`;
    case 'symbol':
      return value.toString();
    default:
      try {
        return JSON.stringify(value);
      } catch {
        return String(value);
      }
  }
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';

/**
 * Creates the error for an invalid `parameters.screenshot` value. The message
 * names the story and the parameter, since the stack points into storycap.
 */
const invalidParameter = ({
  context,
  name,
  expected,
  value,
  hint = '',
}: {
  context: ScreenshotContext;
  name: string;
  expected: string;
  value: unknown;
  hint?: string;
}): TypeError =>
  new TypeError(
    `Invalid \`screenshot${name === '' ? '' : `.${name}`}\` parameter in story "${context.name}" (${context.id}): expected ${expected}, got ${describeValue(value)}.${hint}`,
  );

// Chromium's Emulation.setDeviceMetricsOverride rejects sizes above this.
const MAX_VIEWPORT_DIMENSION = 10_000_000;

/**
 * Checks of values that only the page can parse. A check that is not given
 * leaves the value checked only for its type.
 */
export type ScreenshotParameterChecks = {
  isValidMaskColor?:
    | ((color: string) => Promise<boolean> | boolean)
    | undefined;
  isValidSelector?:
    | ((selector: string) => Promise<boolean> | boolean)
    | undefined;
};

/**
 * Rejects `parameters.screenshot` values of the wrong type or an invalid
 * value, which would otherwise produce a wrong image while the test passes
 * (`skip: 'false'` skips the story). Keys it does not know are not checked,
 * since custom hooks may read their own keys from `parameters.screenshot`.
 * A skipped story is checked only for `skip`, so a story can be skipped
 * while another parameter is broken.
 */
export const validateScreenshotParameters = async ({
  parameters,
  context,
  isValidMaskColor,
  isValidSelector,
}: ScreenshotParameterChecks & {
  parameters: unknown;
  context: ScreenshotContext;
}): Promise<void> => {
  if (parameters == null) {
    return;
  }
  if (!isPlainObject(parameters)) {
    throw invalidParameter({
      context,
      name: '',
      expected: 'an object',
      value: parameters,
    });
  }

  const { skip, delay, mask, remove, fullPage, omitBackground, scale } =
    parameters;

  const assertBoolean = (name: string, value: unknown): void => {
    if (value != null && typeof value !== 'boolean') {
      throw invalidParameter({
        context,
        name,
        expected: '`true` or `false`',
        value,
      });
    }
  };

  assertBoolean('skip', skip);
  if (skip === true) {
    return;
  }
  assertBoolean('fullPage', fullPage);
  assertBoolean('omitBackground', omitBackground);

  if (
    delay != null &&
    !(typeof delay === 'number' && Number.isFinite(delay) && delay >= 0)
  ) {
    throw invalidParameter({
      context,
      name: 'delay',
      expected: 'a number of milliseconds, 0 or more',
      value: delay,
    });
  }

  if (scale != null && scale !== 'css' && scale !== 'device') {
    throw invalidParameter({
      context,
      name: 'scale',
      expected: "`'css'` or `'device'`",
      value: scale,
    });
  }

  const assertValidSelector = async (
    name: string,
    selector: string,
  ): Promise<void> => {
    if (isValidSelector != null && !(await isValidSelector(selector))) {
      throw invalidParameter({
        context,
        name,
        expected: 'a valid CSS selector',
        value: selector,
      });
    }
  };

  if (mask != null) {
    const selector: unknown = isPlainObject(mask) ? mask['selector'] : mask;
    if (!isNonEmptyString(selector)) {
      const hint = isPlainObject(mask)
        ? " Storybook merges a story's `mask` object with an object `mask` from the meta, but replaces a string one, so give the object its own `selector`."
        : '';
      throw invalidParameter({
        context,
        name: 'mask',
        expected: 'a non-empty selector',
        value: mask,
        hint: `${hint} To turn off an inherited mask, set \`mask: null\`.`,
      });
    }
    await assertValidSelector('mask', selector);

    const color: unknown = isPlainObject(mask) ? mask['color'] : null;
    if (
      color != null &&
      !(
        isNonEmptyString(color) &&
        (isValidMaskColor == null || (await isValidMaskColor(color)))
      )
    ) {
      throw invalidParameter({
        context,
        name: 'mask.color',
        expected: 'a CSS color',
        value: color,
      });
    }
  }

  if (remove != null) {
    if (!isNonEmptyString(remove)) {
      throw invalidParameter({
        context,
        name: 'remove',
        expected: 'a non-empty selector',
        value: remove,
        hint: ' To turn off an inherited `remove`, set `remove: null`.',
      });
    }
    await assertValidSelector('remove', remove);
  }

  const { viewport } = parameters;
  if (viewport != null) {
    if (!isPlainObject(viewport)) {
      throw invalidParameter({
        context,
        name: 'viewport',
        expected: 'an object with `width` and/or `height`',
        value: viewport,
      });
    }
    for (const key of ['width', 'height'] as const) {
      const value = viewport[key];
      if (
        value != null &&
        !(
          typeof value === 'number' &&
          Number.isInteger(value) &&
          value >= 1 &&
          value <= MAX_VIEWPORT_DIMENSION
        )
      ) {
        throw invalidParameter({
          context,
          name: `viewport.${key}`,
          expected: `an integer from 1 to ${MAX_VIEWPORT_DIMENSION}`,
          value,
        });
      }
    }
  }

  // Only the types are checked here: the minimum retry counts depend on the
  // option the story's value is merged with, so they are checked on the
  // merged value.
  const { flakiness } = parameters;
  if (flakiness != null) {
    if (!isPlainObject(flakiness)) {
      throw invalidParameter({
        context,
        name: 'flakiness',
        expected: 'an object with `metrics` and/or `retake`',
        value: flakiness,
      });
    }
    for (const group of ['metrics', 'retake'] as const) {
      const options = flakiness[group];
      if (options == null) {
        continue;
      }
      const name = `flakiness.${group}`;
      if (!isPlainObject(options)) {
        throw invalidParameter({
          context,
          name,
          expected: 'an object',
          value: options,
        });
      }
      const { enabled, retries, interval } = options;
      assertBoolean(`${name}.enabled`, enabled);
      if (
        retries != null &&
        !(typeof retries === 'number' && !Number.isNaN(retries))
      ) {
        throw invalidParameter({
          context,
          name: `${name}.retries`,
          expected: 'a number',
          value: retries,
        });
      }
      if (
        group === 'retake' &&
        interval != null &&
        !(
          typeof interval === 'number' &&
          Number.isFinite(interval) &&
          interval >= 0
        )
      ) {
        throw invalidParameter({
          context,
          name: `${name}.interval`,
          expected: 'a number of milliseconds, 0 or more',
          value: interval,
        });
      }
    }
  }
};

// Retake returns once two consecutive captures hash the same.
const MIN_RETAKE_RETRIES = 2;

/**
 * Rejects a retake count that can never get two equal captures, so the error
 * names the minimum and how to turn retake off instead of every capture failing
 * with `RetakeExceededError`.
 */
export const validateRetakeOptions = (retake: {
  enabled: boolean;
  retries: number;
}): void => {
  // The retake loop runs `Math.ceil(retries)` times, so 1.5 still works.
  if (retake.enabled && !(Math.ceil(retake.retries) >= MIN_RETAKE_RETRIES)) {
    throw new RangeError(
      `\`flakiness.retake.retries\` must be ${MIN_RETAKE_RETRIES} or more, got ${retake.retries}. Retake compares two consecutive captures, so it needs at least ${MIN_RETAKE_RETRIES}. To capture once without comparing, set \`flakiness.retake.enabled\` to \`false\`.`,
    );
  }
};
