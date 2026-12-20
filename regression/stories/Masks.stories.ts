import type { Meta } from '@storybook/html-vite';
import { find, type Fixture } from '../src/story.js';

// The reproductions of #400, fixed by #429.
const meta: Meta = { title: 'Masks' };

export default meta;

const MASK = '#ff00ff';

const target = (style: string) =>
  `<div class="secret" style="position:absolute;width:200px;height:100px;background:#2e7d32;${style}"></div>`;

export const ScrolledViewport: Fixture = {
  render: () =>
    `<div style="position:relative;height:3000px">${target('top:1000px;left:100px')}</div>`,
  play: () => {
    window.scrollTo(0, 900);
  },
  parameters: {
    screenshot: { fullPage: false, mask: '.secret' },
    regression: {
      regions: [
        {
          name: 'mask over .secret',
          x: 100,
          y: 100,
          width: 200,
          height: 100,
          color: MASK,
        },
      ],
    },
  },
};

export const ScrolledFullPage: Fixture = {
  ...ScrolledViewport,
  parameters: {
    screenshot: { mask: '.secret' },
    regression: {
      size: { width: 1280, height: 3000 },
      regions: [
        {
          name: 'mask over .secret',
          x: 100,
          y: 1000,
          width: 200,
          height: 100,
          color: MASK,
        },
      ],
    },
  },
};

export const InModalDialog: Fixture = {
  render: () => `
    <dialog style="position:fixed;inset:auto;top:200px;left:300px;margin:0;padding:0;border:0;width:400px;height:200px;background:#ffffff">
      ${target('top:50px;left:50px')}
    </dialog>`,
  play: ({ canvasElement }) => {
    find<HTMLDialogElement>(canvasElement, 'dialog').showModal();
  },
  parameters: {
    screenshot: { mask: '.secret' },
    regression: {
      regions: [
        {
          name: 'mask over .secret',
          x: 350,
          y: 250,
          width: 200,
          height: 100,
          color: MASK,
        },
      ],
    },
  },
};

export const InPopover: Fixture = {
  render: () => `
    <div popover="manual" style="position:fixed;inset:auto;top:200px;left:300px;margin:0;padding:0;border:0;width:400px;height:200px;background:#ffffff">
      ${target('top:50px;left:50px')}
    </div>`,
  play: ({ canvasElement }) => {
    find(canvasElement, '[popover]').showPopover();
  },
  parameters: {
    screenshot: { mask: '.secret' },
    regression: {
      regions: [
        {
          name: 'mask over .secret',
          x: 350,
          y: 250,
          width: 200,
          height: 100,
          color: MASK,
        },
      ],
    },
  },
};

export const ScrolledOutOfContainer: Fixture = {
  render: () => `
    <div style="position:absolute;top:0;left:0;width:400px;height:200px;overflow:auto;background:#eeeeee">
      <div style="position:relative;height:1000px">${target('top:600px;left:50px')}</div>
    </div>`,
  parameters: {
    screenshot: { mask: '.secret' },
    regression: {
      regions: [
        {
          name: 'blank page where .secret would be without its container',
          x: 50,
          y: 600,
          width: 200,
          height: 100,
          color: '#ffffff',
        },
      ],
    },
  },
};

export const PartlyClipped: Fixture = {
  render: () => `
    <div style="position:absolute;top:0;left:0;width:400px;height:200px;overflow:hidden;background:#eeeeee">
      ${target('top:180px;left:50px')}
    </div>`,
  parameters: {
    screenshot: { mask: '.secret' },
    regression: {
      regions: [
        {
          name: 'mask over the visible part of .secret',
          x: 50,
          y: 180,
          width: 200,
          height: 20,
          color: MASK,
        },
        {
          name: 'blank page below the container',
          x: 50,
          y: 200,
          width: 200,
          height: 80,
          color: '#ffffff',
        },
      ],
    },
  },
};
