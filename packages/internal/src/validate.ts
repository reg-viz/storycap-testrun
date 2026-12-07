import type { ScreenshotContext } from './context';
import { MIN_STABLE_METRICS_RETRIES } from './wait-for-stable';

/**
 * Names a story in an error message, since the stack points into storycap.
 */
export const describeStory = (context: ScreenshotContext): string =>
  `story "${context.name}" (${context.id})`;

/**
 * Where a setting used for a story came from: the story's
 * `parameters.screenshot`, or an option passed to `screenshot()`.
 */
export type ScreenshotSettingSource = 'parameter' | 'option';

/**
 * Names a setting in an error message the way the user sets it: `delay` as
 * the `screenshot.delay` parameter, or `flakiness.retake.retries` as the
 * `flakiness.retake.retries` option.
 */
export const describeSetting = (
  name: string,
  source: ScreenshotSettingSource,
): string =>
  source === 'parameter'
    ? `\`screenshot${name === '' ? '' : `.${name}`}\` parameter`
    : `\`${name}\` option`;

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

type InvalidSetting = {
  context: ScreenshotContext;
  name: string;
  expected: string;
  value: unknown;
  hint?: string;
};

/**
 * Describes an invalid setting, naming the story and where the value is set
 */
const invalidSettingMessage = ({
  context,
  name,
  source,
  expected,
  value,
  hint = '',
}: InvalidSetting & { source: ScreenshotSettingSource }): string =>
  `Invalid ${describeSetting(name, source)} in ${describeStory(context)}: expected ${expected}, got ${describeValue(value)}.${hint}`;

/**
 * Creates the error for an invalid `parameters.screenshot` value
 */
const invalidParameter = (setting: InvalidSetting): TypeError =>
  new TypeError(invalidSettingMessage({ ...setting, source: 'parameter' }));

// A limit of 0 would fail every story before its page is checked once.
const isValidTimeLimit = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const TIME_LIMIT_EXPECTED = 'a number of milliseconds, more than 0';

// Chromium's Emulation.setDeviceMetricsOverride rejects sizes above this.
const MAX_VIEWPORT_DIMENSION = 10_000_000;

/**
 * Checks that report a capture which passed but may be wrong. Each one warns
 * and can be turned off per story with `parameters.screenshot.checks`. Those
 * in `STRICT_SCREENSHOT_CHECK_NAMES` also fail the story in strict mode.
 */
export const SCREENSHOT_CHECK_NAMES = [
  'unmatchedSelector',
  'misspelledKey',
  'emptyRender',
  'unloadedResource',
  'flakyCapture',
] as const;

/**
 * Name of a check under `parameters.screenshot.checks`
 */
export type ScreenshotCheckName = (typeof SCREENSHOT_CHECK_NAMES)[number];

/**
 * Checks of the story's configuration, which strict mode turns into failures.
 * They find the same thing on every run. The other checks report a suspicious
 * result that depends on timing or on what the story means to show, so they
 * only ever warn: failing on them would make the run itself flaky.
 */
export const STRICT_SCREENSHOT_CHECK_NAMES: readonly ScreenshotCheckName[] = [
  'unmatchedSelector',
  'misspelledKey',
];

/**
 * Keys of `parameters.screenshot` that storycap reads. A key close to one of
 * these is reported as a misspelling.
 */
export const SCREENSHOT_PARAMETER_NAMES: readonly string[] = [
  'skip',
  'delay',
  'mask',
  'remove',
  'fullPage',
  'omitBackground',
  'scale',
  'viewport',
  'flakiness',
  'checks',
];

/**
 * Optimal string alignment distance: insertions, deletions, substitutions and
 * swaps of two adjacent characters each count as one edit.
 */
const editDistance = (a: string, b: string): number => {
  const rows = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) =>
      i === 0 ? j : j === 0 ? i : 0,
    ),
  );
  const at = (i: number, j: number): number => rows[i]![j]!;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let distance = Math.min(
        at(i - 1, j) + 1,
        at(i, j - 1) + 1,
        at(i - 1, j - 1) + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        distance = Math.min(distance, at(i - 2, j - 2) + 1);
      }
      rows[i]![j] = distance;
    }
  }
  return at(a.length, b.length);
};

/**
 * Returns the parameter `key` most likely misspells, or `null` when it is a
 * parameter itself or far from every one. Other unknown keys are left alone,
 * since custom hooks may read their own keys from `parameters.screenshot`.
 * Keys under four characters are never matched, so a short custom key such as
 * `max` is not taken for `mask`.
 */
export const findMisspelledParameterName = (key: string): string | null => {
  if (SCREENSHOT_PARAMETER_NAMES.includes(key) || key.length < 4) {
    return null;
  }
  let best: { name: string; distance: number } | null = null;
  for (const name of SCREENSHOT_PARAMETER_NAMES) {
    const distance = editDistance(key.toLowerCase(), name.toLowerCase());
    const allowed = name.length >= 8 ? 2 : 1;
    if (distance <= allowed && (best == null || distance < best.distance)) {
      best = { name, distance };
    }
  }
  return best?.name ?? null;
};

/**
 * The key of a story's `parameters` that storycap reads
 */
export const SCREENSHOT_PARAMETERS_KEY = 'screenshot';

/**
 * Returns whether a key of a story's `parameters` misspells `screenshot`: it
 * differs only in case or by one character, as `screenShot` and
 * `screenshots` do. Storybook and its addons own the other keys, so nothing
 * further from `screenshot` is reported.
 */
export const isMisspelledParametersKey = (key: string): boolean =>
  key !== SCREENSHOT_PARAMETERS_KEY &&
  editDistance(key.toLowerCase(), SCREENSHOT_PARAMETERS_KEY) <= 1;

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

  const { checks } = parameters;
  if (checks != null) {
    if (!isPlainObject(checks)) {
      throw invalidParameter({
        context,
        name: 'checks',
        expected: `an object whose keys are ${SCREENSHOT_CHECK_NAMES.map((check) => `\`${check}\``).join(', ')}`,
        value: checks,
      });
    }
    for (const [check, value] of Object.entries(checks)) {
      if (!(SCREENSHOT_CHECK_NAMES as readonly string[]).includes(check)) {
        throw invalidParameter({
          context,
          name: 'checks',
          expected: `one of ${SCREENSHOT_CHECK_NAMES.map((name) => `\`${name}\``).join(', ')} as a key`,
          value: check,
        });
      }
      assertBoolean(`checks.${check}`, value);
    }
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
        expected:
          'an object with `metrics`, `network`, `retake` and/or `timeout`',
        value: flakiness,
      });
    }
    const { timeout } = flakiness;
    if (timeout != null && !isValidTimeLimit(timeout)) {
      throw invalidParameter({
        context,
        name: 'flakiness.timeout',
        expected: TIME_LIMIT_EXPECTED,
        value: timeout,
      });
    }
    const groups = {
      metrics: { booleans: ['enabled'], retries: true, durations: [] },
      network: {
        booleans: ['enabled', 'minimumWait'],
        retries: false,
        durations: ['quietPeriod', 'timeout'],
      },
      retake: { booleans: ['enabled'], retries: true, durations: ['interval'] },
    };
    for (const [group, keys] of Object.entries(groups)) {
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
      for (const key of keys.booleans) {
        assertBoolean(`${name}.${key}`, options[key]);
      }
      const { retries } = options;
      if (
        keys.retries &&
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
      for (const key of keys.durations) {
        const value = options[key];
        if (
          value != null &&
          !(typeof value === 'number' && Number.isFinite(value) && value >= 0)
        ) {
          throw invalidParameter({
            context,
            name: `${name}.${key}`,
            expected: 'a number of milliseconds, 0 or more',
            value,
          });
        }
      }
    }
  }
};

const RETRIES_RULES = {
  // Retake returns once two consecutive captures hash the same.
  retake: {
    min: 2,
    reason: 'Retake compares two consecutive captures, so it needs at least 2.',
    off: 'capture once without comparing',
  },
  metrics: {
    min: MIN_STABLE_METRICS_RETRIES,
    reason: `Metrics monitoring needs ${MIN_STABLE_METRICS_RETRIES} readings to confirm that even a static page is stable.`,
    off: 'skip metrics monitoring',
  },
} as const;

/**
 * Rejects a `flakiness.retake.retries` or `flakiness.metrics.retries` count
 * that can never confirm a stable capture, so the error names the story, where
 * the count is set, the minimum, and how to turn the step off, instead of
 * every capture failing with `RetakeExceededError` or `MetricsTimeoutError`.
 * Call it only for a step that is enabled.
 */
export const validateFlakinessRetries = ({
  group,
  retries,
  context,
  sourceOf,
}: {
  group: 'metrics' | 'retake';
  retries: number;
  context: ScreenshotContext;
  // Each key may come from the story or the option independently.
  sourceOf: (key: 'enabled' | 'retries') => ScreenshotSettingSource;
}): void => {
  const { min, reason, off } = RETRIES_RULES[group];
  // The loops run `Math.ceil(retries)` times, so 1.5 retakes still work.
  if (Math.ceil(retries) >= min) {
    return;
  }
  throw new RangeError(
    invalidSettingMessage({
      context,
      name: `flakiness.${group}.retries`,
      source: sourceOf('retries'),
      expected: `${min} or more`,
      value: retries,
      hint: ` ${reason} To ${off}, set the ${describeSetting(`flakiness.${group}.enabled`, sourceOf('enabled'))} to \`false\`.`,
    }),
  );
};

/**
 * Rejects a `flakiness.network` duration that is not a finite number of
 * milliseconds, 0 or more, naming the story and where the value is set. A
 * `NaN` timeout would never end the wait. Each key may come from the story or
 * the option independently.
 */
export const validateNetworkOptions = ({
  network,
  context,
  sourceOf,
}: {
  network: { enabled: boolean; quietPeriod: number; timeout: number };
  context: ScreenshotContext;
  sourceOf: (key: 'quietPeriod' | 'timeout') => ScreenshotSettingSource;
}): void => {
  if (!network.enabled) {
    return;
  }
  for (const key of ['quietPeriod', 'timeout'] as const) {
    const value = network[key];
    if (!(typeof value === 'number' && Number.isFinite(value) && value >= 0)) {
      throw new RangeError(
        invalidSettingMessage({
          context,
          name: `flakiness.network.${key}`,
          source: sourceOf(key),
          expected: 'a number of milliseconds, 0 or more',
          value,
        }),
      );
    }
  }
};

/**
 * Rejects a `flakiness.timeout` time limit that is not a finite number of
 * milliseconds above 0, naming the story and where the value is set. A `NaN`
 * or `Infinity` would reach `setTimeout`, which fires at once for both.
 */
export const validateStabilityTimeout = ({
  timeout,
  context,
  source,
}: {
  timeout: unknown;
  context: ScreenshotContext;
  source: ScreenshotSettingSource;
}): void => {
  if (isValidTimeLimit(timeout)) {
    return;
  }
  throw new RangeError(
    invalidSettingMessage({
      context,
      name: 'flakiness.timeout',
      source,
      expected: TIME_LIMIT_EXPECTED,
      value: timeout,
    }),
  );
};
