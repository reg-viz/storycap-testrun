import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { BrowserCommand } from 'vitest/node';
import {
  outputFile,
  VIEWPORT,
  type RegressionExpectations,
} from './expectations.js';
import {
  checkRegion,
  checkSize,
  compareImages,
  decodePng,
  describeRect,
  encodePng,
} from './image.js';
import { STORYBOOK_URL_ENVIRONMENT_VARIABLE } from './storybook-server.js';

export type CheckImageParams = [
  story: { id: string },
  expectations: RegressionExpectations,
  dpr: number,
];
export type CheckImageResult = Promise<{ failures: string[]; hash: string }>;

export type HashImageParams = [story: { id: string }];
export type HashImageResult = Promise<string>;

// Storybook sets the phase of the story it renders on its preview; a play
// function has finished once it reaches one of these.
const RENDERED_PHASES = ['completed', 'finished'];

/**
 * Takes Playwright's own full-page screenshot of the story's `iframe.html`
 * in a fresh context of the same browser, at the storycap viewport and the
 * device pixel ratio the story was captured at
 */
const takeNativeScreenshot = async (
  context: Parameters<BrowserCommand<[]>>[0],
  storyId: string,
  dpr: number,
): Promise<Buffer> => {
  const url = process.env[STORYBOOK_URL_ENVIRONMENT_VARIABLE];
  if (url == null) {
    throw new Error(
      `${STORYBOOK_URL_ENVIRONMENT_VARIABLE} is not set: the global setup that builds and serves Storybook did not run`,
    );
  }
  const browser = context.context.browser();
  if (browser == null) {
    throw new Error('the Playwright context has no browser to open a page in');
  }
  const nativeContext = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: dpr,
  });
  try {
    const page = await nativeContext.newPage();
    await page.goto(
      `${url}/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story`,
    );
    await page.waitForFunction(
      (phases) =>
        phases.includes(
          (window as { __STORYBOOK_PREVIEW__?: any }).__STORYBOOK_PREVIEW__
            ?.currentRender?.phase,
        ),
      RENDERED_PHASES,
    );
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    return await page.screenshot({
      fullPage: true,
      animations: 'disabled',
      caret: 'hide',
    });
  } finally {
    await nativeContext.close();
  }
};

/**
 * Creates the commands that read a story's image from `outputDir` and check
 * it against the story's expectations
 */
export const createRegressionCommands = (
  outputDir: string,
): {
  regression_checkImage: BrowserCommand<CheckImageParams>;
  regression_hashImage: BrowserCommand<HashImageParams>;
} => {
  const read = (story: { id: string }) =>
    fs.readFile(path.join(outputDir, outputFile(story)));

  return {
    regression_checkImage: async (
      context,
      story,
      expectations,
      dpr,
    ): CheckImageResult => {
      const buffer = await read(story);
      const hash = createHash('sha256').update(buffer).digest('hex');
      const image = decodePng(buffer);
      const failures: string[] = [];
      if (expectations.size != null) {
        failures.push(...checkSize(image, expectations.size, dpr));
      }
      for (const region of expectations.regions ?? []) {
        failures.push(...checkRegion(image, region, dpr));
      }
      if (expectations.native === true) {
        const nativeBuffer = await takeNativeScreenshot(context, story.id, dpr);
        const native = decodePng(nativeBuffer);
        if (native.width !== image.width || native.height !== image.height) {
          failures.push(
            `the image is ${image.width}x${image.height} device px, the native full-page screenshot ${native.width}x${native.height}`,
          );
        } else {
          const { differing, bounds, diff } = compareImages(image, native);
          if (differing > 0) {
            const nativePath = path.join(
              outputDir,
              'native',
              outputFile(story),
            );
            const diffPath = path.join(outputDir, 'diff', outputFile(story));
            await fs.mkdir(path.dirname(nativePath), { recursive: true });
            await fs.mkdir(path.dirname(diffPath), { recursive: true });
            await fs.writeFile(nativePath, nativeBuffer);
            await fs.writeFile(diffPath, encodePng(diff!));
            failures.push(
              `the image differs from the native full-page screenshot in ${differing} pixels within device px ${describeRect(bounds!)} (native: ${nativePath}, differing pixels in red: ${diffPath})`,
            );
          }
        }
      }
      return { failures, hash };
    },

    regression_hashImage: async (_context, story): HashImageResult => {
      const buffer = await read(story);
      return createHash('sha256').update(buffer).digest('hex');
    },
  };
};
