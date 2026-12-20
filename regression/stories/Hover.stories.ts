import type { Meta } from '@storybook/html-vite';
import type { Fixture } from '../src/story.js';

// The real mouse stays at one viewport position while a full-page capture
// scrolls the page; Playwright's own full-page screenshot does not scroll, so
// it cannot be the reference here. The hover is set up by the test
// (`regression.hover`) and the expected colors are stated as regions.
const meta: Meta = { title: 'Hover' };

export default meta;

const HOVER = '#ffdd88';
const PLAIN = '#ffffff';

const rows = (count: number): string => `
  <style>
    .row { box-sizing: border-box; height: 120px; border-bottom: 1px solid #cccccc; background: ${PLAIN}; }
    .row:hover { background: ${HOVER}; }
  </style>
  ${'<div class="row"></div>'.repeat(count)}`;

const row = (index: number, color: string, name: string) => ({
  name,
  color,
  x: 0,
  y: index * 120,
  width: 1280,
  height: 119,
});

// #501: a hover set up by the story shows on another element in every chunk
export const HoverInFirstChunk: Fixture = {
  render: () => rows(30),
  parameters: {
    regression: {
      hover: '.row:nth-child(5)',
      size: { width: 1280, height: 3600 },
      regions: [
        row(3, HOVER, 'the hovered row'),
        // The pointer stays 420 px below the top of the window, which is the
        // middle of rows 9, 15, 21 and 27 once the page is scrolled by a
        // multiple of 720 px.
        ...[2, 4, 9, 15, 21, 27].map((index) =>
          row(index, PLAIN, `row ${index}`),
        ),
      ],
    },
  },
};

const plainRows = (indexes: number[]) =>
  indexes.map((index) => row(index, PLAIN, `row ${index}`));

// #501: the mouse is over a row that sits in a later chunk, because the story
// scrolled the page before the capture
export const HoverInScrolledChunk: Fixture = {
  render: () => rows(30),
  play: () => {
    window.scrollTo({ top: 1440, left: 0, behavior: 'instant' });
  },
  parameters: {
    regression: {
      hover: '.row:nth-child(17)',
      size: { width: 1280, height: 3600 },
      scroll: { x: 0, y: 1440 },
      regions: [
        row(15, HOVER, 'the hovered row'),
        ...plainRows([3, 9, 21, 27]),
      ],
    },
  },
};

// #501: nothing is hovered after the story above, whose mouse the capture
// moved off the page when it ended
export const NoHoverAfterHover: Fixture = {
  render: () => rows(30),
  parameters: {
    regression: {
      size: { width: 1280, height: 3600 },
      regions: plainRows([2, 3, 4, 9, 15, 21, 27]),
    },
  },
};

// #501: a hovered element taller than the window stays hovered in every
// chunk it shows, as it does in a screenshot of the unscrolled page
export const HoverTallElement: Fixture = {
  render: () => `
    <style>
      .tall { height: 2160px; background: #ffffff; }
      .tall:hover { background: ${HOVER}; }
    </style>
    <div class="tall"></div>`,
  parameters: {
    regression: {
      hover: '.tall',
      size: { width: 1280, height: 2160 },
      regions: [0, 720, 1440].map((y) => ({
        name: `the element at y=${y}`,
        color: HOVER,
        x: 0,
        y,
        width: 1280,
        height: 720,
      })),
    },
  },
};

// #501: the parent of a hovered row, which the rows cover but for a strip at
// its left, stays hovered in every chunk while the row is hovered in one
export const HoverRowInWrapper: Fixture = {
  render: () => `
    <style>
      .wrap { padding-left: 40px; background: #ffffff; }
      .wrap:hover { background: #ddddff; }
      .row { box-sizing: border-box; height: 120px; border-bottom: 1px solid #cccccc; background: ${PLAIN}; }
      .row:hover { background: ${HOVER}; }
    </style>
    <div class="wrap">${'<div class="row"></div>'.repeat(30)}</div>`,
  parameters: {
    regression: {
      hover: '.row:nth-child(4)',
      size: { width: 1280, height: 3600 },
      regions: [
        {
          name: 'the hovered row',
          color: HOVER,
          x: 40,
          y: 360,
          width: 1240,
          height: 119,
        },
        ...[2, 4, 9, 15, 21, 27].map((index) => ({
          name: `row ${index}`,
          color: PLAIN,
          x: 40,
          y: index * 120,
          width: 1240,
          height: 119,
        })),
        ...[0, 720, 1440, 2160, 2880].map((y) => ({
          name: `the strip of the wrapper at y=${y}`,
          color: '#ddddff',
          x: 0,
          y,
          width: 40,
          height: 720,
        })),
      ],
    },
  },
};

const GRID = `
  <style>
    .grid { display: grid; grid-template-columns: repeat(8, 320px); width: 2560px; }
    .cell { box-sizing: border-box; height: 120px; border: 1px solid #cccccc; background: ${PLAIN}; }
    .cell:hover { background: ${HOVER}; }
  </style>
  <div class="grid">${'<div class="cell"></div>'.repeat(8 * 30)}</div>`;

const cell = (column: number, rowIndex: number, color: string) => ({
  name: `the cell of column ${column} in row ${rowIndex}`,
  color,
  x: column * 320 + 1,
  y: rowIndex * 120 + 1,
  width: 318,
  height: 118,
});

// #501: the same on a page that scrolls on both axes: the mouse is over
// column 1 of row 3, and the window shows column 5 of row 9 at the same place
// in the chunk that is a window to the right and below
export const HoverBothAxes: Fixture = {
  render: () => GRID,
  parameters: {
    regression: {
      hover: '.cell:nth-child(' + (3 * 8 + 1 + 1) + ')',
      size: { width: 2560, height: 3600 },
      regions: [
        cell(1, 3, HOVER),
        cell(5, 3, PLAIN),
        cell(1, 9, PLAIN),
        cell(5, 9, PLAIN),
        cell(5, 15, PLAIN),
      ],
    },
  },
};
