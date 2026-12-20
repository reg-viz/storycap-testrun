import type { Meta } from '@storybook/html-vite';
import type { Fixture } from '../src/story.js';

// #506: the capture scrolls the page chunk by chunk, which starts the loads
// of lazy images below the first screen. A chunk taken while an image in it is
// still loading is reported as an `unloadedResource` warning (see
// `EXPECTED_WARNINGS` in src/warnings.ts); the images are not waited for, as
// Playwright's own full-page screenshot does not wait for them either.
const meta: Meta = { title: 'LazyImages' };

export default meta;

const rows = (image: (index: number) => string): string =>
  Array.from(
    { length: 8 },
    (_, i) => `<div class="row" style="height:600px">${image(i)}</div>`,
  ).join('');

// Slower than the longest capture, so that every take finds the images still
// loading; one that finishes between two takes would end in a clean image,
// and no warning.
const slow = (id: string): string =>
  `/__slow-image.svg?delay=8000&id=${id}-${Math.random().toString(36).slice(2)}`;

// A lazy image outside the first screen starts loading when the capture
// scrolls near it.
export const LazyAttribute: Fixture = {
  render: () =>
    rows(
      (i) =>
        `<img loading="lazy" width="300" height="200" src="${slow(`lazy${i}`)}">`,
    ),
  parameters: {
    regression: {
      size: { width: 1280, height: 4800 },
      // Each render asks for other URLs.
      deterministic: false,
    },
  },
};

// A page that renders each image once its row is on the screen: the image
// does not exist until the capture scrolls to it. The first two rows, which
// the first screen shows, hold none, so that nothing is waited for before the
// capture scrolls.
export const IntersectionObserverLazy: Fixture = {
  render: () =>
    rows(
      () => '<div style="width:300px;height:200px;background:#cccccc"></div>',
    ),
  play: ({ canvasElement }) => {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting || entry.target.querySelector('img') != null)
          continue;
        entry.target.insertAdjacentHTML(
          'afterbegin',
          `<img width="300" height="200" style="position:absolute" src="${slow('io')}">`,
        );
      }
    });
    for (const row of Array.from(canvasElement.querySelectorAll('.row')).slice(
      2,
    )) {
      observer.observe(row);
    }
  },
  parameters: {
    regression: {
      size: { width: 1280, height: 4800 },
      deterministic: false,
    },
  },
};
