import type { ScreenshotContext } from './context';
import { resolveDiagnosticsSubdir } from './failure-diagnostics';

/**
 * Subdirectory of the diagnostics directory that holds one record per
 * captured story
 */
export const CAPTURE_RECORDS_DIRNAME = 'records';

/**
 * The state of the page right after a capture, as `inspectCapturePage`
 * returns it. Times are `performance.now()` values of the page.
 */
export type CapturePageState = {
  /** `location.origin` of the page */
  origin: string;
  /** `performance.now()` when the page was read */
  now: number;
  /** The `<img>` elements in document order */
  images: {
    url: string;
    complete: boolean;
    width: number;
    height: number;
  }[];
  /** The web fonts of the document (`document.fonts`) */
  fonts: { family: string; style: string; weight: string; status: string }[];
  /**
   * The resources the page finished loading since the previous record on the
   * page (Resource Timing), scripts left out
   */
  resources: {
    url: string;
    initiator: string;
    status: number;
    start: number;
    end: number;
  }[];
  /**
   * Whether the Resource Timing buffer filled up since the previous record,
   * so that `resources` misses some
   */
  resourcesCut: boolean;
  /**
   * Lines of the visible text of the body, empty lines left out: the first
   * 1000, each cut at 500 characters
   */
  text: string[];
  /** Every line of the text, including those left out of `text` */
  textLineCount: number;
};

/**
 * Raises the page's Resource Timing buffer from its default of 250 entries,
 * past which the browser drops entries in the order they finish, so that a
 * story loading hundreds of images does not list a different part of them on
 * every run; from then on, it also notes when the buffer fills up anyway.
 * Runs in the page and must be self-contained, like `inspectCapturePage`;
 * call it before the first `inspectCapturePage` of a page. Later calls on the
 * same page do nothing.
 */
export const extendResourceTimingBuffer = (): void => {
  const state = globalThis as typeof globalThis & {
    __storycapResourceTimingCut?: boolean;
  };
  if (state.__storycapResourceTimingCut != null) {
    return;
  }
  // 250 is the default size, so the buffer may have dropped entries already.
  state.__storycapResourceTimingCut =
    performance.getEntriesByType('resource').length >= 250;
  performance.addEventListener('resourcetimingbufferfull', () => {
    state.__storycapResourceTimingCut = true;
  });
  performance.setResourceTimingBufferSize(10_000);
};

/**
 * Reads the page right after a capture for its record. The node package
 * passes its source to Playwright's `page.evaluate`, so it must not use
 * anything defined outside its own body, imports and module constants
 * included.
 *
 * It clears the page's Resource Timing entries after reading them, so that
 * the next record on the page lists only what loaded after this one, and the
 * buffer does not fill up with earlier stories.
 */
export const inspectCapturePage = (): CapturePageState => {
  const state = globalThis as typeof globalThis & {
    __storycapResourceTimingCut?: boolean;
  };
  const maxLines = 1000;
  const maxLineLength = 500;
  const lines = (document.body?.innerText ?? '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '');
  const resources = performance
    .getEntriesByType('resource')
    .filter(
      (entry): entry is PerformanceResourceTiming =>
        entry instanceof PerformanceResourceTiming &&
        entry.initiatorType !== 'script',
    )
    .map((entry) => ({
      url: entry.name,
      initiator: entry.initiatorType,
      // Missing before Chromium 109, and 0 for a cross-origin response
      // without `Timing-Allow-Origin`.
      status:
        (entry as PerformanceResourceTiming & { responseStatus?: number })
          .responseStatus ?? 0,
      start: entry.startTime,
      end: entry.responseEnd,
    }));
  const resourcesCut = state.__storycapResourceTimingCut === true;
  performance.clearResourceTimings();
  if (resourcesCut) {
    state.__storycapResourceTimingCut = false;
  }
  return {
    origin: location.origin,
    now: performance.now(),
    images: Array.from(document.images)
      .filter((image) => (image.currentSrc || image.src) !== '')
      .map((image) => ({
        url: image.currentSrc || image.src,
        complete: image.complete,
        width: image.naturalWidth,
        height: image.naturalHeight,
      })),
    fonts: Array.from(document.fonts).map((font) => ({
      family: font.family.replace(/^["']|["']$/g, ''),
      style: font.style,
      weight: font.weight,
      status: font.status,
    })),
    resources,
    resourcesCut,
    text: lines
      .slice(0, maxLines)
      .map((line) =>
        line.length > maxLineLength ? `${line.slice(0, maxLineLength)}…` : line,
      ),
    textLineCount: lines.length,
  };
};

/**
 * What a record says became of the story
 *
 * - `captured`: its screenshot was written
 * - `failed`: `screenshot()` threw
 * - `skipped`: the `skip` parameter is set
 * - `testFailed`: its test failed before the capture, so it was not captured
 *   (see the `captureFailed` option)
 */
export type CaptureRecordStatus =
  | 'captured'
  | 'failed'
  | 'skipped'
  | 'testFailed';

/**
 * What a recorded request was, from how the page requested it and its URL
 */
export type CaptureRecordRequestKind =
  | 'image'
  | 'font'
  | 'stylesheet'
  | 'fetch'
  | 'other';

/**
 * The record of one capture, as written to `<dir>/records/`. Every value that
 * changes between two runs of the same code, such as a duration or a time,
 * is in `run`, so the rest of two records is the same unless the story
 * rendered differently.
 */
export type CaptureRecord<Context extends ScreenshotContext> = {
  story: Context;
  status: CaptureRecordStatus;
  /** The name of the error `screenshot()` threw, such as `StabilityTimeoutError` */
  error: string | null;
  /**
   * The screenshots taken: two for a page that matched at the first retake,
   * one with retakes off, more for each retake that did not match
   */
  captures: number;
  /**
   * The page right after the capture (after the failure, for a story that
   * failed), or `null` when it was not read: the story was skipped, the test
   * runner gave up on the capture, or the page did not answer
   */
  page: {
    images: {
      url: string;
      state: 'loaded' | 'loading' | 'broken';
      width: number;
      height: number;
    }[];
    fonts: {
      family: string;
      style: string;
      weight: string;
      status: string;
    }[];
    /**
     * Requests other than scripts the page finished since the previous
     * record on the page, and those still in flight when the wait for the
     * page to settle ended (`status` 0), by URL
     */
    requests: {
      url: string;
      kind: CaptureRecordRequestKind;
      state: 'finished' | 'inFlight';
      status: number;
    }[];
    /**
     * Whether the browser's Resource Timing buffer filled up, so that
     * `requests` misses some finished ones, which may differ between runs
     */
    requestsCut: boolean;
    /**
     * Lines of the visible text, whitespace collapsed and empty lines left
     * out: the first 1000, each cut at 500 characters
     */
    text: string[];
    /** Every line of the text, including those left out of `text` */
    textLineCount: number;
  } | null;
  /** What changes between two runs of the same code */
  run: {
    startedAt: string;
    /** From the call of `screenshot()` to the record, in milliseconds */
    duration: number;
    /**
     * Milliseconds spent in each wait, or `null` for one that did not run:
     * `stable` for the page to settle (page load, requests, page metrics),
     * `delay` for the `delay` parameter, `loadingResources` for the images
     * and fonts still loading after it, `captures` from the start of the first
     * screenshot to the end of the last, retakes included
     */
    waits: {
      stable: number | null;
      delay: number | null;
      loadingResources: number | null;
      captures: number | null;
    };
    /**
     * When each finished request of `page.requests` started, in milliseconds
     * from the call of `screenshot()` (negative when it started before, while
     * the story rendered), and how long it took
     */
    requests: { url: string; start: number; duration: number }[];
    /** The message of the error `screenshot()` threw */
    error: string | null;
  };
};

/**
 * What an adapter provides to write capture records
 */
export type CaptureRecordsAdapter<Page, Context extends ScreenshotContext> = {
  /**
   * Resolves whether a record is written for this capture, from the
   * `diagnostics.records` option and `RECORDS_ENVIRONMENT_VARIABLE` in the
   * test runner's process. With records on, it first removes the story's
   * earlier record, so that a capture that never reaches `write` (a test
   * timeout, a failed write) leaves no record of an earlier run as this
   * run's; the browser package calls it as well where a story fails outside
   * `createScreenshotFunction`.
   */
  prepare: (context: Context) => Promise<boolean>;

  /**
   * Runs `inspectCapturePage` in the page
   */
  inspectPage: (page: Page) => Promise<CapturePageState>;

  /**
   * Returns the requests in flight when the last wait for the page to
   * settle ended, or `null` when requests were not tracked
   */
  getPendingRequests: () => string[] | null;

  /**
   * Writes the record of the story, replacing one an earlier run wrote, and
   * resolves with its path
   */
  write: (page: Page, context: Context, content: string) => Promise<string>;
};

const IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp)$/i;
const FONT_EXTENSION = /\.(?:woff2?|ttf|otf|eot)$/i;
// A script that a module import loads has the initiator `other`, not `script`.
const SCRIPT_EXTENSION = /\.(?:[cm]?js|jsx|tsx?)$/i;

const pathnameOf = (url: string): string => {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};

const kindOf = (url: string, initiator: string): CaptureRecordRequestKind => {
  const pathname = pathnameOf(url);
  if (FONT_EXTENSION.test(pathname)) {
    return 'font';
  }
  if (
    initiator === 'img' ||
    initiator === 'image' ||
    IMAGE_EXTENSION.test(pathname)
  ) {
    return 'image';
  }
  if (pathname.endsWith('.css')) {
    return 'stylesheet';
  }
  if (initiator === 'fetch' || initiator === 'xmlhttprequest') {
    return 'fetch';
  }
  return 'other';
};

// A part without a value (`?t1733600000`, `?dG9rZW4=`) is dropped whole
// rather than kept when it looks like a name: a cache buster or a token looks
// like one too. A name before `=` that does not look like one goes as well.
const QUERY_NAME = /^[A-Za-z_][\w.\-[\]]{0,63}$/;

/**
 * Keeps the names of the query parameters and drops their values, the
 * fragment and any user name and password: records are uploaded as CI
 * artifacts, and a value may be a key or a signature (`?api_key=`,
 * `X-Amz-Signature=`) or a cache buster that differs on every run.
 */
const withoutQueryValues = (url: string): string => {
  const hash = url.indexOf('#');
  const withoutHash = (hash < 0 ? url : url.slice(0, hash)).replace(
    /^([a-z][a-z\d+.-]*:\/\/)[^/?#]*@/i,
    '$1',
  );
  const question = withoutHash.indexOf('?');
  if (question < 0) {
    return withoutHash;
  }
  const names = withoutHash
    .slice(question + 1)
    .split('&')
    .filter((part) => part !== '')
    .map((part) => {
      const equals = part.indexOf('=');
      // Base64 padding (`?YWJjZA==`) is no value either.
      const name =
        equals < 0 || /^=*$/.test(part.slice(equals))
          ? ''
          : part.slice(0, equals);
      return QUERY_NAME.test(name) ? `${name}=…` : '…';
    });
  return `${withoutHash.slice(0, question)}?${names.join('&')}`;
};

/**
 * Shortens a URL to what stays the same between runs and holds no secret:
 * query values go (see `withoutQueryValues`); a URL of the page's own origin
 * loses the origin, whose port may differ between runs; a data URL keeps its
 * type and length; an object URL, random in every run, keeps only its scheme.
 */
export const normalizeUrl = (url: string, origin: string): string => {
  if (url.startsWith('data:')) {
    const comma = url.indexOf(',');
    return `${url.slice(0, comma < 0 ? 40 : comma + 1)}… (${url.length} characters)`;
  }
  if (url.startsWith('blob:')) {
    return 'blob:';
  }
  const kept = withoutQueryValues(url);
  return kept.startsWith(`${origin}/`) ? kept.slice(origin.length) : kept;
};

// A URL as error messages quote it: up to whitespace or a double quote, less
// the punctuation or closing quote it ends with. Brackets and single quotes
// do not end it, since browsers leave them unencoded (`?page[size]=`,
// `O'Brien.jpg`), and a query value after them must still be dropped.
const URL_IN_TEXT = /\b[a-z][a-z\d+.-]*:\/\/[^\s"<>]+/gi;

/**
 * Drops query values and credentials from the URLs a message quotes, such as
 * the images still loading that a `StabilityTimeoutError` lists
 */
const withoutUrlSecrets = (text: string): string =>
  text.replace(URL_IN_TEXT, (url) => {
    const tail = /[,.;:)\]'`]+$/.exec(url)?.[0] ?? '';
    return withoutQueryValues(url.slice(0, url.length - tail.length)) + tail;
  });

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * What became of an `<img>` element: still loading, loaded, or broken (done
 * without an image to show)
 */
export const imageState = (
  image: CapturePageState['images'][number],
): 'loaded' | 'loading' | 'broken' =>
  !image.complete ? 'loading' : image.width === 0 ? 'broken' : 'loaded';

/**
 * Builds the record of one capture from what was collected while it ran
 */
export const buildCaptureRecord = <Context extends ScreenshotContext>({
  story,
  status,
  error,
  captures,
  page,
  pendingRequests,
  startedAt,
  duration,
  pageReadAt,
  waits,
}: {
  story: Context;
  status: CaptureRecordStatus;
  error: unknown;
  captures: number;
  page: CapturePageState | null;
  pendingRequests: string[] | null;
  /** When `screenshot()` was called, as a time since the epoch */
  startedAt: number;
  duration: number;
  /** When the page was read, in milliseconds from the call of `screenshot()` */
  pageReadAt: number;
  waits: CaptureRecord<Context>['run']['waits'];
}): CaptureRecord<Context> => {
  const round = (value: number) => Math.round(value);
  let recordedPage: CaptureRecord<Context>['page'] = null;
  const requestTimes: CaptureRecord<Context>['run']['requests'] = [];
  if (page != null) {
    const url = (value: string) => normalizeUrl(value, page.origin);
    const finished = page.resources
      .filter((resource) => !SCRIPT_EXTENSION.test(pathnameOf(resource.url)))
      .map((resource) => ({
        url: url(resource.url),
        kind: kindOf(resource.url, resource.initiator),
        status: resource.status,
        start: round(pageReadAt - (page.now - resource.start)),
        duration: round(resource.end - resource.start),
      }))
      .sort(
        (a, b) =>
          compare(a.url, b.url) || compare(a.kind, b.kind) || a.start - b.start,
      );
    // A request still in flight when the wait ended may have finished by the
    // time the page was read; it is then listed once, as finished.
    const unmatched = new Map<string, number>();
    for (const request of finished) {
      unmatched.set(request.url, (unmatched.get(request.url) ?? 0) + 1);
    }
    const inFlight = (pendingRequests ?? [])
      .filter((request) => !SCRIPT_EXTENSION.test(pathnameOf(request)))
      .map((request) => ({ raw: request, normalized: url(request) }))
      .filter(({ normalized }) => {
        const count = unmatched.get(normalized) ?? 0;
        if (count > 0) {
          unmatched.set(normalized, count - 1);
          return false;
        }
        return true;
      });
    recordedPage = {
      images: page.images.map((image) => ({
        url: url(image.url),
        state: imageState(image),
        width: image.width,
        height: image.height,
      })),
      fonts: page.fonts
        .map(({ family, style, weight, status: fontStatus }) => ({
          family,
          style,
          weight,
          status: fontStatus,
        }))
        .sort(
          (a, b) =>
            compare(a.family, b.family) ||
            compare(a.style, b.style) ||
            compare(a.weight, b.weight) ||
            compare(a.status, b.status),
        ),
      requests: [
        ...finished.map(
          (request) =>
            ({
              url: request.url,
              kind: request.kind,
              state: 'finished',
              status: request.status,
            }) as const,
        ),
        ...inFlight.map(
          ({ raw, normalized }) =>
            ({
              url: normalized,
              kind: kindOf(raw, ''),
              state: 'inFlight',
              status: 0,
            }) as const,
        ),
      ].sort(
        (a, b) =>
          compare(a.url, b.url) ||
          compare(a.kind, b.kind) ||
          compare(a.state, b.state),
      ),
      requestsCut: page.resourcesCut,
      text: page.text,
      textLineCount: page.textLineCount,
    };
    requestTimes.push(
      ...finished.map(({ url: requestUrl, start, duration: took }) => ({
        url: requestUrl,
        start,
        duration: took,
      })),
    );
  }
  return {
    story,
    status,
    error: error == null ? null : error instanceof Error ? error.name : 'Error',
    captures,
    page: recordedPage,
    run: {
      startedAt: new Date(startedAt).toISOString(),
      duration: round(duration),
      waits: {
        stable: waits.stable == null ? null : round(waits.stable),
        delay: waits.delay == null ? null : round(waits.delay),
        loadingResources:
          waits.loadingResources == null ? null : round(waits.loadingResources),
        captures: waits.captures == null ? null : round(waits.captures),
      },
      requests: requestTimes,
      error:
        error == null
          ? null
          : withoutUrlSecrets(
              error instanceof Error ? error.message : String(error as unknown),
            ),
    },
  };
};

/**
 * Returns a record as written to its file: indented JSON, one value per line,
 * so that `diff` over two records lines up
 */
export const stringifyCaptureRecord = <Context extends ScreenshotContext>(
  record: CaptureRecord<Context>,
): string => `${JSON.stringify(record, null, 2)}\n`;

// How long a page may take to answer when it is read for a record, so that a
// page whose main thread never yields does not hold the story until the test
// runner's timeout.
const PAGE_ANSWER_TIMEOUT = 1000;

/**
 * Collects the record of one capture while it runs, and writes it. Every
 * method does nothing when records are off.
 */
export type CaptureRecorder = {
  /** Records the time spent in a wait that started at `startedAt` */
  time: (
    wait: 'stable' | 'delay' | 'loadingResources',
    startedAt: number,
  ) => void;
  /** Counts a screenshot whose take started at `startedAt` and ended now */
  countCapture: (startedAt: number) => void;
  /**
   * Reads the page for the record, once; later calls do nothing. Nothing is
   * read once `signal` aborted.
   */
  readPage: () => Promise<void>;
  /**
   * Writes the record. A story that threw is `failed`; one that did not is
   * `captured` once a screenshot was taken, and `skipped` before. An error
   * is logged, never thrown, so that it does not fail the story. The page is
   * read first if it was not read yet.
   */
  write: (outcome: {
    status?: 'testFailed';
    error?: unknown;
    failed?: boolean;
  }) => Promise<void>;
};

/**
 * Creates the recorder of one capture. Times are `performance.now()` values,
 * which a story that freezes `Date` does not stop.
 */
export const createCaptureRecorder = <Page, Context extends ScreenshotContext>({
  records,
  page,
  story,
  calledAt,
  deadline,
  signal,
  describe,
}: {
  records: CaptureRecordsAdapter<Page, Context> | undefined;
  page: Page;
  story: Context;
  /** When `screenshot()` was called, as `performance.now()` */
  calledAt: number;
  /**
   * By when the page must have answered, as `performance.now()`, so that
   * reading it does not let the test runner's timeout replace the story's
   * error; `Infinity` when the runner sets no timeout
   */
  deadline: number;
  /**
   * Aborts once the test runner gave up on this call, after which the next
   * story may already be rendering in the page; `undefined` when there is
   * none, or it had aborted before the call
   */
  signal: AbortSignal | undefined;
  /** Names the story in a logged error */
  describe: string;
}): CaptureRecorder => {
  if (records == null) {
    return {
      time: () => {},
      countCapture: () => {},
      readPage: async () => {},
      write: async () => {},
    };
  }
  const enabled = records.prepare(story).catch((error: unknown) => {
    console.error(
      `Failed to prepare the capture record of ${describe}:`,
      error,
    );
    return false;
  });
  const waits: CaptureRecord<Context>['run']['waits'] = {
    stable: null,
    delay: null,
    loadingResources: null,
    captures: null,
  };
  let captures = 0;
  let firstCaptureAt: number | null = null;
  let state: CapturePageState | null = null;
  let pageReadAt = 0;
  let reading: Promise<void> | undefined;

  const readPage = (): Promise<void> => {
    reading ??= (async () => {
      if (!(await enabled) || signal?.aborted === true) {
        return;
      }
      const timeout = Math.min(
        PAGE_ANSWER_TIMEOUT,
        Math.floor(deadline - performance.now()),
      );
      if (timeout <= 0) {
        console.error(
          `Did not read the page of ${describe} for its capture record: too little of the test runner's timeout was left.`,
        );
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        state = await Promise.race([
          records.inspectPage(page),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              reject(new Error(`the page did not answer in ${timeout} ms`));
            }, timeout);
          }),
        ]);
        pageReadAt = performance.now() - calledAt;
      } catch (error) {
        console.error(
          `Failed to read the page of ${describe} for its capture record:`,
          error,
        );
      } finally {
        clearTimeout(timer);
      }
    })();
    return reading;
  };

  return {
    time: (wait, startedAt) => {
      waits[wait] = performance.now() - startedAt;
    },
    countCapture: (startedAt) => {
      captures += 1;
      firstCaptureAt ??= startedAt;
      waits.captures = performance.now() - firstCaptureAt;
    },
    readPage,
    write: async ({ status, error, failed = false }) => {
      if (!(await enabled)) {
        return;
      }
      const resolvedStatus: CaptureRecordStatus =
        status ?? (failed ? 'failed' : captures > 0 ? 'captured' : 'skipped');
      if (resolvedStatus !== 'skipped') {
        await readPage();
      }
      try {
        const record = buildCaptureRecord({
          story,
          status: resolvedStatus,
          error: failed ? error : null,
          captures,
          page: state,
          pendingRequests: records.getPendingRequests(),
          startedAt: performance.timeOrigin + calledAt,
          duration: performance.now() - calledAt,
          pageReadAt,
          waits,
        });
        await records.write(page, story, stringifyCaptureRecord(record));
      } catch (writeError) {
        console.error(
          `Failed to write the capture record of ${describe}:`,
          writeError,
        );
      }
    },
  };
};

/**
 * Returns the file of one story's record,
 * `<diagnosticsDir>/records/<segment>/.../<last segment>.json`, with each
 * segment made safe for a file name, so that a story id from the page cannot
 * reach outside `<diagnosticsDir>/records`.
 */
export const resolveCaptureRecordPath = (
  diagnosticsDir: string,
  segments: string[],
  path: Parameters<typeof resolveDiagnosticsSubdir>[3],
): string => {
  const parents = segments.slice(0, -1);
  // Windows opens a device for `COM1.json` or `NUL.json`, so a story id from
  // the page could otherwise write to one instead of a file.
  const last = (segments.at(-1) ?? '').replace(
    /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(?= *(?:\.|$))/i,
    '$1_',
  );
  return resolveDiagnosticsSubdir(
    diagnosticsDir,
    CAPTURE_RECORDS_DIRNAME,
    [...parents, `${last}.json`],
    path,
  );
};
