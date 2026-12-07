import { describe, test, expect } from 'vitest';
import { resolveScreenshotParameters } from './parameters';
import type { ScreenshotParameters } from './parameters';
import { SCREENSHOT_PARAMETER_NAMES } from './validate';

describe('resolveScreenshotParameters', () => {
  test('should return default parameters when no input provided', () => {
    const result = resolveScreenshotParameters();

    expect(result).toEqual({
      skip: false,
      delay: null,
      mask: null,
      remove: null,
      fullPage: null,
      omitBackground: null,
      scale: null,
      viewport: null,
      flakiness: null,
      checks: null,
    });
  });

  test('should override defaults with provided parameters', () => {
    const result = resolveScreenshotParameters({
      skip: true,
      delay: 1000,
      remove: '.selector',
    });

    expect(result).toEqual({
      skip: true,
      delay: 1000,
      mask: null,
      remove: '.selector',
      fullPage: null,
      omitBackground: null,
      scale: null,
      viewport: null,
      flakiness: null,
      checks: null,
    });
  });

  test('should convert string mask to mask config', () => {
    const result = resolveScreenshotParameters({
      mask: '.mask-selector',
    });

    expect(result.mask).toEqual({
      selector: '.mask-selector',
      color: '#ff00ff',
    });
  });

  test('should merge partial mask config with defaults', () => {
    const result = resolveScreenshotParameters({
      mask: {
        selector: '.custom-selector',
      },
    });

    expect(result.mask).toEqual({
      selector: '.custom-selector',
      color: '#ff00ff',
    });
  });

  test.each([null, undefined])(
    'should use the default color for a mask color of %s',
    (color) => {
      const result = resolveScreenshotParameters({
        mask: {
          selector: '.custom-selector',
          color: color as unknown as string,
        },
      });

      expect(result.mask).toEqual({
        selector: '.custom-selector',
        color: '#ff00ff',
      });
    },
  );

  test('should require selector in a mask object', () => {
    const colorOnly: ScreenshotParameters = {
      // @ts-expect-error -- a mask object without selector fails at capture
      mask: { color: '#00ff00' },
    };
    const selectorOnly: ScreenshotParameters = {
      mask: { selector: '.custom-selector' },
    };

    expect(colorOnly.mask).toEqual({ color: '#00ff00' });
    expect(selectorOnly.mask).toEqual({ selector: '.custom-selector' });
  });

  test('should override fullPage with false', () => {
    const result = resolveScreenshotParameters({
      fullPage: false,
    });

    expect(result).toEqual({
      skip: false,
      delay: null,
      mask: null,
      remove: null,
      fullPage: false,
      omitBackground: null,
      scale: null,
      viewport: null,
      flakiness: null,
      checks: null,
    });
  });

  test('should override scale with css', () => {
    const result = resolveScreenshotParameters({
      scale: 'css',
    });

    expect(result).toEqual({
      skip: false,
      delay: null,
      mask: null,
      remove: null,
      fullPage: null,
      omitBackground: null,
      scale: 'css',
      viewport: null,
      flakiness: null,
      checks: null,
    });
  });

  test('should pass through partial viewport override', () => {
    const result = resolveScreenshotParameters({
      viewport: { height: 800 },
    });

    expect(result.viewport).toEqual({ height: 800 });
  });

  test('should default viewport to null', () => {
    const result = resolveScreenshotParameters({});

    expect(result.viewport).toBeNull();
  });

  test('should allow custom mask color', () => {
    const result = resolveScreenshotParameters({
      mask: {
        selector: '.custom-selector',
        color: '#00ff00',
      },
    });

    expect(result.mask).toEqual({
      selector: '.custom-selector',
      color: '#00ff00',
    });
  });
});

describe('SCREENSHOT_PARAMETER_NAMES', () => {
  // A parameter missing from the list would be reported as a misspelling of
  // another name, and fail in strict mode.
  test('lists every parameter that has a default', () => {
    expect([...SCREENSHOT_PARAMETER_NAMES].sort()).toEqual(
      Object.keys(resolveScreenshotParameters()).sort(),
    );
  });
});
