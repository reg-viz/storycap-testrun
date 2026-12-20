import { describe, expect, test } from 'vitest';
import { pointerInChunk } from './pointer';

describe('pointerInChunk', () => {
  const viewport = { width: 1280, height: 720 };
  const pointer = { x: 600, y: 420 };
  const origin = { x: 0, y: 0 };

  test('keeps the pointer where it is in the chunk the story left', () => {
    expect(
      pointerInChunk({ pointer, start: origin, reached: origin, viewport }),
    ).toEqual({ x: 600, y: 420 });
  });

  test('moves the pointer by what the chunk scrolled from the story', () => {
    expect(
      pointerInChunk({
        pointer,
        start: { x: 0, y: 1000 },
        reached: { x: 0, y: 900 },
        viewport,
      }),
    ).toEqual({ x: 600, y: 520 });
  });

  test('follows the scroll on both axes', () => {
    expect(
      pointerInChunk({
        pointer,
        start: { x: 400, y: 300 },
        reached: { x: 800, y: 300 },
        viewport,
      }),
    ).toEqual({ x: 200, y: 420 });
  });

  test.each([
    ['a chunk below it', origin, { x: 0, y: 720 }],
    ['a chunk to the right of it', origin, { x: 1280, y: 0 }],
    ['a chunk above it', { x: 0, y: 301 }, origin],
    ['a chunk to the left of it', { x: 680, y: 0 }, origin],
  ])('is null for %s', (_name, start, reached) => {
    expect(pointerInChunk({ pointer, start, reached, viewport })).toBeNull();
  });
});
