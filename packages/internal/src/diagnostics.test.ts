import { describe, test, expect } from 'vitest';
import { parseStrictEnvironment } from './diagnostics';

describe('parseStrictEnvironment', () => {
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
    expect(parseStrictEnvironment(value)).toBe(expected);
  });
});
