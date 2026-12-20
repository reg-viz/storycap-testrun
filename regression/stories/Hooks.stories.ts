import type { Meta } from '@storybook/html-vite';
import { find, type Fixture } from '../src/story.js';

const meta: Meta = { title: 'Hooks' };

export default meta;

const box = (style: string) =>
  `<div class="box" style="position:absolute;top:100px;left:100px;width:200px;height:100px;${style}"></div>`;

// #417, fixed by #450: a zero duration ends the animation in its fill state.
export const AnimationFillForwards: Fixture = {
  render: () => `
    <style>@keyframes show { from { opacity: 0 } to { opacity: 1 } }</style>
    ${box('background:#2e7d32;opacity:0;animation:show 10s forwards')}`,
  parameters: {
    regression: {
      regions: [
        {
          name: 'box at the end of its animation',
          x: 100,
          y: 100,
          width: 200,
          height: 100,
          color: '#2e7d32',
        },
      ],
    },
  },
};

export const TransitionDisabled: Fixture = {
  render: () =>
    box('background:#ffffff;transition:background-color 10s linear'),
  play: ({ canvasElement }) => {
    find(canvasElement, '.box').style.backgroundColor = '#3366cc';
  },
  parameters: {
    regression: {
      regions: [
        {
          name: 'box at the end of its transition',
          x: 100,
          y: 100,
          width: 200,
          height: 100,
          color: '#3366cc',
        },
      ],
    },
  },
};

export const Removal: Fixture = {
  render: () => box('background:#cc3366'),
  parameters: {
    screenshot: { remove: '.box', checks: { emptyRender: false } },
    regression: {
      regions: [
        {
          name: 'page where the removed box was',
          x: 100,
          y: 100,
          width: 200,
          height: 100,
          color: '#ffffff',
        },
      ],
    },
  },
};
