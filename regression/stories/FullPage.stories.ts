import type { Meta } from '@storybook/html-vite';
import { find, type Fixture } from '../src/story.js';

// Full-page captures are compared with Playwright's own full-page
// screenshot, which draws fixed and sticky elements where the screen shows
// them; these stories leave the page at the top (see Scrolled.stories.ts).
const meta: Meta = { title: 'FullPage' };

export default meta;

// #298 and #491
export const PinnedElements: Fixture = {
  render: () => `
    <div style="position:fixed;top:0;left:0;right:0;height:60px;background:#3366cc"></div>
    <div style="position:sticky;top:60px;height:40px;background:#ffcc66"></div>
    <div style="height:2400px;background:repeating-linear-gradient(#eeeeff 0 100px,#ffffff 100px 200px)"></div>
    <div style="position:fixed;bottom:0;left:0;right:0;height:50px;background:#27ae60"></div>`,
  parameters: {
    regression: { size: { width: 1280, height: 2440 }, native: true },
  },
};

const BOXES = `
  <div style="position:fixed;top:100px;right:40px;width:200px;height:80px;background:#c0392b"></div>
  <div style="position:fixed;bottom:0;left:0;right:0;height:50px;background:#27ae60"></div>`;

// #492: fixed elements inside a shadow root repeat in every chunk
export const ShadowRootFixed: Fixture = {
  render: () => '<div style="height:1480px"><div class="host"></div></div>',
  play: ({ canvasElement }) => {
    find(canvasElement, '.host').attachShadow({ mode: 'open' }).innerHTML =
      BOXES;
  },
  parameters: {
    screenshot: { checks: { emptyRender: false } },
    regression: { size: { width: 1280, height: 1480 }, native: true },
  },
};

// #492: the same inside a shadow root of a shadow root
export const NestedShadowRootFixed: Fixture = {
  render: () => '<div style="height:1480px"><div class="host"></div></div>',
  play: ({ canvasElement }) => {
    const outer = find(canvasElement, '.host').attachShadow({ mode: 'open' });
    outer.innerHTML = '<div class="inner"></div>';
    outer.querySelector('.inner')!.attachShadow({ mode: 'open' }).innerHTML =
      BOXES;
  },
  parameters: {
    screenshot: { checks: { emptyRender: false } },
    regression: { size: { width: 1280, height: 1480 }, native: true },
  },
};

// #492: a sticky bar inside a shadow root repeats at the top of every chunk
export const ShadowRootSticky: Fixture = {
  render: () => '<div class="host"></div>',
  play: ({ canvasElement }) => {
    find(canvasElement, '.host').attachShadow({ mode: 'open' }).innerHTML = `
      <div style="position:sticky;top:0;height:40px;background:#ffcc66"></div>
      <div style="height:2200px;background:repeating-linear-gradient(#eeeeff 0 100px,#ffffff 100px 200px)"></div>`;
  },
  parameters: {
    regression: { size: { width: 1280, height: 2240 }, native: true },
  },
};

// #493: fixed ::before and ::after repeat in every chunk
export const PseudoElementFixed: Fixture = {
  render: () => `
    <style>
      .pf::before { content: ''; position: fixed; top: 120px; left: 100px; width: 200px; height: 60px; background: #c0392b; }
      .pf::after { content: ''; position: fixed; bottom: 30px; right: 50px; width: 200px; height: 60px; background: #2980b9; }
    </style>
    <div style="height:1480px"><div class="pf" style="height:300px"></div></div>`,
  parameters: {
    regression: { size: { width: 1280, height: 1480 }, native: true },
  },
};

// #493: the same pseudo-elements in a shadow root
export const ShadowRootPseudoElementFixed: Fixture = {
  render: () => '<div style="height:1480px"><div class="host"></div></div>',
  play: ({ canvasElement }) => {
    find(canvasElement, '.host').attachShadow({ mode: 'open' }).innerHTML = `
      <style>
        .pf::before { content: ''; position: fixed; top: 120px; left: 100px; width: 200px; height: 60px; background: #c0392b; }
        .pf::after { content: ''; position: fixed; bottom: 30px; right: 50px; width: 200px; height: 60px; background: #2980b9; }
      </style>
      <div class="pf" style="height:300px"></div>`;
  },
  parameters: {
    regression: { size: { width: 1280, height: 1480 }, native: true },
  },
};

// #493: the backdrop of a modal dialog tints the whole page
export const ModalDialogBackdrop: Fixture = {
  render: () => `
    <style>#dd::backdrop { background: rgba(0, 0, 128, .3); }</style>
    <div style="height:1480px"><dialog id="dd" style="width:300px;height:150px">modal dialog</dialog></div>`,
  play: ({ canvasElement }) => {
    const dialog = find<HTMLDialogElement>(canvasElement, '#dd');
    if (!dialog.open) dialog.showModal();
  },
  parameters: {
    regression: { size: { width: 1280, height: 1480 }, native: true },
  },
};

// #493: a bottom sheet with a backdrop
export const BottomSheetBackdrop: Fixture = {
  render: () => `
    <style>
      #sheet { position: fixed; inset: auto 0 0 0; margin: 0; width: 100%; max-width: none; height: 200px; border: 0; background: #ffffff; }
      #sheet::backdrop { background: rgba(0, 0, 0, .4); }
    </style>
    <div style="height:1480px;background:repeating-linear-gradient(#eeeeff 0 100px,#ffffff 100px 200px)"><dialog id="sheet"></dialog></div>`,
  play: ({ canvasElement }) => {
    const dialog = find<HTMLDialogElement>(canvasElement, '#sheet');
    if (!dialog.open) dialog.showModal();
  },
  parameters: {
    regression: { size: { width: 1280, height: 1480 }, native: true },
  },
};

// #493: a fixed pseudo-element under a transformed ancestor scrolls with the
// page, so it must be left where it is
export const PseudoElementInTransform: Fixture = {
  render: () => `
    <style>
      .pf::before { content: ''; position: fixed; top: 900px; left: 100px; width: 200px; height: 60px; background: #c0392b; }
    </style>
    <div style="height:1480px;transform:translateZ(0)"><div class="pf" style="height:300px"></div></div>`,
  parameters: {
    regression: { size: { width: 1280, height: 1480 }, native: true },
  },
};

// #493: container-type does not contain fixed descendants, so the
// pseudo-element is still drawn once
export const PseudoElementInContainer: Fixture = {
  render: () => `
    <style>
      .pf::before { content: ''; position: fixed; top: 120px; left: 100px; width: 200px; height: 60px; background: #c0392b; }
    </style>
    <div style="height:1480px;container-type:inline-size"><div class="pf" style="height:300px"></div></div>`,
  parameters: {
    regression: { size: { width: 1280, height: 1480 }, native: true },
  },
};

// #493: the backdrop of a modal dialog inside a shadow root
export const ShadowRootModalDialogBackdrop: Fixture = {
  render: () => '<div style="height:1480px"><div class="host"></div></div>',
  play: ({ canvasElement }) => {
    const root = find(canvasElement, '.host').attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>dialog::backdrop { background: rgba(0, 0, 128, .3); }</style>
      <dialog style="width:300px;height:150px">modal dialog</dialog>`;
    root.querySelector('dialog')!.showModal();
  },
  parameters: {
    screenshot: { checks: { emptyRender: false } },
    regression: { size: { width: 1280, height: 1480 }, native: true },
  },
};

// #493: an author rule with an id and `!important` is more specific than
// the rule that holds the pseudo-element in place
export const PseudoElementImportantWithId: Fixture = {
  render: () => `
    <style>
      #wrap .pf::before { content: ''; position: fixed !important; top: 120px !important; left: 100px; width: 200px; height: 60px; background: #c0392b; }
    </style>
    <div id="wrap" style="height:1480px"><div class="pf" style="height:300px"></div></div>`,
  parameters: {
    regression: { size: { width: 1280, height: 1480 }, native: true },
  },
};
