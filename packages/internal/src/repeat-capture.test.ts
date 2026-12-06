import { describe, expect, test } from 'vitest';
import type { ScreenshotContext } from './context';
import type { FrameComparison } from './inspect-page';
import type { RepeatCaptureResult } from './repeat-capture';
import {
  diffRepeatTexts,
  isRepeatCaptureFailure,
  parseCpuSlowdownEnvironment,
  parseRepeatEnvironment,
  renderRepeatCaptureMarkdown,
  summarizeRepeatCapture,
} from './repeat-capture';

const story: ScreenshotContext = {
  id: 'example-clock--default',
  name: 'Default',
};

const swatchAndClock: FrameComparison = {
  sizes: [
    { width: 1280, height: 720 },
    { width: 1280, height: 720 },
  ],
  regions: [
    {
      x: 16,
      y: 128,
      width: 120,
      height: 48,
      elements: [{ selector: 'div[data-testid="swatch"]' }],
    },
    {
      x: 64,
      y: 96,
      width: 48,
      height: 16,
      elements: [{ selector: '#clock', text: '12:01:06' }],
    },
  ],
  regionCount: 2,
  elementsComplete: true,
};

const result = (
  overrides: Partial<RepeatCaptureResult<ScreenshotContext>> = {},
): RepeatCaptureResult<ScreenshotContext> => ({
  story,
  requested: 3,
  cpuSlowdown: 1,
  captures: ['/d/capture-01.png', '/d/capture-02.png', '/d/capture-03.png'],
  images: [{ captures: [1, 2, 3], comparison: null }],
  texts: [],
  stopped: null,
  errors: [],
  ...overrides,
});

describe('parseRepeatEnvironment', () => {
  test.each([undefined, '', ' ', '0', 'false', 'FALSE'])(
    'asks for no repeat for %j',
    (value) => {
      expect(parseRepeatEnvironment(value)).toBeNull();
    },
  );

  test.each([
    ['true', 10],
    ['2', 2],
    [' 25 ', 25],
    ['100', 100],
  ])('reads %j as %i captures', (value, count) => {
    expect(parseRepeatEnvironment(value)).toBe(count);
  });

  test.each(['1', '101', '2.5', '-3', 'yes', '1e2'])(
    'rejects %j, naming the variable and the values it takes',
    (value) => {
      expect(() => parseRepeatEnvironment(value)).toThrow(
        `STORYCAP_REPEAT=${JSON.stringify(value)} is not a number of captures. Set it to a whole number from 2 to 100, or to \`true\` for 10 captures; unset it, or set it to \`0\`, to capture each story once as usual.`,
      );
    },
  );
});

describe('parseCpuSlowdownEnvironment', () => {
  test.each([undefined, '', '0', 'false', '1'])(
    'slows nothing for %j',
    (value) => {
      expect(parseCpuSlowdownEnvironment(value)).toBe(1);
    },
  );

  test.each([
    ['4', 4],
    ['2.5', 2.5],
    ['100', 100],
  ])('reads %j as a factor of %d', (value, rate) => {
    expect(parseCpuSlowdownEnvironment(value)).toBe(rate);
  });

  test.each(['0.5', '101', 'fast', '4x'])('rejects %j', (value) => {
    expect(() => parseCpuSlowdownEnvironment(value)).toThrow(
      `STORYCAP_CPU_SLOWDOWN=${JSON.stringify(value)} is not a slowdown factor. Set it to a number from 1 (no slowdown) to 100, such as 4 for a CPU four times slower.`,
    );
  });
});

describe('diffRepeatTexts', () => {
  test('lists the elements whose text is not the same in every capture, grouped by text', () => {
    expect(
      diffRepeatTexts([
        [
          { selector: '#clock', text: '12:01' },
          { selector: 'h1', text: 'Title' },
        ],
        [
          { selector: '#clock', text: '12:02' },
          { selector: 'h1', text: 'Title' },
          { selector: '#toast', text: 'Saved' },
        ],
        null,
        [
          { selector: '#clock', text: '12:01' },
          { selector: 'h1', text: 'Title' },
        ],
      ]),
    ).toEqual([
      {
        selector: '#clock',
        values: [
          { text: '12:01', captures: [1, 4] },
          { text: '12:02', captures: [2] },
        ],
      },
      {
        selector: '#toast',
        values: [
          { text: null, captures: [1, 4] },
          { text: 'Saved', captures: [2] },
        ],
      },
    ]);
  });

  test('lists nothing when every capture has the same text', () => {
    const texts = [{ selector: 'h1', text: 'Title' }];

    expect(diffRepeatTexts([texts, texts, undefined])).toEqual([]);
  });
});

describe('isRepeatCaptureFailure', () => {
  test('fails a story whose captures differ or that stopped early', () => {
    expect(isRepeatCaptureFailure(result())).toBe(false);
    expect(
      isRepeatCaptureFailure(
        result({
          images: [
            { captures: [1, 3], comparison: null },
            { captures: [2], comparison: swatchAndClock },
          ],
        }),
      ),
    ).toBe(true);
    expect(isRepeatCaptureFailure(result({ stopped: 'out of time' }))).toBe(
      true,
    );
  });

  test('fails a story with fewer than two captures taken, as nothing was compared', () => {
    expect(
      isRepeatCaptureFailure(
        result({
          captures: ['/d/capture-01.png', null, null],
          images: [{ captures: [1], comparison: null }],
        }),
      ),
    ).toBe(true);
  });
});

describe('summarizeRepeatCapture', () => {
  test('states that the captures are identical, with the slowdown', () => {
    expect(
      summarizeRepeatCapture(result({ cpuSlowdown: 4 }), '/d/report.md'),
    ).toBe(
      'Repeated capture of story "Default" (example-clock--default): all 3 captures are identical (CPU slowdown 4×). Captures and report: "/d/report.md"',
    );
  });

  test('names the distinct images, where they differ, the elements there and the text that changed', () => {
    expect(
      summarizeRepeatCapture(
        result({
          requested: 4,
          captures: ['1', '2', '3', '4'],
          images: [
            { captures: [1, 4], comparison: null },
            { captures: [2], comparison: swatchAndClock },
            { captures: [3], comparison: swatchAndClock },
          ],
          texts: [
            {
              selector: '#clock',
              values: [
                { text: '12:01:05', captures: [1, 4] },
                { text: '12:01:06', captures: [2] },
                { text: '12:01:07', captures: [3] },
              ],
            },
          ],
        }),
        '/d/report.md',
      ),
    ).toBe(
      'Repeated capture of story "Default" (example-clock--default) found 3 distinct images in 4 captures (no CPU slowdown); image 1 in captures 1, 4, image 2 in capture 2, image 3 in capture 3; images 2, 3 differ from image 1 in 2 regions: 120×48 at (16, 128) on `div[data-testid="swatch"]`, 48×16 at (64, 96) on `#clock`; text that differs between captures: `#clock` "12:01:05" in captures 1, 4, "12:01:06" in capture 2, "12:01:07" in capture 3. Captures and the full report: "/d/report.md"',
    );
  });

  test('describes an image that differs in another way on its own', () => {
    expect(
      summarizeRepeatCapture(
        result({
          images: [
            { captures: [1], comparison: null },
            { captures: [2], comparison: swatchAndClock },
            { captures: [3], comparison: null },
          ],
        }),
        '/d/report.md',
      ),
    ).toContain(
      'image 2 differs from image 1 in 2 regions: 120×48 at (16, 128) on `div[data-testid="swatch"]`, 48×16 at (64, 96) on `#clock`; image 3 could not be compared with image 1.',
    );
  });

  test('says why it stopped early, and what the captures taken showed', () => {
    expect(
      summarizeRepeatCapture(
        result({
          requested: 10,
          stopped: 'another capture would pass the hookTimeout',
        }),
        '/d/report.md',
      ),
    ).toBe(
      'Repeated capture of story "Default" (example-clock--default) stopped after 3 of 10 captures (no CPU slowdown): another capture would pass the hookTimeout; the 3 captures taken are identical. Captures and the full report: "/d/report.md"',
    );
  });

  test('counts only the captures taken, and says how many were not', () => {
    expect(
      summarizeRepeatCapture(
        result({
          captures: ['/d/capture-01.png', null, '/d/capture-03.png'],
          images: [{ captures: [1, 3], comparison: null }],
        }),
        '/d/report.md',
      ),
    ).toBe(
      'Repeated capture of story "Default" (example-clock--default) did not take 1 capture of 3 (no CPU slowdown); the 2 captures taken are identical. Captures and the full report: "/d/report.md"',
    );
  });

  test('keeps the element number of a shared selector out of the selector', () => {
    expect(
      summarizeRepeatCapture(
        result({
          images: [
            { captures: [1, 3], comparison: null },
            { captures: [2], comparison: null },
          ],
          texts: [
            {
              selector: 'ul > li > span (2)',
              values: [
                { text: 'a', captures: [1, 3] },
                { text: 'b', captures: [2] },
              ],
            },
          ],
        }),
        '/d/report.md',
      ),
    ).toContain(
      'text that differs between captures: `ul > li > span` (match 2) "a" in captures 1, 3, "b" in capture 2.',
    );
  });
});

describe('renderRepeatCaptureMarkdown', () => {
  test('lists the captures, how each image differs, the text that changed, what to try and the cache limit', () => {
    const markdown = renderRepeatCaptureMarkdown(
      result({
        images: [
          { captures: [1, 3], comparison: null },
          { captures: [2], comparison: swatchAndClock },
        ],
        texts: [
          {
            selector: '#clock',
            values: [
              { text: '12:01:05', captures: [1, 3] },
              { text: '12:01:06', captures: [2] },
            ],
          },
        ],
      }),
    );

    expect(markdown).toContain(
      '# Repeated capture of story "Default" (example-clock--default)\n\nThe 3 captures hold 2 distinct images, with no CPU slowdown. 3 captures were asked for.',
    );
    expect(markdown).toContain(
      '| 1 | 1 | ![capture-01.png](capture-01.png) |\n| 2 | 2 | ![capture-02.png](capture-02.png) |',
    );
    expect(markdown).toContain(
      '## How image 2 differs from image 1\n\nThey differ in 2 regions.',
    );
    expect(markdown).toContain('| 48×16 at (64, 96) | `#clock` "12:01:06" |');
    expect(markdown).toContain(
      '| `#clock` | "12:01:05" | 1, 3 |\n| `#clock` | "12:01:06" | 2 |',
    );
    expect(markdown).toContain(
      '- After a fix, run the same command again: it passes when every capture is identical.',
    );
    expect(markdown).toContain(
      'Every capture after the first ran with the images and fonts of the story already in the browser cache',
    );
  });

  test('marks a capture not taken in the table of captures', () => {
    const markdown = renderRepeatCaptureMarkdown(
      result({
        captures: ['/d/capture-01.png', null, '/d/capture-03.png'],
        images: [{ captures: [1, 3], comparison: null }],
      }),
    );

    expect(markdown).toContain(
      'All 2 captures taken are identical, with no CPU slowdown.',
    );
    expect(markdown).toContain(
      '| 1 | 1 | ![capture-01.png](capture-01.png) |\n| 2 | - | not taken |\n| 3 | 1 | ![capture-03.png](capture-03.png) |',
    );
  });

  test('suggests no fix when every capture is identical', () => {
    const markdown = renderRepeatCaptureMarkdown(result({ cpuSlowdown: 6 }));

    expect(markdown).toContain(
      'All 3 captures are identical, with CPU slowdown 6×.',
    );
    expect(markdown).not.toContain('## What to try');
  });
});
