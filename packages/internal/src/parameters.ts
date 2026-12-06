import type { OmitKeyof } from './utility';

/**
 * Configuration for masking elements during screenshot capture
 */
export type ScreenshotMaskConfig = {
  selector: string;
  color: string;
};

/**
 * Per-story viewport override for screenshot capture.
 * Omitted dimensions fall back to the globally configured viewport,
 * so a story can override only the height (or width) it needs.
 */
export type ScreenshotViewportConfig = {
  width?: number;
  height?: number;
};

/**
 * Optional parameters for controlling screenshot behavior
 */
export type ScreenshotParameters = {
  skip?: boolean | null;
  delay?: number | null;
  mask?: string | { selector: string; color?: string } | null;
  remove?: string | null;
  fullPage?: boolean | null;
  omitBackground?: boolean | null;
  scale?: 'css' | 'device' | null;
  viewport?: ScreenshotViewportConfig | null;
};

/**
 * Resolved parameters with defaults applied and mask configuration normalized
 */
export type ResolvedScreenshotParameters = OmitKeyof<
  Required<ScreenshotParameters>,
  'mask'
> & {
  mask: ScreenshotMaskConfig | null;
};

const defaultScreenshotMaskConfig = {
  selector: '',
  color: '#ff00ff',
} satisfies ScreenshotMaskConfig;

const defaultScreenshotParameters = {
  skip: false,
  delay: null,
  mask: null,
  remove: null,
  fullPage: null,
  omitBackground: null,
  scale: null,
  viewport: null,
} satisfies ScreenshotParameters;

/**
 * Resolves screenshot parameters by applying defaults and normalizing mask configuration
 * TODO: unit test
 */
export const resolveScreenshotParameters = (
  parameters: ScreenshotParameters = {},
): ResolvedScreenshotParameters => {
  return {
    ...defaultScreenshotParameters,
    ...parameters,
    mask:
      parameters.mask != null
        ? typeof parameters.mask === 'string'
          ? {
              ...defaultScreenshotMaskConfig,
              selector: parameters.mask,
            }
          : {
              ...defaultScreenshotMaskConfig,
              ...parameters.mask,
              // A plain JS story file can write `color: undefined` or `null`,
              // which the spread would carry over the default.
              color: parameters.mask.color ?? defaultScreenshotMaskConfig.color,
            }
        : null,
  };
};
