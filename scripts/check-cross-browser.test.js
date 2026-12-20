import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  compareImageSizes,
  readImageSizes,
  readPngSize,
} from './check-cross-browser.js';

/** @param {{ width: number, height: number }} size */
const png = ({ width, height }) => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(ihdr.length, 0);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    length,
    Buffer.from('IHDR', 'ascii'),
    ihdr,
    Buffer.alloc(4),
  ]);
};

/** @param {Record<string, [number, number]>} entries */
const sizes = (entries) =>
  new Map(
    Object.entries(entries).map(([file, [width, height]]) => [
      file,
      { width, height },
    ]),
  );

describe('readPngSize', () => {
  test('reads the width and height from IHDR', () => {
    expect(readPngSize(png({ width: 2560, height: 2960 }))).toEqual({
      width: 2560,
      height: 2960,
    });
  });

  test('rejects a file that is not a PNG', () => {
    expect(() =>
      readPngSize(Buffer.from('GIF89a and some more bytes')),
    ).toThrow('Not a PNG file');
  });
});

describe('readImageSizes', () => {
  test('keys nested PNGs by their path relative to the directory', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cross-browser-'));
    try {
      fs.mkdirSync(path.join(dir, 'hidpi', 'Button'), { recursive: true });
      fs.writeFileSync(
        path.join(dir, 'hidpi', 'Button', 'Primary.png'),
        png({ width: 200, height: 80 }),
      );
      fs.writeFileSync(
        path.join(dir, 'Page.png'),
        png({ width: 100, height: 40 }),
      );
      fs.writeFileSync(path.join(dir, 'notes.txt'), 'ignored');

      expect(readImageSizes(dir)).toEqual(
        sizes({ 'Page.png': [100, 40], 'hidpi/Button/Primary.png': [200, 80] }),
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('compareImageSizes', () => {
  test('passes when every image matches', () => {
    const expected = sizes({ 'a.png': [10, 20], 'b.png': [30, 40] });
    expect(compareImageSizes(expected, new Map(expected))).toEqual([]);
  });

  test('reports missing, extra and resized images', () => {
    expect(
      compareImageSizes(
        sizes({ 'a.png': [10, 20], 'b.png': [30, 40], 'c.png': [1, 1] }),
        sizes({ 'a.png': [10, 20], 'b.png': [30, 41], 'd.png': [1, 1] }),
      ),
    ).toEqual([
      'size: b.png is 30x41, 30x40 in chromium',
      'missing: c.png',
      'extra: d.png',
    ]);
  });
});
