import type { StoryObj } from '@storybook/html-vite';
import type { RegressionExpectations } from './expectations.js';

/**
 * A fixture story: `parameters.regression` holds what its capture must look
 * like
 */
export type Fixture = StoryObj & {
  parameters?: StoryObj['parameters'] & {
    regression?: RegressionExpectations;
  };
};

/**
 * Returns the one element the story rendered for `selector`
 */
export const find = <T extends Element = HTMLElement>(
  canvasElement: HTMLElement,
  selector: string,
): T => {
  const element = canvasElement.querySelector<T>(selector);
  if (element == null) {
    throw new Error(`The story rendered no ${selector}`);
  }
  return element;
};
