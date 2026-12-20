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

// The bars and the page between them, down to the last px of the page. The
// last device px row of a page whose height is not a whole number of device
// px is not compared with Playwright's own screenshot: it paints that row a
// shade off whichever way the chunks are placed.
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

// #504: the last chunk sits at a clamped offset, 107 px here, which is 160.5
// device px, so the content after the last seam was a device px off
export const Odd1333: Fixture = half(1333);

// The heights whose last offset is also a half device px. Odd721 and Odd1441
// pass without the fix, since the bars fall clear of the shifted rows; Odd1081
// does not.
export const Odd721: Fixture = half(721);
export const Odd1081: Fixture = half(1081);
export const Odd1441: Fixture = half(1441);

// A whole number of device px at the last seam
export const Even1800: Fixture = whole(1800);
export const Even1442: Fixture = whole(1442);
