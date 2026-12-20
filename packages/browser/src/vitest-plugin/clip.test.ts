import { describe, expect, test } from 'vitest';
import { alignClipToDevicePixels } from './clip';

describe('alignClipToDevicePixels', () => {
  const viewport = { width: 1280, height: 720 };

  test('keeps the offset of a chunk at the top of the window', () => {
    const part = { x: 0, y: 0, ...viewport };
    expect(
      alignClipToDevicePixels({ part, visible: part, ratio: 1.5 }),
    ).toEqual(part);
  });

  test('is the part minus the window at a whole device pixel ratio', () => {
    expect(
      alignClipToDevicePixels({
        part: { x: 0, y: 1500, width: 1280, height: 480 },
        visible: { x: 0, y: 1400, ...viewport },
        ratio: 2,
      }),
    ).toEqual({ x: 0, y: 100, width: 1280, height: 480 });
  });

  test('starts the last chunk of a 1333 px page on a device pixel at ratio 1.5', () => {
    // The window ends the page at device row 2000 and starts at 920, so the
    // tile that starts at 1080 starts 160 rows into it; 107 px is 160.5.
    const clip = alignClipToDevicePixels({
      part: { x: 0, y: 720, width: 1280, height: 613 },
      visible: { x: 0, y: 613, ...viewport },
      ratio: 1.5,
    });
    expect(clip.y * 1.5).toBeCloseTo(160);
    expect((clip.y + clip.height) * 1.5).toBeCloseTo(1080);
    expect(clip.height * 1.5).toBeCloseTo(920);
  });

  test('aligns the horizontal axis the same way', () => {
    const clip = alignClipToDevicePixels({
      part: { x: 1280, y: 0, width: 721, height: 720 },
      visible: { x: 1279, y: 0, ...viewport },
      ratio: 1.5,
    });
    // 1280 px is device px 1920, the window starts at 1918.5, painted at 1919.
    expect(clip.x * 1.5).toBeCloseTo(1);
    expect((clip.x + clip.width) * 1.5).toBeCloseTo(1083);
  });
});
