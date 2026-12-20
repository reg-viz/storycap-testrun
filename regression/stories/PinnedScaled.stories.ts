import type { Meta } from '@storybook/html-vite';
import type { Fixture } from '../src/story.js';

// A sticky element under `zoom` or `transform: scale()` is drawn where the
// first screen shows it, as in Playwright's full-page screenshot.
const meta: Meta = { title: 'PinnedScaled' };

export default meta;

const tall = (height: number): string =>
  `<div style="height:${height}px;background:repeating-linear-gradient(#ffffff 0 50px,#eeeeee 50px 100px)"></div>`;

const content = `
  <div style="position:sticky;top:100px;height:40px;background:#9fdf9f">sticky top</div>
  ${tall(1500)}
  <div style="position:sticky;bottom:0;height:40px;background:#f2a0a0">sticky bottom</div>
  ${tall(500)}`;

const unscaled = {
  regression: { native: true },
} as const;

// #499
export const ZoomWrapper: Fixture = {
  render: () => `<div style="zoom:1.5">${content}</div>`,
  parameters: unscaled,
};

// #499: a zoom below 1. 0.8 keeps every band of the background on a whole
// px; at 0.75 a band edge falls on half a px, and the capture and the native
// screenshot round it differently in one row.
export const ZoomWrapperBelowOne: Fixture = {
  render: () => `<div style="zoom:0.8">${content}</div>`,
  parameters: unscaled,
};

// #499: zoom on the sticky elements themselves
export const ZoomOnSticky: Fixture = {
  render: () => `
    <div style="position:sticky;top:100px;zoom:1.5;height:40px;background:#9fdf9f">sticky top</div>
    ${tall(1500)}
    <div style="position:sticky;bottom:0;zoom:0.75;height:40px;background:#f2a0a0">sticky bottom</div>
    ${tall(500)}`,
  parameters: unscaled,
};

// #499: nested zoom
export const NestedZoom: Fixture = {
  render: () =>
    `<div style="zoom:1.5"><div style="zoom:0.8">${content}</div></div>`,
  parameters: unscaled,
};

// #499
export const ScaleWrapper: Fixture = {
  render: () => `
    <div style="height:1400px">
      <div style="transform:scale(0.5);transform-origin:top left;width:200%">${content}</div>
    </div>`,
  parameters: unscaled,
};

// #499: a scale above 1
export const ScaleUpWrapper: Fixture = {
  render: () => `
    <div style="height:3400px">
      <div style="transform:scale(1.5);transform-origin:top left;width:66.6%">${content}</div>
    </div>`,
  parameters: unscaled,
};

const side = `
  <div style="position:sticky;left:50px;width:200px;height:300px;background:#9fdf9f">sticky left</div>
  ${tall(1400)}`;

// #499: a sticky element with an inset on the horizontal axis
export const ZoomStickyLeft: Fixture = {
  render: () => `<div style="zoom:1.5">${side}</div>`,
  parameters: unscaled,
};

// #499
export const ScaleStickyLeft: Fixture = {
  render: () => `
    <div style="height:1400px">
      <div style="transform:scale(0.5);transform-origin:top left;width:200%">${side}</div>
    </div>`,
  parameters: unscaled,
};
