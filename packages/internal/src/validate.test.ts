import { describe, test, expect, vi } from 'vitest';
import {
  validateRetakeOptions,
  validateScreenshotParameters,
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
      message: `${prefix('screenshot.flakiness')}expected an object with \`metrics\` and/or \`retake\`, got "off".`,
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
        retake: { enabled: true, interval: 0, retries: 3 },
      },
    },
    { flakiness: null },
    { flakiness: { metrics: null, retake: { retries: null, enabled: null } } },
    // The minimum counts depend on the option the value is merged with, so
    // they are checked after merging.
    { flakiness: { metrics: { retries: 3 }, retake: { retries: 0 } } },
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

describe('validateRetakeOptions', () => {
  test.each([
    { enabled: true, retries: 0 },
    { enabled: true, retries: 1 },
    { enabled: true, retries: Number.NaN },
  ])('should reject %o', (retake) => {
    expect(() => validateRetakeOptions(retake)).toThrow(RangeError);
  });

  test.each([
    { enabled: true, retries: 2 },
    { enabled: true, retries: 1.5 },
    { enabled: false, retries: 0 },
  ])('should accept %o', (retake) => {
    expect(() => validateRetakeOptions(retake)).not.toThrow();
  });
});
