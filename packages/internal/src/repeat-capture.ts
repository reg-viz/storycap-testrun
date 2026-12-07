import type { ScreenshotContext } from './context';
import {
  code,
  describeElementCell,
  describeRegion,
  list,
  plural,
  table,
} from './format';
import type { FrameComparison, ObservedText } from './inspect-page';
import { describeStory } from './validate';

/**
 * Environment variable that captures each story of the run this many times
 * and fails a story whose captures differ. The captures go to the
 * diagnostics directory instead of the screenshot output.
 */
export const REPEAT_ENVIRONMENT_VARIABLE = 'STORYCAP_REPEAT';

/**
 * Environment variable that slows the CPU by this factor while a story is
 * captured repeatedly (Chromium only)
 */
export const CPU_SLOWDOWN_ENVIRONMENT_VARIABLE = 'STORYCAP_CPU_SLOWDOWN';

/**
 * The number of captures `STORYCAP_REPEAT=true` asks for
 */
export const DEFAULT_REPEAT_COUNT = 10;

/**
 * The most captures `STORYCAP_REPEAT` accepts
 */
export const MAX_REPEAT_COUNT = 100;

/**
 * The largest factor `STORYCAP_CPU_SLOWDOWN` accepts
 */
export const MAX_CPU_SLOWDOWN = 100;

/**
 * Subdirectory of the diagnostics directory that holds one directory per
 * story captured repeatedly
 */
export const REPEAT_DIAGNOSTICS_DIRNAME = 'repeat';

const isOff = (value: string): boolean =>
  value === '' || value === '0' || value === 'false';

/**
 * Reads `STORYCAP_REPEAT`: `null` when it is unset, empty, `0` or `false`,
 * `DEFAULT_REPEAT_COUNT` for `true`, or a whole number from 2 to
 * `MAX_REPEAT_COUNT`. Throws for anything else.
 */
export const parseRepeatEnvironment = (
  value: string | undefined,
): number | null => {
  if (value === undefined) {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  if (isOff(normalized)) {
    return null;
  }
  if (normalized === 'true') {
    return DEFAULT_REPEAT_COUNT;
  }
  const count = /^\d+$/.test(normalized) ? Number(normalized) : Number.NaN;
  if (count >= 2 && count <= MAX_REPEAT_COUNT) {
    return count;
  }
  throw new Error(
    `${REPEAT_ENVIRONMENT_VARIABLE}=${JSON.stringify(value)} is not a number of captures. Set it to a whole number from 2 to ${MAX_REPEAT_COUNT}, or to \`true\` for ${DEFAULT_REPEAT_COUNT} captures; unset it, or set it to \`0\`, to capture each story once as usual.`,
  );
};

/**
 * Reads `STORYCAP_CPU_SLOWDOWN`: 1 (no slowdown) when it is unset, empty,
 * `0` or `false`, or a number from 1 to `MAX_CPU_SLOWDOWN`. Throws for
 * anything else.
 */
export const parseCpuSlowdownEnvironment = (
  value: string | undefined,
): number => {
  const normalized = value?.trim().toLowerCase() ?? '';
  if (isOff(normalized)) {
    return 1;
  }
  const rate = /^\d+(?:\.\d+)?$/.test(normalized)
    ? Number(normalized)
    : Number.NaN;
  if (rate >= 1 && rate <= MAX_CPU_SLOWDOWN) {
    return rate;
  }
  throw new Error(
    `${CPU_SLOWDOWN_ENVIRONMENT_VARIABLE}=${JSON.stringify(value)} is not a slowdown factor. Set it to a number from 1 (no slowdown) to ${MAX_CPU_SLOWDOWN}, such as 4 for a CPU four times slower.`,
  );
};

/**
 * One distinct image among the captures of a story
 */
export type RepeatCaptureImage = {
  /** The captures that produced it, numbered from 1 */
  captures: number[];
  /**
   * Where it differs from image 1, with the elements there in the render
   * that produced it; `null` for image 1 and for an image that could not be
   * compared
   */
  comparison: FrameComparison | null;
};

/**
 * The text of one element where it was not the same in every capture
 */
export type RepeatTextDifference = {
  selector: string;
  /** Each text in the order first seen; `null` where the element was absent */
  values: { text: string | null; captures: number[] }[];
};

/**
 * Everything recorded about the repeated capture of one story, as written to
 * `report.json`
 */
export type RepeatCaptureResult<Context extends ScreenshotContext> = {
  story: Context;
  /** The number of captures asked for */
  requested: number;
  /** The CPU slowdown factor, 1 for none */
  cpuSlowdown: number;
  /**
   * The file of each capture by number, `null` for one not taken. It is
   * shorter than `requested` when the run stopped early.
   */
  captures: (string | null)[];
  /** The distinct images, in the order first captured */
  images: RepeatCaptureImage[];
  /** The elements whose text was not the same in every capture */
  texts: RepeatTextDifference[];
  /** Why fewer captures than asked for were taken, or `null` */
  stopped: string | null;
  /** What could not be observed, and why */
  errors: string[];
};

const MAX_TEXT_DIFFERENCES = 50;

/**
 * Lists the elements whose text differs between captures, from the text of
 * each capture (`null` where it could not be read, which is left out).
 */
export const diffRepeatTexts = (
  snapshots: (ObservedText[] | null | undefined)[],
): RepeatTextDifference[] => {
  const read = snapshots.flatMap((snapshot, index) =>
    snapshot == null
      ? []
      : [
          {
            capture: index + 1,
            texts: new Map(snapshot.map((t) => [t.selector, t.text])),
          },
        ],
  );
  const selectors = new Set(read.flatMap(({ texts }) => [...texts.keys()]));
  const differences: RepeatTextDifference[] = [];
  for (const selector of selectors) {
    const values: RepeatTextDifference['values'] = [];
    for (const { capture, texts } of read) {
      const text = texts.get(selector) ?? null;
      const existing = values.find((value) => value.text === text);
      if (existing != null) {
        existing.captures.push(capture);
      } else {
        values.push({ text, captures: [capture] });
      }
    }
    if (values.length > 1) {
      differences.push({ selector, values });
    }
    if (differences.length >= MAX_TEXT_DIFFERENCES) {
      break;
    }
  }
  return differences;
};

const countTaken = (captures: (string | null)[]): number =>
  captures.filter((file) => file != null).length;

/**
 * Whether the repeated capture fails the story: its captures differ, it
 * stopped early, or fewer than two captures were taken to compare
 */
export const isRepeatCaptureFailure = <Context extends ScreenshotContext>({
  images,
  stopped,
  captures,
}: RepeatCaptureResult<Context>): boolean =>
  images.length > 1 || stopped != null || countTaken(captures) < 2;

const describeSlowdown = (rate: number): string =>
  rate === 1 ? 'no CPU slowdown' : `CPU slowdown ${rate}×`;

const describeCaptures = (captures: number[]): string =>
  `${captures.length === 1 ? 'capture' : 'captures'} ${list(captures.map(String))}`;

// `inspectPage` numbers later elements sharing a selector as ` (2)`, ` (3)`;
// the number stays outside the code span, since it is not part of the CSS.
const describeSelector = (selector: string): string => {
  const numbered = / \((\d+)\)$/.exec(selector);
  return numbered == null
    ? code(selector)
    : `${code(selector.slice(0, numbered.index))} (match ${numbered[1]})`;
};

const describeText = (text: string | null): string =>
  text == null ? 'absent' : JSON.stringify(text);

const describeComparison = (
  comparison: FrameComparison | null,
  many: boolean,
): string => {
  if (comparison == null) {
    return 'could not be compared with image 1';
  }
  if (comparison.regionCount === 0) {
    return `${many ? 'have' : 'has'} the same pixels as image 1 once decoded, and ${many ? 'differ' : 'differs'} only in how the file was encoded`;
  }
  return `${many ? 'differ' : 'differs'} from image 1 in ${plural(comparison.regionCount, 'region')}: ${list(comparison.regions.map(describeRegion))}`;
};

const MAX_COMPARISONS = 3;

/**
 * Describes how each image differs from image 1, one entry for the images
 * that differ the same way, as a random value or a clock in one element does
 */
const describeComparisons = (images: RepeatCaptureImage[]): string[] => {
  const groups = new Map<
    string,
    { comparison: FrameComparison | null; numbers: number[] }
  >();
  images.slice(1).forEach(({ comparison }, index) => {
    const key = describeComparison(comparison, true);
    const group = groups.get(key) ?? { comparison, numbers: [] };
    group.numbers.push(index + 2);
    groups.set(key, group);
  });
  const described = [...groups.values()].map(({ comparison, numbers }) =>
    numbers.length === 1
      ? `image ${numbers[0]} ${describeComparison(comparison, false)}`
      : `images ${list(numbers.map(String))} ${describeComparison(comparison, true)}`,
  );
  return described.length > MAX_COMPARISONS
    ? [
        ...described.slice(0, MAX_COMPARISONS),
        `${described.length - MAX_COMPARISONS} more groups of images differ from image 1 in other ways`,
      ]
    : described;
};

/**
 * Returns the result in one paragraph: the error of a story whose captures
 * differ, or the line printed for one whose captures are identical. It ends
 * with the path of the full report.
 */
export const summarizeRepeatCapture = <Context extends ScreenshotContext>(
  result: RepeatCaptureResult<Context>,
  reportPath: string,
): string => {
  const { story, requested, cpuSlowdown, captures, images, texts, stopped } =
    result;
  const subject = `Repeated capture of ${describeStory(story)}`;
  const slowdown = describeSlowdown(cpuSlowdown);
  const taken = countTaken(captures);
  const parts: string[] = [];
  if (stopped != null) {
    parts.push(
      `${subject} stopped after ${captures.length} of ${requested} captures (${slowdown}): ${stopped}`,
    );
  } else if (images.length === 1 && taken === captures.length) {
    return `${subject}: all ${taken} captures are identical (${slowdown}). Captures and report: ${JSON.stringify(reportPath)}`;
  } else if (images.length === 1) {
    parts.push(
      `${subject} did not take ${plural(captures.length - taken, 'capture')} of ${requested} (${slowdown})`,
    );
  }
  if (images.length === 1) {
    parts.push(
      taken === 1
        ? 'only 1 capture was taken, too few to compare'
        : `the ${taken} captures taken are identical`,
    );
  } else {
    const found = `${images.length} distinct images in ${taken} captures`;
    parts.push(
      stopped == null
        ? `${subject} found ${found} (${slowdown})`
        : `they hold ${found}`,
      `${list(images.map((image, index) => `image ${index + 1} in ${describeCaptures(image.captures)}`))}`,
      ...describeComparisons(images),
    );
  }
  if (texts.length > 0) {
    parts.push(
      `text that differs between captures: ${list(
        texts.map(
          ({ selector, values }) =>
            `${describeSelector(selector)} ${list(values.map(({ text, captures: at }) => `${describeText(text)} in ${describeCaptures(at)}`))}`,
        ),
      )}`,
    );
  }
  return `${parts.join('; ')}. Captures and the full report: ${JSON.stringify(reportPath)}`;
};

const basename = (filepath: string): string =>
  filepath.slice(
    Math.max(filepath.lastIndexOf('/'), filepath.lastIndexOf('\\')) + 1,
  );

/**
 * Renders the full report of a repeated capture as Markdown
 */
export const renderRepeatCaptureMarkdown = <Context extends ScreenshotContext>(
  result: RepeatCaptureResult<Context>,
): string => {
  const { story, requested, cpuSlowdown, captures, images, texts, stopped } =
    result;
  const imageOf = new Map(
    images.flatMap((image, index) =>
      image.captures.map((capture) => [capture, index + 1] as const),
    ),
  );
  const taken = countTaken(captures);
  const counted = `${plural(taken, 'capture')}${taken < captures.length ? ' taken' : ''}`;
  const outcome =
    images.length === 1
      ? `All ${counted} are identical`
      : `The ${counted} hold ${images.length} distinct images`;
  const lines: string[] = [
    `# Repeated capture of story ${JSON.stringify(story.name)} (${story.id})`,
    '',
    `${outcome}, with ${describeSlowdown(cpuSlowdown)}. ${requested} captures were asked for${stopped == null ? '' : `, and the run stopped early: ${stopped}`}. \`report.json\` in this directory holds the same data.`,
    '',
    '## Captures',
    '',
    ...table(
      ['Capture', 'Image', 'File'],
      Array.from(captures, (file, index) => {
        if (file == null) {
          return [String(index + 1), '-', 'not taken'];
        }
        const name = basename(file);
        return [
          String(index + 1),
          String(imageOf.get(index + 1) ?? '-'),
          `![${name}](${name})`,
        ];
      }),
    ),
  ];
  const hints: string[] = [];

  images.slice(1).forEach(({ comparison }, index) => {
    const image = index + 2;
    lines.push('', `## How image ${image} differs from image 1`, '');
    if (comparison == null) {
      lines.push('The images could not be compared.');
    } else if (comparison.regionCount === 0) {
      lines.push(
        'They have the same pixels once decoded; they differ only in how the image file was encoded.',
      );
    } else {
      lines.push(
        `They differ in ${plural(comparison.regionCount, 'region')}${comparison.regionCount > comparison.regions.length ? `, the ${comparison.regions.length} largest listed` : ''}. Positions are in CSS pixels from the top left of the capture, and the elements are those of the render that produced image ${image}.`,
        '',
        ...table(
          ['Region', 'Elements there'],
          comparison.regions.map((region) => [
            `${region.width}×${region.height} at (${region.x}, ${region.y})`,
            region.elements.map(describeElementCell).join(', ') || '-',
          ]),
        ),
      );
    }
  });
  if (images.length > 1) {
    hints.push(
      'Make what the elements at the differing regions show the same in every render (fixed data, a fixed date, no random values), or hide them with the `screenshot.mask` parameter.',
    );
  }

  if (texts.length > 0) {
    lines.push(
      '',
      '## Text that differs between captures',
      '',
      ...table(
        ['Element', 'Text', 'Captures'],
        texts.flatMap(({ selector, values }) =>
          values.map(({ text, captures: at }) => [
            describeSelector(selector),
            describeText(text),
            at.join(', '),
          ]),
        ),
      ),
    );
    hints.push(
      'Make the text listed above the same in every render: mock the clock (a fixed date) and random values in the story, or hide the element with the `screenshot.mask` parameter.',
    );
  }

  if (stopped != null) {
    hints.push(
      `Ask for fewer captures with \`${REPEAT_ENVIRONMENT_VARIABLE}\`, or raise \`hookTimeout\` in the test config of the Vitest project that runs the stories: every capture runs in the one \`afterEach\` hook that calls \`screenshot()\`.`,
    );
  }
  if (isRepeatCaptureFailure(result)) {
    hints.push(
      'After a fix, run the same command again: it passes when every capture is identical.',
    );
  }

  if (result.errors.length > 0) {
    lines.push('', '## Not observed', '');
    lines.push(...result.errors.map((message) => `- ${message}`));
  }
  if (hints.length > 0) {
    lines.push('', '## What to try', '', ...hints.map((hint) => `- ${hint}`));
  }
  lines.push(
    '',
    '## Limits',
    '',
    'Every capture after the first ran with the images and fonts of the story already in the browser cache, so a difference that comes only from a slow first load (a web font or an image that arrives late on CI) does not show here.',
  );
  return `${lines.join('\n')}\n`;
};
