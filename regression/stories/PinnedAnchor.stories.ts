import type { Meta } from '@storybook/html-vite';
import type { Fixture } from '../src/story.js';

// A fixed element placed with CSS anchor positioning is captured as
// Playwright's full-page screenshot draws it.
const meta: Meta = { title: 'PinnedAnchor' };

export default meta;

const section = (): string =>
  '<div style="height:260px;background:repeating-linear-gradient(#eeeeff 0 130px,#ffffff 130px 260px)"></div>';

const sections = (count: number): string =>
  Array.from({ length: count }, section).join('');

const page = ({ position, near }: { position: string; near: boolean }) => `
  <style>
    .anc { anchor-name: --a; margin: 20px 40px; width: 140px; height: 31px; background: #27ae60 }
    .tip { position: ${position}; position-anchor: --a; top: anchor(bottom); left: anchor(left); width: 56px; height: 40px; background: #c0392b }
  </style>
  <div>
    ${near ? '' : sections(12)}
    <div class="anc"></div>
    <div class="tip"></div>
    ${sections(near ? 10 : 5)}
  </div>`;

const parameters = {
  layout: 'fullscreen',
  regression: { native: true },
} as const;

// #502: the tooltip is `position: fixed`, so each chunk moves it. Taken twice
// per capture, it came out different the first time and warned "passed only
// after a retake", which the run now fails on (see README).
export const FixedNear: Fixture = {
  render: () => page({ position: 'fixed', near: true }),
  parameters,
};

export const FixedFar: Fixture = {
  render: () => page({ position: 'fixed', near: false }),
  parameters,
};

// The same layout with `position: absolute` needs no chunk to move it
export const AbsoluteFar: Fixture = {
  render: () => page({ position: 'absolute', near: false }),
  parameters,
};
