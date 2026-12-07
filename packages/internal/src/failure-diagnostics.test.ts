import path from 'node:path';
import { describe, expect, test } from 'vitest';
import type { ScreenshotContext } from './context';
import type { FailureDiagnostics } from './failure-diagnostics';
import {
  isFailureDiagnosticsFilename,
  renderFailureDiagnosticsMarkdown,
  resolveFailureDiagnosticsDir,
  summarizeFailureDiagnostics,
} from './failure-diagnostics';

const empty: FailureDiagnostics<ScreenshotContext> = {
  story: { id: 'example--primary', name: 'Primary' },
  error: { name: 'MetricsTimeoutError', message: 'did not settle' },
  observation: {
    duration: 1000,
    answered: true,
    metrics: [
      { name: 'Nodes', before: 10, after: 10 },
      { name: 'RecalcStyleCount', before: 4, after: 4 },
      { name: 'LayoutCount', before: 4, after: 4 },
    ],
    mutations: [],
    mutationCount: 0,
    animations: [],
    loading: [],
    requests: [],
    errors: [],
  },
  retake: null,
};

const busy: FailureDiagnostics<ScreenshotContext> = {
  ...empty,
  observation: {
    ...empty.observation,
    metrics: [
      { name: 'Nodes', before: 10, after: 50 },
      { name: 'RecalcStyleCount', before: 4, after: 4 },
      { name: 'LayoutCount', before: 9, after: 3 },
    ],
    mutations: [
      { kind: 'added', target: '#feed', node: 'li.item', count: 20 },
      { kind: 'attribute', target: 'div.clock', attribute: 'style', count: 3 },
      { kind: 'text', target: 'span', count: 1 },
      { kind: 'removed', target: '#feed', node: 'li.item', count: 1 },
    ],
    mutationCount: 25,
    animations: [
      {
        type: 'CSSAnimation',
        name: 'spin',
        target: { selector: 'div.spinner', text: 'Loading' },
        iterations: 'infinite',
      },
      {
        type: 'CSSTransition',
        name: 'opacity',
        target: { selector: 'p' },
        iterations: 1,
      },
      { type: 'Animation', name: '', target: null, iterations: 2 },
    ],
    loading: ['https://example.test/a.png', 'font "Inter"'],
    requests: ['https://example.test/api'],
  },
  retake: {
    frames: ['frame-1.png', 'frame-2.png'],
    comparison: {
      sizes: [
        { width: 200, height: 100 },
        { width: 200, height: 100 },
      ],
      regions: [
        {
          x: 0,
          y: 8,
          width: 16,
          height: 24,
          elements: [{ selector: 'canvas#chart' }],
        },
        { x: 40, y: 40, width: 8, height: 8, elements: [] },
      ],
      regionCount: 2,
      elementsComplete: true,
    },
  },
};

describe('summarizeFailureDiagnostics', () => {
  test('should name what changed and end with the report path', () => {
    expect(summarizeFailureDiagnostics(busy, '/d/report.md')).toBe(
      'Diagnostics from watching the page for 1000 ms after the failure: the last two captures differ in 2 regions: 16×24 at (0, 8) on `canvas#chart`, 8×8 at (40, 40); 3 running animations: CSS animation "spin" on `div.spinner` (infinite), CSS transition of `opacity` on `p`, animation; 25 DOM changes: 20 × `li.item` added to `#feed`, `style` of `div.clock` changed 3 times, text of `span` changed 1 time and 1 more; page metrics kept changing: Nodes +40, LayoutCount -6; still loading: https://example.test/a.png, font "Inter"; requests in flight when the wait ended: https://example.test/api. Full report: "/d/report.md"',
    );
  });

  test('should say that the metrics did not change when nothing else was seen', () => {
    expect(summarizeFailureDiagnostics(empty, '/d/report.md')).toBe(
      'Diagnostics from watching the page for 1000 ms after the failure: page metrics did not change. Full report: "/d/report.md"',
    );
  });

  test('should say that nothing changed when the metrics were not read', () => {
    expect(
      summarizeFailureDiagnostics(
        {
          ...empty,
          observation: { ...empty.observation, metrics: null, requests: null },
        },
        '/d/report.md',
      ),
    ).toBe(
      'Diagnostics from watching the page for 1000 ms after the failure: nothing changed while it was watched. Full report: "/d/report.md"',
    );
  });

  test('should say that a page that did not answer was not watched', () => {
    const unanswered = {
      ...empty,
      observation: {
        ...empty.observation,
        duration: 0,
        answered: false,
        metrics: null,
        requests: ['https://example.test/api'],
      },
    };

    expect(summarizeFailureDiagnostics(unanswered, '/d/report.md')).toBe(
      'Diagnostics after the failure: the page did not answer, so it was not watched; requests in flight when the wait ended: https://example.test/api. Full report: "/d/report.md"',
    );
    const markdown = renderFailureDiagnosticsMarkdown(unanswered);
    expect(markdown).toContain(
      'storycap did not watch the page after the failure, since it did not answer.',
    );
    for (const section of [
      'Page metrics',
      'Running animations',
      'DOM changes (0)',
      'Images and fonts still loading',
    ]) {
      expect(markdown).toContain(
        `## ${section}\n\nNot observed: the page did not answer.`,
      );
    }
    expect(markdown).not.toContain('read only in Chromium');
  });
});

describe('renderFailureDiagnosticsMarkdown', () => {
  test('should render every finding with what to try', () => {
    const markdown = renderFailureDiagnosticsMarkdown(busy);

    expect(markdown).toMatch(
      /^# Why the capture of story "Primary" \(example--primary\) failed\n\n\*\*MetricsTimeoutError\*\*: did not settle\n/,
    );
    for (const line of [
      '![frame-1.png](frame-1.png) ![frame-2.png](frame-2.png)',
      '| 16×24 at (0, 8) | `canvas#chart` |',
      '| 8×8 at (40, 40) | - |',
      '| Nodes | 10 | 50 | +40 |',
      '| LayoutCount | 9 | 3 | -6 |',
      '| CSSAnimation | spin | `div.spinner` "Loading" | infinite |',
      '| Animation | - | - | 2 |',
      '## DOM changes (25)',
      '| `li.item` added | `#feed` | 20 |',
      '| `style` changed | `div.clock` | 3 |',
      '- font "Inter"',
      '- https://example.test/api',
      '## What to try',
    ]) {
      expect(markdown).toContain(line);
    }
    expect(markdown.match(/^- /gm)).toHaveLength(7);
  });

  test('should say what was not read or not tracked', () => {
    const markdown = renderFailureDiagnosticsMarkdown({
      ...empty,
      observation: {
        ...empty.observation,
        metrics: null,
        requests: null,
        errors: ['Page metrics: no answer within 1000 ms'],
      },
      retake: { frames: ['frame-1.png', 'frame-2.png'], comparison: null },
    });

    for (const line of [
      'The captures could not be compared.',
      'Not read. Page metrics are read only in Chromium; an error reading them is listed under Not observed.',
      'Not tracked: requests are tracked only in Chromium while `flakiness.network.enabled` is on.',
      '## Not observed\n\n- Page metrics: no answer within 1000 ms',
    ]) {
      expect(markdown).toContain(line);
    }
    expect(markdown).not.toContain('## What to try');
  });
});

describe('resolveFailureDiagnosticsDir', () => {
  test('should put each story in a directory of its own under failures', () => {
    expect(
      resolveFailureDiagnosticsDir(
        '/project/__storycap_diagnostics__',
        ['storybook (chromium)', 'example--primary'],
        path.posix,
      ),
    ).toBe(
      '/project/__storycap_diagnostics__/failures/storybook (chromium)/example--primary',
    );
  });

  test.each([
    { segments: ['../../etc'], expected: '.._.._etc' },
    { segments: ['..'], expected: '__' },
    { segments: ['.'], expected: '_' },
    { segments: [''], expected: '_' },
    { segments: ['a/b\\c:d'], expected: 'a_b_c_d' },
    { segments: ['...'], expected: '___' },
    { segments: ['a. '], expected: 'a__' },
  ])(
    'should keep $segments inside the failures directory',
    ({ segments, expected }) => {
      expect(resolveFailureDiagnosticsDir('/d', segments, path.posix)).toBe(
        `/d/failures/${expected}`,
      );
    },
  );

  test.each(['...', '. .', 'a. ', '.. '])(
    'should not let Windows drop the trailing dots and spaces of %j',
    (segment) => {
      const dir = resolveFailureDiagnosticsDir(
        'C:\\d',
        ['p', segment],
        path.win32,
      );

      expect(path.win32.dirname(dir)).toBe('C:\\d\\failures\\p');
      expect(path.win32.basename(dir)).not.toMatch(/[. ]$/u);
    },
  );
});

describe('isFailureDiagnosticsFilename', () => {
  test.each([
    ['report.md', true],
    ['report.json', true],
    ['frame-1.png', true],
    ['frame-2.jpg', true],
    ['frame-2.webp', true],
    ['frame-3.png', false],
    ['../report.md', false],
    ['report.md.sh', false],
  ])('should accept %s: %s', (name, expected) => {
    expect(isFailureDiagnosticsFilename(name)).toBe(expected);
  });
});
