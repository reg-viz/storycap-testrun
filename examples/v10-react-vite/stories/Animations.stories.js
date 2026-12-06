import { Animations } from './Animations';

export default {
  title: 'Example/Animations',
  component: Animations,
  parameters: {
    screenshot: {
      fullPage: false,
    },
  },
};

/**
 * Finite animations with `forwards` / `both` are captured in their end state
 * (green, except red for the two alternate iterations, which end on the `from`
 * keyframe); without a fill mode, or with `backwards`, in their base style (gray)
 */
export const Finite = {
  args: {
    rows: [
      { label: 'forwards', animation: 'storycap-color 1s forwards' },
      { label: 'both, with delay', animation: 'storycap-color 1s 2s both' },
      { label: 'no fill mode', animation: 'storycap-color 1s' },
      {
        label: 'backwards, with delay',
        animation: 'storycap-color 1s 30s backwards',
      },
      {
        label: 'two alternate iterations, forwards',
        animation: 'storycap-color 1s 2 alternate forwards',
      },
    ],
  },
};

/**
 * Infinite animations without a fill mode are captured in their base style:
 * gray box, and the spinner unrotated with blue on the left
 */
export const InfiniteWithoutFillMode = {
  args: {
    rows: [
      { label: 'infinite', animation: 'storycap-color 1s infinite' },
      {
        label: 'spinner',
        animation: 'storycap-spin 1s linear infinite',
        spinner: true,
      },
    ],
  },
};

/**
 * Infinite animations with `forwards` / `both` are captured at the end of an
 * iteration (green)
 */
export const InfiniteWithFillMode = {
  args: {
    rows: [
      {
        label: 'infinite forwards',
        animation: 'storycap-color 1s infinite forwards',
      },
      { label: 'infinite both', animation: 'storycap-color 1s infinite both' },
    ],
  },
};
