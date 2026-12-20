import type { Meta } from '@storybook/html-vite';
import type { SolidRegion } from '../src/expectations.js';
import type { Fixture } from '../src/story.js';

// Stories for a device pixel ratio that is not a whole number run in the
// `dpr-1.5` project.
const meta: Meta = { title: 'DeviceScale', tags: ['dpr-1.5'] };

export default meta;

const BAR = '#a6a6b2';
const PAGE = '#eeeeff';
const GAP = 100;
const BAR_HEIGHT = 2;

// A 2 px bar every 100 px: at 1.5 each starts on a device px and is 3 rows
// tall, so a chunk placed one row off moves one of them.
const page = (height: number): string => {
  const bars = Array.from(
    { length: Math.ceil((height - BAR_HEIGHT) / GAP) },
    (_, index) =>
      `<div style="position:absolute;top:${index * GAP}px;left:0;right:0;height:${BAR_HEIGHT}px;background:${BAR}"></div>`,
  );
  return `<div style="position:relative;height:${height}px;background:${PAGE}">${bars.join('')}</div>`;
};

// The bars and the page between them, down to the last CSS px of the page,
// which is left out: Playwright's own screenshot paints the last device px
// row of a page whose height is not a whole number of device px a shade off,
// whichever way the chunks are placed.
const barRegions = (height: number): SolidRegion[] =>
  Array.from({ length: Math.ceil((height - BAR_HEIGHT) / GAP) }, (_, index) => {
    const top = index * GAP;
    const next = Math.min(top + GAP, height - 1);
    return [
      {
        name: `bar at ${top}`,
        x: 0,
        y: top,
        width: 1280,
        height: BAR_HEIGHT,
        color: BAR,
      },
      {
        name: `page below the bar at ${top}`,
        x: 0,
        y: top + BAR_HEIGHT,
        width: 1280,
        height: next - top - BAR_HEIGHT,
        color: PAGE,
      },
    ];
  }).flat();

const whole = (height: number): Fixture => ({
  render: () => page(height),
  parameters: {
    layout: 'fullscreen',
    regression: { size: { width: 1280, height }, native: true },
  },
});

const half = (height: number): Fixture => ({
  render: () => page(height),
  parameters: {
    layout: 'fullscreen',
    regression: {
      size: { width: 1280, height },
      regions: barRegions(height),
    },
  },
});

// The same bars across a page wider than the window, 720 px tall
const wide = (width: number): string => {
  const bars = Array.from(
    { length: Math.ceil((width - BAR_HEIGHT) / GAP) },
    (_, index) =>
      `<div style="position:absolute;left:${index * GAP}px;top:0;bottom:0;width:${BAR_HEIGHT}px;background:${BAR}"></div>`,
  );
  return `<div style="position:relative;width:${width}px;height:720px;background:${PAGE}">${bars.join('')}</div>`;
};

const wideRegions = (width: number): SolidRegion[] =>
  Array.from({ length: Math.ceil((width - BAR_HEIGHT) / GAP) }, (_, index) => {
    const left = index * GAP;
    const next = Math.min(left + GAP, width - 1);
    return [
      {
        name: `bar at x ${left}`,
        x: left,
        y: 0,
        width: BAR_HEIGHT,
        height: 720,
        color: BAR,
      },
      {
        name: `page right of the bar at x ${left}`,
        x: left + BAR_HEIGHT,
        y: 0,
        width: next - left - BAR_HEIGHT,
        height: 720,
        color: PAGE,
      },
    ];
  }).flat();

// #504: the last chunk sits at a clamped offset, 107 px here, which is 160.5
// device px, so the content after the last seam was a device px off
export const Odd1333: Fixture = half(1333);

// The heights whose last offset is also a half device px. Odd721 and Odd1441
// pass without the fix, since the bars fall clear of the shifted rows; Odd1081
// does not, and matches the native image throughout.
export const Odd721: Fixture = half(721);
export const Odd1081: Fixture = whole(1081);
export const Odd1441: Fixture = half(1441);

// #504: odd widths shift the last column of chunks the same way. The last
// device px column of a page 1333 px wide is not compared, as above; one 2561
// px wide matches the native image throughout.
export const OddWidth1333: Fixture = {
  render: () => wide(1333),
  parameters: {
    layout: 'fullscreen',
    regression: {
      size: { width: 1333, height: 720 },
      regions: wideRegions(1333),
    },
  },
};
export const OddWidth2561: Fixture = {
  render: () => wide(2561),
  parameters: {
    layout: 'fullscreen',
    regression: { size: { width: 2561, height: 720 }, native: true },
  },
};

// A whole number of device px at the last seam
export const Even1800: Fixture = whole(1800);
export const Even1442: Fixture = whole(1442);
