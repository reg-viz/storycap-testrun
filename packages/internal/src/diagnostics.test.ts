import { describe, test, expect } from 'vitest';
import { parseEnvironmentFlag } from './diagnostics';

describe('parseEnvironmentFlag', () => {
  test.each([
    [undefined, undefined],
    ['', false],
    ['0', false],
    ['false', false],
    [' FALSE ', false],
    ['1', true],
    ['true', true],
    ['yes', true],
  ])('should read %o as %o', (value, expected) => {
    expect(parseEnvironmentFlag(value)).toBe(expected);
  });
});
