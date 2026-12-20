import type { Meta } from '@storybook/html-vite';
import type { Fixture } from '../src/story.js';

// Full-page captures are compared with Playwright's own full-page
// screenshot, which draws fixed and sticky elements where the first screen
// shows them.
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
