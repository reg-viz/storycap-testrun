import type { ScreenshotContext } from './context';
import type {
  FrameComparison,
  InspectPageRequest,
  ObservedAnimation,
  ObservedMutation,
} from './inspect-page';

/**
 * Subdirectory of the diagnostics directory that holds one directory per
 * story whose capture failed
 */
export const FAILURE_DIAGNOSTICS_DIRNAME = 'failures';

/**
 * How long the page is watched after a capture fails, in milliseconds
 */
export const FAILURE_OBSERVATION_DURATION = 1000;

/**
 * Name of the Markdown report in the directory of a failed story
 */
export const FAILURE_REPORT_FILENAME = 'report.md';

/**
 * What storycap saw while it watched the page after a capture failed
 */
export type FailureObservation = {
  /** How long the page was watched, in milliseconds */
  duration: number;
  /**
   * Whether the page answered when the observation started. A page that does
   * not is not watched, and its sections hold nothing.
   */
  answered: boolean;
  /**
   * The page metrics the wait for the page to settle watches, read at the
   * start and the end of the observation, or `null` outside Chromium
   */
  metrics: { name: string; before: number; after: number }[] | null;
  /** The most frequent changes to the DOM first */
  mutations: ObservedMutation[];
  /** Every change to the DOM, including those left out of `mutations` */
  mutationCount: number;
  /** Animations still running at the end of the observation */
  animations: ObservedAnimation[];
  /** Images and web fonts still loading at the end of the observation */
  loading: string[];
  /**
   * Requests in flight when the wait for the page to settle ended, or `null`
   * when requests were not tracked
   */
  requests: string[] | null;
  /** What could not be observed, and why */
  errors: string[];
};

/**
 * Everything recorded about one failed capture, as written to `report.json`
 */
export type FailureDiagnostics<Context extends ScreenshotContext> = {
  story: Context;
  error: { name: string; message: string };
  observation: FailureObservation;
  /**
   * For a capture whose retakes never matched: the files of the last two
   * captures, in the order they were taken, and where they differ
   */
  retake: { frames: string[]; comparison: FrameComparison | null } | null;
};

/**
 * A file of the diagnostics of one story
 */
export type FailureDiagnosticsFile = {
  name: string;
  content: string;
  encoding: 'utf8' | 'base64';
};

/**
 * What an adapter provides to diagnose a failed capture
 */
export type FailureDiagnosticsAdapter<
  Page,
  Context extends ScreenshotContext,
> = {
  /**
   * Removes the diagnostics an earlier run wrote for the story, and
   * resolves whether a failure of this capture is to be diagnosed. Called
   * as soon as `screenshot()` runs for the story, also for a story that
   * failed in its test and is not captured, and waited for before
   * `screenshot()` returns or throws.
   */
  prepare: (context: Context) => Promise<boolean>;

  /**
   * Runs `inspectPage` with `request` in the page
   */
  inspectPage: (page: Page, request: InspectPageRequest) => Promise<unknown>;

  /**
   * Reads the page metrics by name, or resolves `null` where they cannot be
   * read (outside Chromium)
   */
  readMetrics: (page: Page) => Promise<Record<string, number> | null>;

  /**
   * Returns the requests in flight when the last wait for the page to
   * settle ended, or `null` when requests were not tracked
   */
  getPendingRequests: () => string[] | null;

  /**
   * Returns an image a take resolved with as base64
   */
  encodeFrame: (data: any) => string;

  /**
   * Writes `files` to the diagnostics directory of the story and resolves
   * with the path of each, in the same order
   */
  write: (
    page: Page,
    context: Context,
    files: FailureDiagnosticsFile[],
  ) => Promise<string[]>;
};

/**
 * The parts of Node's `path` module that `resolveFailureDiagnosticsDir` uses
 */
type PathModule = {
  join: (...paths: string[]) => string;
  relative: (from: string, to: string) => string;
  isAbsolute: (path: string) => boolean;
  sep: string;
};

// Path separators, characters Windows rejects in a file name, and control
// characters.
const UNSAFE_SEGMENT_CHARACTERS = /[/\\<>:"|?*\p{Cc}]/gu;

// Trailing dots and spaces are replaced too, since Windows drops them from a
// path: `...` or `a. ` would otherwise name the parent directory or another
// story's.
const toSafeSegment = (value: string): string =>
  value
    .replace(UNSAFE_SEGMENT_CHARACTERS, '_')
    .replace(/[. ]+$/u, (tail) => '_'.repeat(tail.length))
    .padEnd(1, '_');

/**
 * Returns the directory of one story's failure diagnostics:
 * `<diagnosticsDir>/failures/<segment>/...`, with each segment made safe for
 * a file name, so that a story id from the page cannot reach outside
 * `diagnosticsDir`.
 */
export const resolveFailureDiagnosticsDir = (
  diagnosticsDir: string,
  segments: string[],
  path: PathModule,
): string => {
  const root = path.join(diagnosticsDir, FAILURE_DIAGNOSTICS_DIRNAME);
  const dir = path.join(root, ...segments.map(toSafeSegment));
  const relative = path.relative(root, dir);
  if (
    relative === '' ||
    relative.startsWith(`..${path.sep}`) ||
    relative === '..' ||
    path.isAbsolute(relative)
  ) {
    throw new Error(
      `The diagnostics of [${segments.join(', ')}] would fall outside ${JSON.stringify(root)}.`,
    );
  }
  return dir;
};

const FILENAME = /^(?:report\.(?:md|json)|frame-[12]\.(?:png|jpg|webp))$/;

/**
 * Whether `name` is the name of a file storycap writes for a failed capture
 */
export const isFailureDiagnosticsFilename = (name: string): boolean =>
  FILENAME.test(name);

const MAX_LISTED = 3;

const list = (items: string[]): string =>
  items.length > MAX_LISTED
    ? `${items.slice(0, MAX_LISTED).join(', ')} and ${items.length - MAX_LISTED} more`
    : items.join(', ');

const plural = (count: number, noun: string): string =>
  `${count} ${noun}${count === 1 ? '' : 's'}`;

const describeAnimation = ({
  type,
  name,
  target,
  iterations,
}: ObservedAnimation): string => {
  const what =
    type === 'CSSAnimation'
      ? `CSS animation ${JSON.stringify(name)}`
      : type === 'CSSTransition'
        ? `CSS transition of \`${name}\``
        : `animation${name === '' ? '' : ` ${JSON.stringify(name)}`}`;
  const on = target == null ? '' : ` on \`${target.selector}\``;
  return `${what}${on}${iterations === 'infinite' ? ' (infinite)' : ''}`;
};

const describeMutation = ({
  kind,
  target,
  node,
  attribute,
  count,
}: ObservedMutation): string => {
  switch (kind) {
    case 'added':
      return `${count} × \`${node}\` added to \`${target}\``;
    case 'removed':
      return `${count} × \`${node}\` removed from \`${target}\``;
    case 'attribute':
      return `\`${attribute}\` of \`${target}\` changed ${plural(count, 'time')}`;
    case 'text':
      return `text of \`${target}\` changed ${plural(count, 'time')}`;
  }
};

const describeRegion = ({
  x,
  y,
  width,
  height,
  elements,
}: FrameComparison['regions'][number]): string =>
  `${width}×${height} at (${x}, ${y})${elements[0] == null ? '' : ` on \`${elements[0].selector}\``}`;

const signed = (value: number): string =>
  value > 0 ? `+${value}` : String(value);

const changedMetrics = (
  metrics: NonNullable<FailureObservation['metrics']>,
): string[] =>
  metrics
    .filter(({ before, after }) => before !== after)
    .map(({ name, before, after }) => `${name} ${signed(after - before)}`);

/**
 * Returns the short summary of the diagnostics that the error of the failed
 * capture carries, ending with the path of the full report.
 */
export const summarizeFailureDiagnostics = <Context extends ScreenshotContext>(
  { observation, retake }: FailureDiagnostics<Context>,
  reportPath: string,
): string => {
  const parts: string[] = [];
  const comparison = retake?.comparison;
  if (comparison != null && comparison.regionCount > 0) {
    parts.push(
      `the last two captures differ in ${plural(comparison.regionCount, 'region')}: ${list(comparison.regions.map(describeRegion))}`,
    );
  }
  const { animations, mutations, mutationCount, metrics, loading, requests } =
    observation;
  if (animations.length > 0) {
    parts.push(
      `${plural(animations.length, 'running animation')}: ${list(animations.map(describeAnimation))}`,
    );
  }
  if (mutationCount > 0) {
    parts.push(
      `${plural(mutationCount, 'DOM change')}: ${list(mutations.map(describeMutation))}`,
    );
  }
  if (metrics != null) {
    const changed = changedMetrics(metrics);
    parts.push(
      changed.length > 0
        ? `page metrics kept changing: ${changed.join(', ')}`
        : 'page metrics did not change',
    );
  }
  if (loading.length > 0) {
    parts.push(`still loading: ${list(loading)}`);
  }
  if (requests != null && requests.length > 0) {
    parts.push(`requests in flight when the wait ended: ${list(requests)}`);
  }
  if (!observation.answered) {
    return `Diagnostics after the failure: the page did not answer, so it was not watched${parts.length > 0 ? `; ${parts.join('; ')}` : ''}. Full report: ${JSON.stringify(reportPath)}`;
  }
  if (parts.length === 0) {
    parts.push('nothing changed while it was watched');
  }
  return `Diagnostics from watching the page for ${observation.duration} ms after the failure: ${parts.join('; ')}. Full report: ${JSON.stringify(reportPath)}`;
};

const escapeCell = (value: string): string =>
  value.replaceAll('|', '\\|').replaceAll('\n', ' ');

const table = (header: string[], rows: string[][]): string[] => [
  `| ${header.join(' | ')} |`,
  `| ${header.map(() => '---').join(' | ')} |`,
  ...rows.map((row) => `| ${row.map(escapeCell).join(' | ')} |`),
];

const code = (value: string): string => `\`${value.replaceAll('`', "'")}\``;

const describeElementCell = (element: {
  selector: string;
  text?: string;
}): string =>
  element.text == null
    ? code(element.selector)
    : `${code(element.selector)} "${element.text}"`;

/**
 * Renders the full report of a failed capture as Markdown
 */
export const renderFailureDiagnosticsMarkdown = <
  Context extends ScreenshotContext,
>({
  story,
  error,
  observation,
  retake,
}: FailureDiagnostics<Context>): string => {
  const lines: string[] = [
    `# Why the capture of story ${JSON.stringify(story.name)} (${story.id}) failed`,
    '',
    `**${error.name}**: ${error.message}`,
    '',
    `${!observation.answered ? 'storycap did not watch the page after the failure, since it did not answer.' : `storycap watched the page for ${observation.duration} ms after the failure.`} \`report.json\` in this directory holds the same data.`,
  ];
  const hints: string[] = [];

  if (retake != null) {
    lines.push('', '## The last two captures', '');
    lines.push(
      retake.frames.map((frame) => `![${frame}](${frame})`).join(' '),
      '',
    );
    const comparison = retake.comparison;
    if (comparison == null) {
      lines.push('The captures could not be compared.');
    } else if (comparison.regionCount === 0) {
      lines.push(
        'The captures have the same pixels once decoded; they differ only in how the image file was encoded.',
      );
    } else {
      lines.push(
        `They differ in ${plural(comparison.regionCount, 'region')}${comparison.regionCount > comparison.regions.length ? `, the ${comparison.regions.length} largest listed` : ''}. Positions are in CSS pixels from the top left of the capture.`,
        '',
        ...table(
          ['Region', 'Elements there'],
          comparison.regions.map((region) => [
            `${region.width}×${region.height} at (${region.x}, ${region.y})`,
            region.elements.map(describeElementCell).join(', ') || '-',
          ]),
        ),
      );
      hints.push(
        'Make what the elements at the differing regions show the same in every capture (fixed data, a fixed date, no random values), or hide them with the `screenshot.mask` parameter.',
      );
    }
  }

  const { metrics } = observation;
  lines.push('', '## Page metrics', '');
  if (!observation.answered) {
    lines.push('Not observed: the page did not answer.');
  } else if (metrics == null) {
    lines.push(
      'Not read. Page metrics are read only in Chromium; an error reading them is listed under Not observed.',
    );
  } else {
    lines.push(
      'The metrics the wait for the page to settle watches, at the start and the end of the observation.',
      '',
      ...table(
        ['Metric', 'Start', 'End', 'Change'],
        metrics.map(({ name, before, after }) => [
          name,
          String(before),
          String(after),
          after === before ? '-' : signed(after - before),
        ]),
      ),
    );
  }

  lines.push('', '## Running animations', '');
  if (!observation.answered) {
    lines.push('Not observed: the page did not answer.');
  } else if (observation.animations.length === 0) {
    lines.push('None.');
  } else {
    lines.push(
      ...table(
        ['Type', 'Name', 'Target', 'Iterations'],
        observation.animations.map(({ type, name, target, iterations }) => [
          type,
          name === '' ? '-' : name,
          target == null ? '-' : describeElementCell(target),
          String(iterations),
        ]),
      ),
    );
    hints.push(
      'Stop the running animations in the story, or hide their targets with the `screenshot.mask` or `screenshot.remove` parameter. storycap ends CSS animations in the document at once, so the ones listed survived that: Web Animations, animations inside a shadow root, or ones set with an inline `!important` declaration.',
    );
  }

  lines.push('', `## DOM changes (${observation.mutationCount})`, '');
  if (!observation.answered) {
    lines.push('Not observed: the page did not answer.');
  } else if (observation.mutationCount === 0) {
    lines.push('None.');
  } else {
    lines.push(
      'Grouped by element and kind of change, the most frequent first (at most 50).',
      '',

      ...table(
        ['Change', 'Element', 'Count'],
        observation.mutations.map(
          ({ kind, target, node, attribute, count }) => [
            kind === 'added'
              ? `${code(node ?? '')} added`
              : kind === 'removed'
                ? `${code(node ?? '')} removed`
                : kind === 'attribute'
                  ? `${code(attribute ?? '')} changed`
                  : 'text changed',
            code(target),
            String(count),
          ],
        ),
      ),
    );
    hints.push(
      'Find what keeps changing the elements listed under DOM changes, such as a timer, a clock or polling, and make it stop in the story: mock it (a fixed date, fake timers), wait for its final state in the play function, or hide the element with the `screenshot.mask` parameter.',
    );
  }

  const { loading, requests } = observation;
  lines.push('', '## Images and fonts still loading', '');
  lines.push(
    ...(!observation.answered
      ? ['Not observed: the page did not answer.']
      : loading.length === 0
        ? ['None.']
        : loading.map((url) => `- ${url}`)),
  );
  lines.push('', '## Requests in flight when the wait ended', '');
  if (requests == null) {
    lines.push(
      'Not tracked: requests are tracked only in Chromium while `flakiness.network.enabled` is on.',
    );
  } else {
    lines.push(
      ...(requests.length === 0
        ? ['None.']
        : requests.map((url) => `- ${url}`)),
    );
  }
  if (loading.length > 0 || (requests != null && requests.length > 0)) {
    hints.push(
      'Serve a response for each URL listed under images, fonts and requests, or fix the URL in the story; mock a request that should not reach the network.',
    );
  }

  if (observation.errors.length > 0) {
    lines.push('', '## Not observed', '');
    lines.push(...observation.errors.map((message) => `- ${message}`));
  }

  if (hints.length > 0) {
    lines.push('', '## What to try', '', ...hints.map((hint) => `- ${hint}`));
  }

  return `${lines.join('\n')}\n`;
};
