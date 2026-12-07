import { describe, test, expect, vi } from 'vitest';
import {
  findMisspelledParameterName,
  validateFlakinessRetries,
  validateNetworkOptions,
  validateScreenshotParameters,
  validateStabilityTimeout,
} from './validate';

const context = { id: 'c2--repro', name: 'Repro' };
const prefix = (name: string) =>
  `Invalid \`${name}\` parameter in story "Repro" (c2--repro): `;

describe('validateScreenshotParameters', () => {
  // Story files are often plain JS, so these are values the type rejects.
  test.each([
    {
      parameters: false,
      message: `${prefix('screenshot')}expected an object, got false.`,
    },
    {
      parameters: ['.a'],
      message: `${prefix('screenshot')}expected an object, got [".a"].`,
    },
    {
      parameters: { skip: 'false' },
      message: `${prefix('screenshot.skip')}expected \`true\` or \`false\`, got "false".`,
    },
    {
      parameters: { fullPage: 'false' },
      message: `${prefix('screenshot.fullPage')}expected \`true\` or \`false\`, got "false".`,
    },
    {
      parameters: { omitBackground: 'yes' },
      message: `${prefix('screenshot.omitBackground')}expected \`true\` or \`false\`, got "yes".`,
    },
    {
      parameters: { scale: 'retina' },
      message: `${prefix('screenshot.scale')}expected \`'css'\` or \`'device'\`, got "retina".`,
    },
    {
      parameters: { delay: '100' },
      message: `${prefix('screenshot.delay')}expected a number of milliseconds, 0 or more, got "100".`,
    },
    {
      parameters: { delay: -1 },
      message: `${prefix('screenshot.delay')}expected a number of milliseconds, 0 or more, got -1.`,
    },
    {
      parameters: { delay: Number.POSITIVE_INFINITY },
      message: `${prefix('screenshot.delay')}expected a number of milliseconds, 0 or more, got Infinity.`,
    },
    {
      parameters: { mask: true },
      message: `${prefix('screenshot.mask')}expected a non-empty selector, got true. To turn off an inherited mask, set \`mask: null\`.`,
    },
    {
      parameters: { mask: { selector: '.a', color: 42 } },
      message: `${prefix('screenshot.mask.color')}expected a CSS color, got 42.`,
    },
    {
      parameters: { mask: { selector: '.a', color: '' } },
      message: `${prefix('screenshot.mask.color')}expected a CSS color, got "".`,
    },
    {
      parameters: { remove: '' },
      message: `${prefix('screenshot.remove')}expected a non-empty selector, got "". To turn off an inherited \`remove\`, set \`remove: null\`.`,
    },
    {
      parameters: { remove: ['.a'] },
      message: `${prefix('screenshot.remove')}expected a non-empty selector, got [".a"].`,
    },
    {
      parameters: { viewport: '400x300' },
      message: `${prefix('screenshot.viewport')}expected an object with \`width\` and/or \`height\`, got "400x300".`,
    },
    ...[
      { viewport: { width: -100, height: -50 }, key: 'width', got: '-100' },
      { viewport: { width: 400.5 }, key: 'width', got: '400.5' },
      { viewport: { height: 0 }, key: 'height', got: '0' },
      { viewport: { height: 10_000_001 }, key: 'height', got: '10000001' },
      { viewport: { width: Number.NaN }, key: 'width', got: 'NaN' },
      { viewport: { width: '400' }, key: 'width', got: '"400"' },
    ].map(({ viewport, key, got }) => ({
      parameters: { viewport },
      message: `${prefix(`screenshot.viewport.${key}`)}expected an integer from 1 to 10000000, got ${got}.`,
    })),
    {
      parameters: { flakiness: 'off' },
      message: `${prefix('screenshot.flakiness')}expected an object with \`metrics\`, \`network\`, \`retake\` and/or \`timeout\`, got "off".`,
    },
    {
      parameters: { flakiness: { metrics: false } },
      message: `${prefix('screenshot.flakiness.metrics')}expected an object, got false.`,
    },
    {
      parameters: { flakiness: { retake: [] } },
      message: `${prefix('screenshot.flakiness.retake')}expected an object, got [].`,
    },
    {
      parameters: { flakiness: { metrics: { enabled: 'false' } } },
      message: `${prefix('screenshot.flakiness.metrics.enabled')}expected \`true\` or \`false\`, got "false".`,
    },
    {
      parameters: { flakiness: { retake: { enabled: 0 } } },
      message: `${prefix('screenshot.flakiness.retake.enabled')}expected \`true\` or \`false\`, got 0.`,
    },
    {
      parameters: { flakiness: { metrics: { retries: '50' } } },
      message: `${prefix('screenshot.flakiness.metrics.retries')}expected a number, got "50".`,
    },
    {
      parameters: { flakiness: { retake: { retries: Number.NaN } } },
      message: `${prefix('screenshot.flakiness.retake.retries')}expected a number, got NaN.`,
    },
    {
      parameters: { flakiness: { retake: { interval: '100' } } },
      message: `${prefix('screenshot.flakiness.retake.interval')}expected a number of milliseconds, 0 or more, got "100".`,
    },
    {
      parameters: { flakiness: { retake: { interval: -1 } } },
      message: `${prefix('screenshot.flakiness.retake.interval')}expected a number of milliseconds, 0 or more, got -1.`,
    },
    {
      parameters: { flakiness: { network: true } },
      message: `${prefix('screenshot.flakiness.network')}expected an object, got true.`,
    },
    {
      parameters: { flakiness: { network: { minimumWait: 'no' } } },
      message: `${prefix('screenshot.flakiness.network.minimumWait')}expected \`true\` or \`false\`, got "no".`,
    },
    {
      parameters: { flakiness: { network: { timeout: '5000' } } },
      message: `${prefix('screenshot.flakiness.network.timeout')}expected a number of milliseconds, 0 or more, got "5000".`,
    },
    {
      parameters: { flakiness: { network: { quietPeriod: -1 } } },
      message: `${prefix('screenshot.flakiness.network.quietPeriod')}expected a number of milliseconds, 0 or more, got -1.`,
    },
    ...[0, -1, Number.POSITIVE_INFINITY, '5000'].map((timeout) => ({
      parameters: { flakiness: { timeout } },
      message: `${prefix('screenshot.flakiness.timeout')}expected a number of milliseconds, more than 0, got ${typeof timeout === 'string' ? `"${timeout}"` : timeout}.`,
    })),
    {
      parameters: { checks: false },
      message: `${prefix('screenshot.checks')}expected an object whose keys are \`unmatchedSelector\`, \`misspelledKey\`, \`emptyRender\`, \`unloadedResource\`, \`flakyCapture\`, got false.`,
    },
    {
      parameters: { checks: { emptyPage: false } },
      message: `${prefix('screenshot.checks')}expected one of \`unmatchedSelector\`, \`misspelledKey\`, \`emptyRender\`, \`unloadedResource\`, \`flakyCapture\` as a key, got "emptyPage".`,
    },
    {
      parameters: { checks: { misspelledKey: 'false' } },
      message: `${prefix('screenshot.checks.misspelledKey')}expected \`true\` or \`false\`, got "false".`,
    },
  ])('should reject $parameters', async ({ parameters, message }) => {
    const result = validateScreenshotParameters({ parameters, context });

    await expect(result).rejects.toThrow(TypeError);
    await expect(result).rejects.toThrow(message);
  });

  test.each([
    null,
    undefined,
    {},
    {
      skip: false,
      delay: 0,
      mask: { selector: '.a', color: '#00ff00' },
      remove: '.b',
      fullPage: false,
      omitBackground: true,
      scale: 'css',
      viewport: { width: 1, height: 10_000_000 },
    },
    { mask: '.a' },
    { mask: { selector: '.a', color: null } },
    {
      skip: null,
      delay: null,
      mask: null,
      remove: null,
      fullPage: null,
      omitBackground: null,
      scale: null,
      viewport: null,
    },
    { viewport: { height: 800 } },
    {
      flakiness: {
        metrics: { enabled: false, retries: 50 },
        network: {
          enabled: true,
          quietPeriod: 0,
          timeout: 2000,
          minimumWait: false,
        },
        retake: { enabled: true, interval: 0, retries: 3 },
      },
    },
    { flakiness: { network: { enabled: null, timeout: null } } },
    { flakiness: { timeout: 3000 } },
    { flakiness: { timeout: 0.5 } },
    { flakiness: { timeout: null } },
    { flakiness: null },
    { flakiness: { metrics: null, retake: { retries: null, enabled: null } } },
    // The minimum counts depend on the option the value is merged with, so
    // they are checked after merging.
    { flakiness: { metrics: { retries: 3 }, retake: { retries: 0 } } },
    { checks: { unmatchedSelector: false, misspelledKey: true } },
    { checks: { unmatchedSelector: null } },
    { checks: null },
    // Custom hooks may read their own keys, so unknown keys are left alone.
    { skipp: true, fullpage: false, myHook: { anything: 1 } },
    // A skipped story is checked only for `skip`.
    {
      skip: true,
      mask: '',
      delay: 'soon',
      viewport: '400x300',
      fullPage: 'false',
      omitBackground: 'yes',
      flakiness: 'off',
    },
  ])('should accept %o', async (parameters) => {
    await expect(
      validateScreenshotParameters({ parameters, context }),
    ).resolves.toBeUndefined();
  });

  test('should reject a mask color that the page does not accept', async () => {
    const isValidMaskColor = vi.fn<(color: string) => boolean>(
      (color) => color !== 'not-a-color',
    );

    await expect(
      validateScreenshotParameters({
        parameters: { mask: { selector: '.a', color: 'not-a-color' } },
        context,
        isValidMaskColor,
      }),
    ).rejects.toThrow(
      `${prefix('screenshot.mask.color')}expected a CSS color, got "not-a-color".`,
    );
    expect(isValidMaskColor).toHaveBeenCalledWith('not-a-color');
  });

  test('should not check the default mask color with the page', async () => {
    const isValidMaskColor = vi.fn<(color: string) => boolean>(() => false);

    await validateScreenshotParameters({
      parameters: { mask: '.a' },
      context,
      isValidMaskColor,
    });

    expect(isValidMaskColor).not.toHaveBeenCalled();
  });

  test.each([
    { parameters: { mask: '[[' }, name: 'mask' },
    { parameters: { mask: { selector: '[[' } }, name: 'mask' },
    { parameters: { remove: '[[' }, name: 'remove' },
  ])(
    'should reject $parameters when the page cannot parse the selector',
    async ({ parameters, name }) => {
      const isValidSelector = vi.fn<(selector: string) => Promise<boolean>>(
        async (selector) => selector !== '[[',
      );

      await expect(
        validateScreenshotParameters({ parameters, context, isValidSelector }),
      ).rejects.toThrow(
        `${prefix(`screenshot.${name}`)}expected a valid CSS selector, got "[[".`,
      );
    },
  );
});

describe('validateFlakinessRetries', () => {
  test.each([
    {
      group: 'retake' as const,
      retries: 1,
      source: 'option' as const,
      message:
        'Invalid `flakiness.retake.retries` option in story "Repro" (c2--repro): expected 2 or more, got 1. Retake compares two consecutive captures, so it needs at least 2. To capture once without comparing, set the `flakiness.retake.enabled` option to `false`.',
    },
    {
      group: 'retake' as const,
      retries: Number.NaN,
      source: 'parameter' as const,
      message:
        'Invalid `screenshot.flakiness.retake.retries` parameter in story "Repro" (c2--repro): expected 2 or more, got NaN. Retake compares two consecutive captures, so it needs at least 2. To capture once without comparing, set the `screenshot.flakiness.retake.enabled` parameter to `false`.',
    },
    {
      group: 'metrics' as const,
      retries: 9,
      source: 'parameter' as const,
      message:
        'Invalid `screenshot.flakiness.metrics.retries` parameter in story "Repro" (c2--repro): expected 10 or more, got 9. Metrics monitoring needs 10 readings to confirm that even a static page is stable. To skip metrics monitoring, set the `screenshot.flakiness.metrics.enabled` parameter to `false`.',
    },
    {
      group: 'metrics' as const,
      retries: 0,
      source: 'option' as const,
      message:
        'Invalid `flakiness.metrics.retries` option in story "Repro" (c2--repro): expected 10 or more, got 0. Metrics monitoring needs 10 readings to confirm that even a static page is stable. To skip metrics monitoring, set the `flakiness.metrics.enabled` option to `false`.',
    },
    // A story that turns the step on overrides the option's `enabled`, so it
    // has to be turned off in the story too.
    {
      group: 'metrics' as const,
      retries: 5,
      source: 'option' as const,
      enabledSource: 'parameter' as const,
      message:
        'Invalid `flakiness.metrics.retries` option in story "Repro" (c2--repro): expected 10 or more, got 5. Metrics monitoring needs 10 readings to confirm that even a static page is stable. To skip metrics monitoring, set the `screenshot.flakiness.metrics.enabled` parameter to `false`.',
    },
  ])(
    'should reject $group retries $retries from the $source',
    ({ group, retries, source, message, ...rest }) => {
      const enabledSource =
        'enabledSource' in rest ? rest.enabledSource : source;
      const run = () =>
        validateFlakinessRetries({
          group,
          retries,
          context,
          sourceOf: (key) => (key === 'enabled' ? enabledSource : source),
        });
      expect(run).toThrow(RangeError);
      expect(run).toThrow(message);
    },
  );

  test.each([
    { group: 'retake' as const, retries: 2 },
    { group: 'retake' as const, retries: 1.5 },
    { group: 'metrics' as const, retries: 10 },
    { group: 'metrics' as const, retries: 9.5 },
  ])('should accept $group retries $retries', ({ group, retries }) => {
    expect(() =>
      validateFlakinessRetries({
        group,
        retries,
        context,
        sourceOf: () => 'option',
      }),
    ).not.toThrow();
  });
});

describe('validateNetworkOptions', () => {
  test.each([
    {
      key: 'quietPeriod',
      value: -1,
      source: 'option' as const,
      message:
        'Invalid `flakiness.network.quietPeriod` option in story "Repro" (c2--repro): expected a number of milliseconds, 0 or more, got -1.',
    },
    {
      key: 'quietPeriod',
      value: Number.NaN,
      source: 'parameter' as const,
      message:
        'Invalid `screenshot.flakiness.network.quietPeriod` parameter in story "Repro" (c2--repro): expected a number of milliseconds, 0 or more, got NaN.',
    },
    {
      key: 'timeout',
      value: Number.POSITIVE_INFINITY,
      source: 'option' as const,
      message:
        'Invalid `flakiness.network.timeout` option in story "Repro" (c2--repro): expected a number of milliseconds, 0 or more, got Infinity.',
    },
    {
      key: 'timeout',
      value: '1000',
      source: 'option' as const,
      message:
        'Invalid `flakiness.network.timeout` option in story "Repro" (c2--repro): expected a number of milliseconds, 0 or more, got "1000".',
    },
  ])(
    'should reject $key $value from the $source',
    ({ key, value, source, message }) => {
      const network = { enabled: true, quietPeriod: 500, timeout: 10_000 };
      const run = () =>
        validateNetworkOptions({
          network: { ...network, [key]: value },
          context,
          sourceOf: () => source,
        });

      expect(run).toThrow(RangeError);
      expect(run).toThrow(message);
    },
  );

  test.each([
    { enabled: true, quietPeriod: 0, timeout: 0 },
    { enabled: true, quietPeriod: 500, timeout: 10_000 },
    { enabled: false, quietPeriod: Number.NaN, timeout: -1 },
  ])('should accept %o', (network) => {
    expect(() =>
      validateNetworkOptions({ network, context, sourceOf: () => 'option' }),
    ).not.toThrow();
  });
});

describe('validateStabilityTimeout', () => {
  test.each([
    {
      timeout: 0,
      source: 'option' as const,
      message:
        'Invalid `flakiness.timeout` option in story "Repro" (c2--repro): expected a number of milliseconds, more than 0, got 0.',
    },
    {
      timeout: Number.NaN,
      source: 'option' as const,
      message:
        'Invalid `flakiness.timeout` option in story "Repro" (c2--repro): expected a number of milliseconds, more than 0, got NaN.',
    },
    {
      timeout: Number.POSITIVE_INFINITY,
      source: 'parameter' as const,
      message:
        'Invalid `screenshot.flakiness.timeout` parameter in story "Repro" (c2--repro): expected a number of milliseconds, more than 0, got Infinity.',
    },
    {
      timeout: '1000',
      source: 'option' as const,
      message:
        'Invalid `flakiness.timeout` option in story "Repro" (c2--repro): expected a number of milliseconds, more than 0, got "1000".',
    },
  ])(
    'should reject $timeout from the $source',
    ({ timeout, source, message }) => {
      const run = () => validateStabilityTimeout({ timeout, context, source });

      expect(run).toThrow(RangeError);
      expect(run).toThrow(message);
    },
  );

  test.each([1, 0.5, 12_000])('should accept %o', (timeout) => {
    expect(() =>
      validateStabilityTimeout({ timeout, context, source: 'option' }),
    ).not.toThrow();
  });
});

describe('findMisspelledParameterName', () => {
  test.each([
    ['skipp', 'skip'],
    ['Skip', 'skip'],
    ['fullpage', 'fullPage'],
    ['fulPage', 'fullPage'],
    ['fullPgae', 'fullPage'],
    ['omitBackgroud', 'omitBackground'],
    ['dealy', 'delay'],
    ['masks', 'mask'],
    ['remvoe', 'remove'],
    ['viewPort', 'viewport'],
    ['scal', 'scale'],
    ['check', 'checks'],
    ['flakyness', 'flakiness'],
    ['SKIPP', 'skip'],
    ['FULLPAGE', 'fullPage'],
    // Two edits are allowed only for names of eight characters or more.
    ['fulPge', 'fullPage'],
    ['omitBackgrnd', 'omitBackground'],
  ])('should take %s for %s', (key, name) => {
    expect(findMisspelledParameterName(key)).toBe(name);
  });

  test.each([
    'skip',
    'fullPage',
    'checks',
    // Custom hooks may read their own keys.
    'myHookOption',
    'theme',
    'max',
    'id',
    // One edit from `skip` and `mask`, but under four characters.
    'ski',
    'mas',
    // Two edits from `skip`, `delay` and `checks`, which allow one.
    'skiper',
    'delya2',
    'chek',
    'background',
  ])('should leave %s alone', (key) => {
    expect(findMisspelledParameterName(key)).toBeNull();
  });
});
