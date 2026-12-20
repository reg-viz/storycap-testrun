import { PNG } from 'pngjs';
import type { Rect, SolidRegion } from './expectations.js';

export type Image = { width: number; height: number; data: Uint8Array };

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

export const decodePng = (buffer: Buffer): Image => {
  if (!buffer.subarray(0, 4).equals(PNG_SIGNATURE)) {
    throw new Error('the file is not a PNG');
  }
  const png = PNG.sync.read(buffer);
  return { width: png.width, height: png.height, data: png.data };
};

export const encodePng = (image: Image): Buffer => {
  const png = new PNG({ width: image.width, height: image.height });
  png.data = Buffer.from(image.data);
  return PNG.sync.write(png);
};

const parseColor = (color: string): [number, number, number] => {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (match == null) {
    throw new Error(`region color ${JSON.stringify(color)} is not #rrggbb`);
  }
  return [
    parseInt(match[1]!, 16),
    parseInt(match[2]!, 16),
    parseInt(match[3]!, 16),
  ];
};

const toHex = (data: Uint8Array, offset: number): string =>
  `#${[data[offset]!, data[offset + 1]!, data[offset + 2]!]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;

export const describeRect = ({ x, y, width, height }: Rect): string =>
  `x=${x} y=${y} ${width}x${height}`;

/**
 * Checks that the image is `size` CSS pixels at the device pixel ratio
 */
export const checkSize = (
  image: Image,
  size: { width: number; height: number },
  dpr: number,
): string[] => {
  const width = Math.round(size.width * dpr);
  const height = Math.round(size.height * dpr);
  if (image.width === width && image.height === height) {
    return [];
  }
  return [
    `the image is ${image.width}x${image.height} device px, expected ${width}x${height} (${size.width}x${size.height} CSS px at DPR ${dpr})`,
  ];
};

/**
 * Checks that every pixel of the region, given in CSS pixels, is its color
 */
export const checkRegion = (
  image: Image,
  region: SolidRegion,
  dpr: number,
): string[] => {
  const [r, g, b] = parseColor(region.color);
  const left = Math.round(region.x * dpr);
  const top = Math.round(region.y * dpr);
  const right = Math.round((region.x + region.width) * dpr);
  const bottom = Math.round((region.y + region.height) * dpr);
  if (right > image.width || bottom > image.height) {
    return [
      `region "${region.name}" (${describeRect(region)}) lies outside the ${image.width}x${image.height} image`,
    ];
  }
  let wrong = 0;
  let first: string | null = null;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const offset = (y * image.width + x) * 4;
      if (
        image.data[offset] !== r ||
        image.data[offset + 1] !== g ||
        image.data[offset + 2] !== b
      ) {
        wrong++;
        first ??= `${toHex(image.data, offset)} at device px (${x}, ${y})`;
      }
    }
  }
  if (wrong === 0) {
    return [];
  }
  const total = (right - left) * (bottom - top);
  return [
    `region "${region.name}" (${describeRect(region)}) is not ${region.color} in ${wrong} of ${total} pixels, first ${first}`,
  ];
};

export type Comparison = {
  /** Pixels whose RGBA differs */
  differing: number;
  /** Device-pixel bounds of the differing pixels, or `null` for none */
  bounds: Rect | null;
  /** The actual image with differing pixels painted red, or `null` */
  diff: Image | null;
};

/**
 * Compares two images of the same size pixel for pixel
 */
export const compareImages = (actual: Image, expected: Image): Comparison => {
  if (actual.width !== expected.width || actual.height !== expected.height) {
    throw new Error(
      `the image is ${actual.width}x${actual.height} device px, the native screenshot ${expected.width}x${expected.height}`,
    );
  }
  let differing = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  const diff = Uint8Array.from(actual.data);
  for (let y = 0; y < actual.height; y++) {
    for (let x = 0; x < actual.width; x++) {
      const offset = (y * actual.width + x) * 4;
      if (
        actual.data[offset] !== expected.data[offset] ||
        actual.data[offset + 1] !== expected.data[offset + 1] ||
        actual.data[offset + 2] !== expected.data[offset + 2] ||
        actual.data[offset + 3] !== expected.data[offset + 3]
      ) {
        differing++;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
        diff.set([255, 0, 0, 255], offset);
      }
    }
  }
  if (differing === 0) {
    return { differing, bounds: null, diff: null };
  }
  return {
    differing,
    bounds: {
      x: minX,
      y: minY,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
    },
    diff: { width: actual.width, height: actual.height, data: diff },
  };
};
