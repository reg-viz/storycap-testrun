import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Reporter } from 'vitest/node';
import storycap, { WARNINGS_FILENAME } from './index';

type Viewport = { width: number; height: number };
type Styles = { iframe: string; wrapper: string };

const getCommands = (options?: Parameters<typeof storycap>[0]) => {
  const plugin = storycap(options) as any;
  return plugin.config().test.browser.commands;
};

// configureVitest registers the diagnostics dir for every later run in this
// file, so tests that do not read the warnings list keep it out of the
// repository.
const unusedDiagnostics = {
  dir: path.join(os.tmpdir(), 'storycap-test-unused-diagnostics'),
};
const stubVitest = (overrides: object = {}) => ({
  onTestsRerun: () => {},
  onClose: () => {},
  config: { reporters: [] },
  ...overrides,
});

// The paths written in a run are shared by every plugin instance, as they are
// across projects, so each test starts a run of its own the way a rerun does.
const startNewRun = () => {
  const onTestsRerun = vi.fn<(callback: () => void) => void>();
  (storycap({ diagnostics: unusedDiagnostics }) as any).configureVitest({
    vitest: stubVitest({ onTestsRerun }),
  });
  onTestsRerun.mock.calls[0]![0]();
};

// What `readLoadingInView` evaluates: the images and fonts still loading
// where the window is
const isLoadingRead = (fn: unknown): boolean => String(fn).includes('.fonts');

const createMockContext = (initialViewport: Viewport | null) => {
  let current = initialViewport;
  const page = {
    viewportSize: vi.fn<() => Viewport | null>(() => current),
    setViewportSize: vi.fn<(viewport: Viewport) => Promise<void>>(
      async (viewport: Viewport) => {
        current = viewport;
      },
    ),
    evaluate: vi.fn<(fn: unknown, arg?: unknown) => Promise<Styles>>(
      async () => ({
        iframe: 'iframe-style',
        wrapper: 'wrapper-style',
      }),
    ),
  };
  return { page } as any;
};

describe('__storycap_prepareViewport', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('resizes to the plugin viewport when it differs from the page', async () => {
    const commands = getCommands({
      viewport: { width: 1366, height: 600 },
    });
    const context = createMockContext({ width: 1280, height: 720 });

    await commands.__storycap_prepareViewport(context, {});

    expect(context.page.setViewportSize).toHaveBeenCalledWith({
      width: 1366,
      height: 600,
    });
  });

  test('per-story override wins over the plugin viewport', async () => {
    const commands = getCommands({
      viewport: { width: 1366, height: 600 },
    });
    const context = createMockContext({ width: 1366, height: 600 });

    await commands.__storycap_prepareViewport(context, {
      viewport: {
        width: 375,
        height: 800,
      },
    });

    expect(context.page.setViewportSize).toHaveBeenCalledWith({
      width: 375,
      height: 800,
    });
  });

  test('partial override keeps the other dimension from the plugin viewport', async () => {
    const commands = getCommands({
      viewport: { width: 1366, height: 600 },
    });
    const context = createMockContext({ width: 1366, height: 600 });

    await commands.__storycap_prepareViewport(context, {
      viewport: { height: 800 },
    });

    expect(context.page.setViewportSize).toHaveBeenCalledWith({
      width: 1366,
      height: 800,
    });
  });

  test('partial override falls back to the page viewport without a plugin viewport', async () => {
    const commands = getCommands();
    const context = createMockContext({ width: 1280, height: 720 });

    await commands.__storycap_prepareViewport(context, {
      viewport: { height: 800 },
    });

    expect(context.page.setViewportSize).toHaveBeenCalledWith({
      width: 1280,
      height: 800,
    });
  });

  test('does not resize when the override matches the current viewport', async () => {
    const commands = getCommands({
      viewport: { width: 1366, height: 600 },
    });
    const context = createMockContext({ width: 1366, height: 600 });

    await commands.__storycap_prepareViewport(context, {
      viewport: { height: 600 },
    });

    expect(context.page.setViewportSize).not.toHaveBeenCalled();
  });

  describe('with the storybookViewport option', () => {
    const storybookViewport = { width: 320, height: 568 };

    test("Storybook's viewport wins over the plugin viewport", async () => {
      const commands = getCommands({
        viewport: { width: 1280, height: 720 },
        storybookViewport: true,
      });
      const context = createMockContext({ width: 1280, height: 720 });

      await commands.__storycap_prepareViewport(context, { storybookViewport });

      expect(context.page.setViewportSize).toHaveBeenCalledWith(
        storybookViewport,
      );
      expect(context.page.evaluate).toHaveBeenCalledWith(expect.any(Function), {
        w: 320,
        h: 568,
      });
    });

    test("a partial per-story override wins over Storybook's viewport", async () => {
      const commands = getCommands({
        viewport: { width: 1280, height: 720 },
        storybookViewport: true,
      });
      const context = createMockContext({ width: 1280, height: 720 });

      await commands.__storycap_prepareViewport(context, {
        viewport: { width: 500 },
        storybookViewport,
      });

      expect(context.page.setViewportSize).toHaveBeenCalledWith({
        width: 500,
        height: 568,
      });
    });

    test('a story without a Storybook viewport uses the plugin viewport', async () => {
      const commands = getCommands({
        viewport: { width: 1366, height: 600 },
        storybookViewport: true,
      });
      const context = createMockContext({ width: 1280, height: 720 });

      await commands.__storycap_prepareViewport(context, {
        viewport: null,
        storybookViewport: null,
      });

      expect(context.page.setViewportSize).toHaveBeenCalledWith({
        width: 1366,
        height: 600,
      });
    });

    test('resizes a context without a viewport of its own', async () => {
      const commands = getCommands({ storybookViewport: true });
      const context = createMockContext(null);

      await commands.__storycap_prepareViewport(context, { storybookViewport });

      expect(context.page.setViewportSize).toHaveBeenCalledWith(
        storybookViewport,
      );
    });

    test('restoreViewport undoes the resize', async () => {
      const commands = getCommands({
        viewport: { width: 1280, height: 720 },
        storybookViewport: true,
      });
      const context = createMockContext({ width: 1280, height: 720 });

      await commands.__storycap_prepareViewport(context, { storybookViewport });
      await commands.__storycap_restoreViewport(context);

      expect(context.page.setViewportSize).toHaveBeenLastCalledWith({
        width: 1280,
        height: 720,
      });
    });
  });

  test("ignores Storybook's viewport without the storybookViewport option", async () => {
    const commands = getCommands({
      viewport: { width: 1280, height: 720 },
    });
    const context = createMockContext({ width: 1280, height: 720 });

    await commands.__storycap_prepareViewport(context, {
      storybookViewport: { width: 320, height: 568 },
    });

    expect(context.page.setViewportSize).not.toHaveBeenCalled();
    expect(context.page.evaluate).toHaveBeenCalledWith(expect.any(Function), {
      w: 1280,
      h: 720,
    });
  });

  test('a rejected resize does not leak into the next capture on the page', async () => {
    const commands = getCommands();
    const context = createMockContext({ width: 1280, height: 720 });
    let browserViewport: Viewport = { width: 1280, height: 720 };
    let recordedViewport: Viewport = browserViewport;
    // Mirrors Playwright's client: the size is recorded before the browser
    // rejects it, and the browser itself stays at the previous size.
    context.page.viewportSize.mockImplementation(() => recordedViewport);
    context.page.setViewportSize.mockImplementation(
      async (viewport: Viewport) => {
        recordedViewport = viewport;
        if (viewport.width < 1 || viewport.height < 1) {
          throw new Error('Screen width and height values must be positive');
        }
        browserViewport = viewport;
      },
    );

    await expect(
      commands.__storycap_prepareViewport(context, {
        viewport: { width: -100 },
      }),
    ).rejects.toThrow('Screen width and height values must be positive');
    await commands.__storycap_restoreViewport(context);

    expect(context.page.viewportSize()).toEqual({ width: 1280, height: 720 });

    await commands.__storycap_prepareViewport(context, {
      viewport: { width: 400 },
    });
    await commands.__storycap_restoreViewport(context);

    expect(context.page.setViewportSize).toHaveBeenLastCalledWith({
      width: 1280,
      height: 720,
    });
    expect(browserViewport).toEqual({ width: 1280, height: 720 });
  });

  test('a failed resync keeps the original resize error', async () => {
    const commands = getCommands();
    const context = createMockContext({ width: 1280, height: 720 });
    context.page.setViewportSize
      .mockRejectedValueOnce(new Error('rejected size'))
      .mockRejectedValueOnce(new Error('page closed'));

    await expect(
      commands.__storycap_prepareViewport(context, {
        viewport: { width: -100 },
      }),
    ).rejects.toThrow('rejected size');
  });

  test('restoreViewport undoes an override resize', async () => {
    const commands = getCommands({
      viewport: { width: 1366, height: 600 },
    });
    const context = createMockContext({ width: 1366, height: 600 });

    await commands.__storycap_prepareViewport(context, {
      viewport: { height: 800 },
    });
    await commands.__storycap_restoreViewport(context);

    expect(context.page.setViewportSize).toHaveBeenLastCalledWith({
      width: 1366,
      height: 600,
    });
  });

  test('leaves the iframe alone when it already matches the resolved viewport', async () => {
    const commands = getCommands({
      viewport: { width: 1366, height: 600 },
    });
    const context = createMockContext({ width: 1366, height: 600 });

    await commands.__storycap_prepareViewport(context, {});

    // Rewriting the iframe inline style re-rasterizes its content and changes
    // image resampling, so an iframe that already has the capture size is not touched.
    const [fn, args] = context.page.evaluate.mock.calls[0];
    const wrapper = { style: { cssText: 'wrapper-original' } };
    const iframe = {
      style: { cssText: 'iframe-original' },
      parentElement: wrapper,
      offsetWidth: 1366,
      offsetHeight: 600,
    };
    vi.stubGlobal('document', {
      querySelector: vi.fn<() => typeof iframe>(() => iframe),
    });
    try {
      expect(fn(args)).toEqual({ iframe: null, wrapper: 'wrapper-original' });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(iframe.style.cssText).toBe('iframe-original');
    expect(wrapper.style.cssText).toBe(
      'width: 1366px; height: 600px; transform: none; transform-origin: left top;',
    );
  });

  test('sizes the iframe and its wrapper to the resolved viewport', async () => {
    const commands = getCommands({
      viewport: { width: 1366, height: 600 },
    });
    const context = createMockContext({ width: 1366, height: 600 });

    await commands.__storycap_prepareViewport(context, {
      viewport: { height: 800 },
    });

    expect(context.page.evaluate).toHaveBeenCalledWith(expect.any(Function), {
      w: 1366,
      h: 800,
    });

    // Vitest 5 sizes the iframe itself via CSS variables, Vitest 4 sizes the
    // wrapper, so the in-page function has to set both and report both originals
    // when the iframe still does not match the capture size.
    const [fn, args] = context.page.evaluate.mock.calls[0];
    const wrapper = { style: { cssText: 'wrapper-original' } };
    const iframe = {
      style: { cssText: 'iframe-original' },
      parentElement: wrapper,
      offsetWidth: 1366,
      offsetHeight: 600,
    };
    vi.stubGlobal('document', {
      querySelector: vi.fn<() => typeof iframe>(() => iframe),
    });
    try {
      expect(fn(args)).toEqual({
        iframe: 'iframe-original',
        wrapper: 'wrapper-original',
      });
    } finally {
      vi.unstubAllGlobals();
    }
    const size =
      'width: 1366px; height: 800px; transform: none; transform-origin: left top;';
    expect(iframe.style.cssText).toBe(size);
    expect(wrapper.style.cssText).toBe(size);
  });

  test('restoreViewport puts the original iframe and wrapper styles back', async () => {
    const commands = getCommands({
      viewport: { width: 1366, height: 600 },
    });
    const context = createMockContext({ width: 1366, height: 600 });

    await commands.__storycap_prepareViewport(context, {
      viewport: { height: 800 },
    });
    await commands.__storycap_restoreViewport(context);

    const [fn, styles] = context.page.evaluate.mock.calls[1];
    expect(styles).toEqual({
      iframe: 'iframe-style',
      wrapper: 'wrapper-style',
    });

    const wrapper = { style: { cssText: 'sized' } };
    const iframe = { style: { cssText: 'sized' }, parentElement: wrapper };
    vi.stubGlobal('document', {
      querySelector: vi.fn<() => typeof iframe>(() => iframe),
    });
    try {
      fn(styles);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(iframe.style.cssText).toBe('iframe-style');
    expect(wrapper.style.cssText).toBe('wrapper-style');

    const untouched = {
      style: { cssText: 'sized' },
      parentElement: { style: { cssText: 'sized' } },
    };
    vi.stubGlobal('document', {
      querySelector: vi.fn<() => typeof untouched>(() => untouched),
    });
    try {
      fn({ iframe: null, wrapper: 'wrapper-style' });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(untouched.style.cssText).toBe('sized');
    expect(untouched.parentElement.style.cssText).toBe('wrapper-style');
  });
});

describe('resolveScreenshotFilepath', () => {
  beforeEach(startNewRun);

  test('warns once for a file name that selects no image format', async () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const resolve = (file: string) =>
      getCommands({
        output: { dir: '/out', file },
      }).resolveScreenshotFilepath(
        { project: { name: '' } },
        { id: 'a', name: 'A', file: 'a', testName: '' },
      );

    try {
      await expect(resolve('[name].JPG')).resolves.toBe('/out/A.JPG');
      await resolve('[name].webp');
      expect(consoleWarn).not.toHaveBeenCalled();

      await expect(resolve('[name].gif')).resolves.toBe('/out/A.gif');
      await resolve('[name]');
      expect(consoleWarn).toHaveBeenCalledTimes(1);
      expect(consoleWarn.mock.calls[0]![0]).toContain('"/out/A.gif"');
    } finally {
      consoleWarn.mockRestore();
    }
  });

  test('rejects a file that leaves output.dir', async () => {
    const commands = getCommands({ output: { dir: '/out' } });

    await expect(
      commands.resolveScreenshotFilepath(
        { project: { name: '' } },
        { id: 'a', name: 'A', file: '../shared/a.stories.tsx', testName: '' },
      ),
    ).rejects.toThrow(
      'Screenshot path "/shared/a.stories.tsx/A.png" falls outside `output.dir` "/out"',
    );
  });

  describe('when output.dir is not set', () => {
    const story = { id: 'a', name: 'A', file: 'a.stories.tsx', testName: '' };
    const commandContext = (name: string, root: string) => ({
      project: { name, config: { root } },
    });
    let consoleWarn: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      vi.spyOn(process, 'cwd').mockReturnValue('/repo');
      consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    test('warns once per project when the working directory is not the project root', async () => {
      const commands = getCommands();
      const web = commandContext('web', '/repo/packages/web');

      await expect(
        commands.resolveScreenshotFilepath(web, story),
      ).resolves.toBe('/repo/__screenshots__/a.stories.tsx/A.png');
      await commands.resolveScreenshotFilepath(web, story);
      expect(consoleWarn).toHaveBeenCalledTimes(1);
      expect(consoleWarn.mock.calls[0]![0]).toBe(
        '[storycap-testrun] Screenshots of project "web" are saved under "/repo/__screenshots__": the default `output.dir` is in the current working directory "/repo", not in the project root "/repo/packages/web". Projects run from the same directory share this folder, so their images can overwrite each other. Set `output.dir` in the storycap plugin options to choose the folder, which also silences this warning.',
      );

      await commands.resolveScreenshotFilepath(
        commandContext('docs', '/repo/packages/docs'),
        { ...story, file: 'b.stories.tsx' },
      );
      expect(consoleWarn).toHaveBeenCalledTimes(2);
    });

    test('names an unnamed project as "the project"', async () => {
      await getCommands().resolveScreenshotFilepath(
        commandContext('', '/repo/packages/unnamed'),
        story,
      );
      expect(consoleWarn.mock.calls[0]![0]).toContain(
        'Screenshots of the project are saved under',
      );
    });

    test('does not warn when the working directory is the project root', async () => {
      await getCommands().resolveScreenshotFilepath(
        commandContext('root', '/repo/'),
        story,
      );
      expect(consoleWarn).not.toHaveBeenCalled();
    });

    test('does not warn when output.dir is set', async () => {
      await getCommands({
        output: { dir: '/repo/__screenshots__' },
      }).resolveScreenshotFilepath(
        commandContext('explicit', '/repo/packages/explicit'),
        story,
      );
      expect(consoleWarn).not.toHaveBeenCalled();
    });

    test('warns again after a rerun', async () => {
      const onTestsRerun = vi.fn<(cb: () => void) => void>();
      const plugin = storycap({ diagnostics: unusedDiagnostics }) as any;
      plugin.configureVitest({ vitest: stubVitest({ onTestsRerun }) });
      const commands = plugin.config().test.browser.commands;
      const rerun = commandContext('rerun', '/repo/packages/rerun');

      await commands.resolveScreenshotFilepath(rerun, story);
      onTestsRerun.mock.calls[0]![0]();
      await commands.resolveScreenshotFilepath(rerun, story);
      expect(consoleWarn).toHaveBeenCalledTimes(2);
    });
  });

  describe('when two stories resolve to one path', () => {
    const inProject = (name: string) => ({ project: { name } });
    const story = (id: string, name: string, testName = '') => ({
      id,
      name,
      displayName: name.split('/')[0],
      file: `${id.split('--')[0]}.stories.tsx`,
      testName,
    });
    let consoleWarn: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    test('warns, naming both stories, and still returns the path', async () => {
      const commands = getCommands({
        output: { dir: '/out', file: '[displayName].png' },
      });

      await commands.resolveScreenshotFilepath(
        inProject(''),
        story('header--logged-in', 'LoggedIn'),
      );
      expect(consoleWarn).not.toHaveBeenCalled();

      await expect(
        commands.resolveScreenshotFilepath(
          inProject(''),
          story('page--logged-in', 'LoggedIn'),
        ),
      ).resolves.toBe('/out/LoggedIn.png');
      expect(consoleWarn).toHaveBeenCalledTimes(1);
      expect(consoleWarn.mock.calls[0]![0]).toBe(
        '[storycap-testrun] story "LoggedIn" (page--logged-in) writes its screenshot to "/out/LoggedIn.png", the file of story "LoggedIn" (header--logged-in) earlier in this run, so one image replaces the other. Put `[id]` in `output.file`, and `[testName]` too when a story has `.test()` children, so that each story gets its own file.',
      );
    });

    test('does not warn when the same test writes again, as on a retry', async () => {
      const commands = getCommands({
        output: { dir: '/out', file: '[displayName].png' },
      });

      await commands.resolveScreenshotFilepath(
        inProject('chromium'),
        story('button--primary', 'Primary'),
      );
      await commands.resolveScreenshotFilepath(
        inProject('chromium'),
        story('button--primary', 'Primary'),
      );
      expect(consoleWarn).not.toHaveBeenCalled();
    });

    test('warns once when the second story writes again', async () => {
      const commands = getCommands({
        output: { dir: '/out', file: '[displayName].png' },
      });

      await commands.resolveScreenshotFilepath(
        inProject(''),
        story('header--logged-in', 'LoggedIn'),
      );
      await commands.resolveScreenshotFilepath(
        inProject(''),
        story('page--logged-in', 'LoggedIn'),
      );
      await commands.resolveScreenshotFilepath(
        inProject(''),
        story('page--logged-in', 'LoggedIn'),
      );
      expect(consoleWarn).toHaveBeenCalledTimes(1);
    });

    test('warns for a story and its .test() child when the template names neither', async () => {
      const commands = getCommands({
        output: { dir: '/out', file: '[id].png' },
      });

      await commands.resolveScreenshotFilepath(
        inProject(''),
        story('button--primary', 'Primary'),
      );
      await commands.resolveScreenshotFilepath(
        inProject(''),
        story('button--primary', 'Primary/reaches state A', 'reaches state A'),
      );
      expect(consoleWarn).toHaveBeenCalledTimes(1);
      expect(consoleWarn.mock.calls[0]![0]).toContain(
        'story "Primary/reaches state A" (button--primary) writes its screenshot to "/out/button--primary.png", the file of story "Primary" (button--primary) earlier',
      );
    });

    test('does not warn for a story and its .test() child named by testName', async () => {
      const commands = getCommands({
        output: {
          dir: '/out',
          file: (context) =>
            context.testName === ''
              ? `${context.id}.png`
              : `${context.id}--${context.testName}.png`,
        },
      });

      await commands.resolveScreenshotFilepath(
        inProject(''),
        story('button--primary', 'Primary'),
      );
      await commands.resolveScreenshotFilepath(
        inProject(''),
        story('button--primary', 'Primary/reaches state A', 'reaches state A'),
      );
      expect(consoleWarn).not.toHaveBeenCalled();
    });

    test('warns for the same story in two projects of their own plugin instances', async () => {
      const output = { dir: '/out', file: '[id].png' };

      await getCommands({ output }).resolveScreenshotFilepath(
        inProject('light'),
        story('button--primary', 'Primary'),
      );
      await getCommands({ output }).resolveScreenshotFilepath(
        inProject('dark'),
        story('button--primary', 'Primary'),
      );
      expect(consoleWarn).toHaveBeenCalledTimes(1);
      expect(consoleWarn.mock.calls[0]![0]).toBe(
        '[storycap-testrun] story "Primary" (button--primary) in project "dark" writes its screenshot to "/out/button--primary.png", the file of story "Primary" (button--primary) in project "light" earlier in this run, so one image replaces the other. Give each project its own `output.dir` in the storycap plugin options, since `output.file` has no placeholder for the project. The browser instances of one project share its plugin, so move each instance into a project of its own.',
      );
    });

    test('warns when a relative and an absolute output.dir name one file', async () => {
      vi.spyOn(process, 'cwd').mockReturnValue('/repo');

      await getCommands({
        output: { dir: 'out', file: '[id].png' },
      }).resolveScreenshotFilepath(
        inProject('relative'),
        story('button--primary', 'Primary'),
      );
      await getCommands({
        output: { dir: '/repo/out', file: '[id].png' },
      }).resolveScreenshotFilepath(
        inProject('absolute'),
        story('button--primary', 'Primary'),
      );
      expect(consoleWarn).toHaveBeenCalledTimes(1);
    });

    test('forgets the paths after a rerun', async () => {
      const onTestsRerun = vi.fn<(callback: () => void) => void>();
      const plugin = storycap({
        output: { dir: '/out', file: '[displayName].png' },
        diagnostics: unusedDiagnostics,
      }) as any;
      plugin.configureVitest({ vitest: stubVitest({ onTestsRerun }) });
      const commands = plugin.config().test.browser.commands;

      await commands.resolveScreenshotFilepath(
        inProject(''),
        story('header--logged-in', 'LoggedIn'),
      );
      onTestsRerun.mock.calls[0]![0]();
      await commands.resolveScreenshotFilepath(
        inProject(''),
        story('page--logged-in', 'LoggedIn'),
      );
      expect(consoleWarn).not.toHaveBeenCalled();
    });
  });
});

describe('__storycap_resetPointer', () => {
  test('moves the mouse outside the page', async () => {
    const commands = getCommands();
    const move = vi.fn<(x: number, y: number) => Promise<void>>(async () => {});

    await commands.__storycap_resetPointer({ page: { mouse: { move } } });

    expect(move).toHaveBeenCalledTimes(1);
    expect(move).toHaveBeenCalledWith(-1, -1);
  });
});

describe('__storycap_warn', () => {
  test('prints each message once per run, across plugin instances', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onTestsRerun = vi.fn<(cb: () => void) => void>();
    const plugin = storycap({ diagnostics: unusedDiagnostics }) as any;
    plugin.configureVitest({ vitest: stubVitest({ onTestsRerun }) });
    const first = plugin.config().test.browser.commands;
    const second = getCommands();

    await first.__storycap_warn({}, 'warn-once: a');
    await second.__storycap_warn({}, 'warn-once: a');
    await first.__storycap_warn({}, 'warn-once: b');

    expect(warn.mock.calls).toEqual([['warn-once: a'], ['warn-once: b']]);

    // A watch-mode rerun is a run of its own.
    onTestsRerun.mock.calls[0]![0]();
    await first.__storycap_warn({}, 'warn-once: a');

    expect(warn).toHaveBeenCalledTimes(3);
    warn.mockRestore();
  });
});

describe('warnings', () => {
  let dir: string;
  let otherDir: string;

  const story = {
    id: 'a--story',
    name: 'Story',
    displayName: 'Story',
    testName: '',
    file: 'a.stories.ts',
  };
  const warning = (message: string) => ({
    check: 'unmatchedSelector' as const,
    message,
    story,
  });

  const setUp = (diagnosticsDir: string) => {
    const reporters: Reporter[] = [];
    const logger = { warn: vi.fn<(...args: unknown[]) => void>() };
    const vitest = {
      config: { reporters },
      logger,
      onTestsRerun: vi.fn<(cb: () => void) => void>(),
      onClose: () => {},
    };
    const plugin = storycap({ diagnostics: { dir: diagnosticsDir } }) as any;
    plugin.configureVitest({ vitest });
    const commands = plugin.config().test.browser.commands;
    return { vitest, plugin, commands, reporters, logger };
  };

  const readList = async (diagnosticsDir: string) =>
    JSON.parse(
      await fs.readFile(path.join(diagnosticsDir, WARNINGS_FILENAME), 'utf8'),
    ) as unknown;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-warnings-'));
    otherDir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-warnings-'));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(otherDir, { recursive: true, force: true });
  });

  test('prints one summary at the end of the run and writes the list', async () => {
    const { commands, reporters, logger } = setUp(dir);
    const [reporter] = reporters;

    await reporter!.onTestRunStart?.([]);
    await commands.__storycap_reportWarning({}, warning('first'));
    await commands.__storycap_reportWarning({}, warning('second'));
    expect(logger.warn).not.toHaveBeenCalled();
    await reporter!.onTestRunEnd?.([], [], 'passed');

    expect(logger.warn).toHaveBeenCalledTimes(1);
    const summary = String(logger.warn.mock.calls[0]![0]);
    expect(summary).toContain('[storycap-testrun] 2 warnings');
    expect(summary).toContain(path.join(dir, WARNINGS_FILENAME));
    expect(summary).toContain('- first\n- second');
    expect(summary).toContain('STORYCAP_STRICT=1');
    await expect(readList(dir)).resolves.toEqual([
      warning('first'),
      warning('second'),
    ]);
  });

  test.each([
    {
      checks: ['emptyRender', 'flakyCapture'] as const,
      hint: null,
    },
    {
      checks: ['unmatchedSelector', 'unloadedResource'] as const,
      hint: 'Set STORYCAP_STRICT=1 to fail the stories that have a warning of the `unmatchedSelector` or `misspelledKey` check. The other warnings depend on timing or on what the story means to show, and never fail a story.',
    },
    {
      checks: ['misspelledKey'] as const,
      hint: 'Set STORYCAP_STRICT=1 to fail the stories that have them.',
    },
  ])('tells which of $checks strict mode fails', async ({ checks, hint }) => {
    const { commands, reporters, logger } = setUp(dir);
    const [reporter] = reporters;

    await reporter!.onTestRunStart?.([]);
    for (const check of checks) {
      await commands.__storycap_reportWarning(
        {},
        { check, message: `a ${check} warning`, story },
      );
    }
    await reporter!.onTestRunEnd?.([], [], 'passed');

    const summary = String(logger.warn.mock.calls[0]![0]);
    const lines = summary.split('\n');
    expect(lines.filter((line) => line.includes('STORYCAP_STRICT'))).toEqual(
      hint == null ? [] : [hint],
    );
    await expect(readList(dir)).resolves.toEqual(
      checks.map((check) => ({
        check,
        message: `a ${check} warning`,
        story,
      })),
    );
  });

  test('lists a warning once across projects and adds one reporter', async () => {
    const reporters: Reporter[] = [];
    const logger = { warn: vi.fn<(...args: unknown[]) => void>() };
    const vitest = {
      config: { reporters },
      logger,
      onTestsRerun: vi.fn<(cb: () => void) => void>(),
      onClose: () => {},
    };
    const first = storycap({ diagnostics: { dir } }) as any;
    const second = storycap({ diagnostics: { dir } }) as any;
    first.configureVitest({ vitest });
    second.configureVitest({ vitest });

    expect(reporters).toHaveLength(1);

    await reporters[0]!.onTestRunStart?.([]);
    await first
      .config()
      .test.browser.commands.__storycap_reportWarning({}, warning('same'));
    await second
      .config()
      .test.browser.commands.__storycap_reportWarning({}, warning('same'));
    await reporters[0]!.onTestRunEnd?.([], [], 'passed');

    expect(String(logger.warn.mock.calls[0]![0])).toContain(
      '[storycap-testrun] 1 warning,',
    );
    await expect(readList(dir)).resolves.toEqual([warning('same')]);
  });

  test('prints nothing and removes the old list when a run has no warnings', async () => {
    const { commands, reporters, logger } = setUp(dir);
    const [reporter] = reporters;

    await reporter!.onTestRunStart?.([]);
    await commands.__storycap_reportWarning({}, warning('stale'));
    await reporter!.onTestRunEnd?.([], [], 'passed');
    logger.warn.mockClear();

    // A watch-mode rerun is a run of its own.
    await reporter!.onTestRunStart?.([]);
    await reporter!.onTestRunEnd?.([], [], 'passed');

    expect(logger.warn).not.toHaveBeenCalled();
    await expect(fs.access(path.join(dir, WARNINGS_FILENAME))).rejects.toThrow(
      'ENOENT',
    );
  });

  test('adds the reporter again when a config change resolves new reporters', async () => {
    const { vitest, plugin, reporters } = setUp(dir);
    expect(reporters).toHaveLength(1);

    // Watch mode re-resolves the config on the same Vitest instance.
    const restarted: Reporter[] = [];
    vitest.config.reporters = restarted;
    plugin.configureVitest({ vitest });

    expect(restarted).toHaveLength(1);
  });

  test('prints the summary and reports, not throws, when the list cannot be written', async () => {
    const blocker = path.join(dir, 'blocker');
    await fs.writeFile(blocker, 'x');
    const { commands, reporters, logger } = setUp(path.join(blocker, 'sub'));
    const [reporter] = reporters;

    await reporter!.onTestRunStart?.([]);
    await commands.__storycap_reportWarning({}, warning('kept'));
    await expect(
      reporter!.onTestRunEnd?.([], [], 'passed'),
    ).resolves.toBeUndefined();

    const output = logger.warn.mock.calls.map(([line]) => String(line));
    expect(output[0]).toContain('[storycap-testrun] 1 warning:\n- kept');
    expect(output[1]).toContain(
      `[storycap-testrun] Could not write ${path.join(blocker, 'sub', WARNINGS_FILENAME)}: ENOTDIR`,
    );
  });

  test('reports, not throws, when an old list cannot be removed', async () => {
    const blocker = path.join(dir, 'blocker');
    await fs.writeFile(blocker, 'x');
    const { reporters, logger } = setUp(blocker);
    const [reporter] = reporters;

    await reporter!.onTestRunStart?.([]);
    await expect(
      reporter!.onTestRunEnd?.([], [], 'passed'),
    ).resolves.toBeUndefined();

    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(String(logger.warn.mock.calls[0]![0])).toContain(
      `[storycap-testrun] Could not remove ${path.join(blocker, WARNINGS_FILENAME)}: ENOTDIR`,
    );
  });

  test('writes each project its own list', async () => {
    const first = setUp(dir);
    const second = storycap({ diagnostics: { dir: otherDir } }) as any;
    second.configureVitest({ vitest: first.vitest });
    const [reporter] = first.reporters;

    await reporter!.onTestRunStart?.([]);
    await first.commands.__storycap_reportWarning({}, warning('in first'));
    await second
      .config()
      .test.browser.commands.__storycap_reportWarning({}, warning('in second'));
    await reporter!.onTestRunEnd?.([], [], 'passed');

    await expect(readList(dir)).resolves.toEqual([warning('in first')]);
    await expect(readList(otherDir)).resolves.toEqual([warning('in second')]);
  });
});

describe('__storycap_takeScreenshot, __storycap_moveScreenshot and __storycap_removeScreenshot', () => {
  let dir: string;
  const project = { name: '', config: { root: os.tmpdir() } };
  const story = (name: string) => ({
    id: `r--${name.toLowerCase()}`,
    name,
    file: 'r.stories.tsx',
    testName: '',
  });
  const resolveOutput = async (outputDir: string, name: string) =>
    getCommands({
      output: { dir: outputDir, file: '[name].png' },
    }).resolveScreenshotFilepath({ project }, story(name)) as Promise<string>;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-move-'));
    return async () => {
      await fs.rm(dir, { recursive: true, force: true });
    };
  });

  const createTakeContext = (screenshot: () => Promise<Buffer>) => ({
    page: {
      viewportSize: () => ({ width: 100, height: 100 }),
      evaluate: async () => {},
      locator: () => ({
        boundingBox: async () => ({ x: 0, y: 0, width: 100, height: 100 }),
      }),
      screenshot,
    },
  });

  const take = async (filepath: string, data: string) => {
    await getCommands().__storycap_takeScreenshot(
      createTakeContext(async () => Buffer.from(data)),
      filepath,
      { fullPage: false },
    );
  };

  test('moves a taken screenshot onto the output path, replacing the file there', async () => {
    const output = await resolveOutput(dir, 'A');
    const temporary = path.join(dir, '.storycap-1.tmp');
    await fs.writeFile(output, 'previous');
    await take(temporary, 'verified');

    await getCommands().__storycap_moveScreenshot({}, temporary, output);

    expect(await fs.readFile(output, 'utf8')).toBe('verified');
    await expect(fs.access(temporary)).rejects.toThrow('ENOENT');
    // Once moved, the path is no longer one the plugin wrote.
    await expect(
      getCommands().__storycap_moveScreenshot({}, temporary, output),
    ).rejects.toThrow('is not a temporary screenshot written by this plugin');
  });

  test('takes a screenshot only into a temporary file beside a screenshot path the plugin resolved', async () => {
    await resolveOutput(dir, 'A');
    const refused = [
      // Not a temporary file name, beside a resolved path.
      path.join(dir, 'taken.png'),
      // On POSIX a file name that only ends in a temporary file name after a
      // backslash.
      path.join(dir, 'index.html\\.storycap-2.tmp'),
      // A temporary file name in a directory no resolved path is in.
      path.join(dir, 'public', '.storycap-2.tmp'),
      path.join(os.tmpdir(), '.storycap-2.tmp'),
    ];

    for (const filepath of refused) {
      await expect(take(filepath, 'taken')).rejects.toThrow(
        `Cannot take a screenshot to "${filepath}"`,
      );
      await expect(fs.access(filepath)).rejects.toThrow('ENOENT');
    }
    await expect(fs.readdir(dir)).resolves.toEqual([]);
  });

  test('takes and moves the temporary file of an output path with a backslash in its name', async () => {
    // The temporary path is cut at the last slash or backslash, on POSIX
    // inside the file name.
    const output = await resolveOutput(dir, 'a\\b');
    const temporary = `${output.slice(0, output.lastIndexOf('\\') + 1)}.storycap-8.tmp`;

    await take(temporary, 'verified');
    await getCommands().__storycap_moveScreenshot({}, temporary, output);

    expect(await fs.readFile(output, 'utf8')).toBe('verified');
  });

  test('writes the resolved path itself when given one through a symbolic link and `..`', async () => {
    const elsewhere = path.join(dir, 'elsewhere', 'inner');
    await fs.mkdir(elsewhere, { recursive: true });
    await fs.symlink(elsewhere, path.join(dir, 'link'));
    await resolveOutput(dir, 'A');

    // `link/..` names `dir` as a string, but `elsewhere` to the OS.
    await take(`${dir}/link/../.storycap-3.tmp`, 'taken');

    expect(await fs.readFile(path.join(dir, '.storycap-3.tmp'), 'utf8')).toBe(
      'taken',
    );
    await expect(fs.readdir(path.join(dir, 'elsewhere'))).resolves.toEqual([
      'inner',
    ]);
  });

  test('moves a taken screenshot only onto a screenshot path the plugin resolved beside it', async () => {
    const output = await resolveOutput(dir, 'A');
    const otherDir = path.join(dir, 'public');
    const otherOutput = await resolveOutput(otherDir, 'B');
    const temporary = path.join(dir, '.storycap-4.tmp');
    await take(temporary, 'taken');

    for (const to of [
      // Beside the taken file, but not a resolved path.
      path.join(dir, 'Hijack.png'),
      // A resolved path in another directory.
      otherOutput,
    ]) {
      await expect(
        getCommands().__storycap_moveScreenshot({}, temporary, to),
      ).rejects.toThrow('it is not a temporary screenshot for that path');
      await expect(fs.access(to)).rejects.toThrow('ENOENT');
    }

    expect(await fs.readFile(temporary, 'utf8')).toBe('taken');
    await expect(fs.access(output)).rejects.toThrow('ENOENT');
  });

  test('removes a taken screenshot', async () => {
    await resolveOutput(dir, 'A');
    const temporary = path.join(dir, '.storycap-5.tmp');
    await take(temporary, 'unverified');

    await getCommands().__storycap_removeScreenshot({}, temporary);

    await expect(fs.access(temporary)).rejects.toThrow('ENOENT');
  });

  test('touches no file the take command did not write as a temporary file', async () => {
    const output = await resolveOutput(dir, 'B');
    const other = path.join(dir, 'other.txt');
    const neighbor = path.join(dir, '.storycap-6.tmp');
    await fs.writeFile(other, 'keep');
    await fs.writeFile(neighbor, 'keep');

    await getCommands().__storycap_removeScreenshot({}, other);
    await getCommands().__storycap_removeScreenshot({}, neighbor);
    for (const from of [other, neighbor]) {
      await expect(
        getCommands().__storycap_moveScreenshot({}, from, output),
      ).rejects.toThrow(`Cannot move "${from}"`);
    }

    expect(await fs.readFile(other, 'utf8')).toBe('keep');
    expect(await fs.readFile(neighbor, 'utf8')).toBe('keep');
    await expect(fs.access(output)).rejects.toThrow('ENOENT');
  });

  test('removes the image at an output path the plugin resolved, and no other file there', async () => {
    const commands = getCommands({
      output: { dir, file: '[name].png' },
    });
    const project = { name: '', config: { root: dir } };
    const story = {
      id: 'r--a',
      name: 'A',
      file: 'r.stories.tsx',
      testName: '',
    };
    const output = await commands.resolveScreenshotFilepath({ project }, story);
    const neighbor = path.join(dir, 'B.png');
    await fs.writeFile(output, 'earlier run');
    await fs.writeFile(neighbor, 'keep');

    await commands.__storycap_removeScreenshot({}, output);
    await commands.__storycap_removeScreenshot({}, neighbor);
    // Nothing left to remove is not an error.
    await commands.__storycap_removeScreenshot({}, output);

    await expect(fs.access(output)).rejects.toThrow('ENOENT');
    expect(await fs.readFile(neighbor, 'utf8')).toBe('keep');
  });

  test('removes the resolved path itself when given one through a symbolic link and `..`', async () => {
    const outputDir = path.join(dir, 'out');
    const elsewhere = path.join(dir, 'elsewhere', 'inner');
    await fs.mkdir(outputDir, { recursive: true });
    await fs.mkdir(elsewhere, { recursive: true });
    await fs.symlink(elsewhere, path.join(outputDir, 'link'));
    const commands = getCommands({
      output: { dir: outputDir, file: '[name].png' },
    });
    const project = { name: '', config: { root: dir } };
    const story = {
      id: 'r--a',
      name: 'A',
      file: 'r.stories.tsx',
      testName: '',
    };
    const output = await commands.resolveScreenshotFilepath({ project }, story);
    // `link/..` names the output path as a string, but `elsewhere` to the OS.
    const outside = path.join(dir, 'elsewhere', 'A.png');
    await fs.writeFile(output, 'earlier run');
    await fs.writeFile(outside, 'keep');

    await commands.__storycap_removeScreenshot(
      {},
      `${outputDir}/link/../A.png`,
    );

    await expect(fs.access(output)).rejects.toThrow('ENOENT');
    expect(await fs.readFile(outside, 'utf8')).toBe('keep');
  });

  test('removes the temporary files left when the run closes, after the takes in flight', async () => {
    const onClose = vi.fn<(cb: () => Promise<void>) => void>();
    const plugin = storycap({ diagnostics: unusedDiagnostics }) as any;
    plugin.configureVitest({ vitest: stubVitest({ onClose }) });
    const left = path.join(dir, '.storycap-4.tmp');
    const inFlight = path.join(dir, '.storycap-5.tmp');
    const kept = await resolveOutput(dir, 'C');
    await fs.writeFile(kept, 'previous');
    await take(left, 'never moved');
    let finishScreenshot = () => {};
    const screenshotStarted = new Promise<void>((started) => {
      void getCommands().__storycap_takeScreenshot(
        createTakeContext(
          () =>
            new Promise<Buffer>((resolve) => {
              finishScreenshot = () => {
                resolve(Buffer.from('written after the page went'));
              };
              started();
            }),
        ),
        inFlight,
        { fullPage: false },
      );
    });
    await screenshotStarted;

    const closed = onClose.mock.calls[0]![0]();
    finishScreenshot();
    await closed;

    await expect(fs.access(left)).rejects.toThrow('ENOENT');
    await expect(fs.access(inFlight)).rejects.toThrow('ENOENT');
    expect(await fs.readFile(kept, 'utf8')).toBe('previous');
  });
});

describe('__storycap_takeScreenshot full page', () => {
  test('fails when the page does not stay at the offset of a chunk it can scroll to', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-reach-'));
    try {
      const filepath = path.join(dir, '.storycap-1.tmp');
      const resolved = getCommands({
        output: { dir, file: '[name].png' },
      });
      await resolved.resolveScreenshotFilepath(
        { project: { name: '', config: { root: os.tmpdir() } } },
        { id: 'r--a', name: 'A', file: 'r.stories.tsx', testName: '' },
      );

      const restored: string[] = [];
      const locator = () => ({
        evaluate: async (fn: unknown, arg?: any) => {
          if (isLoadingRead(fn)) return [];
          if (arg == null) return { width: 100, height: 500 };
          if (arg.vw != null) {
            return {
              start: { x: 0, y: 0 },
              facts: [],
              range: { min: { x: 0, y: 0 }, max: { x: 0, y: 400 } },
            };
          }
          if (typeof arg === 'string') {
            if (String(fn).includes('stopImmediatePropagation')) {
              return { background: 'transparent' };
            }
            restored.push(arg);
            return undefined;
          }
          // How far the window can scroll now: as far as at the start
          if (String(fn).includes('1e7')) {
            return { min: { x: 0, y: 0 }, max: { x: 0, y: 400 } };
          }
          // A page that keeps the window at the top
          return { x: 0, y: 0 };
        },
        boundingBox: async () => ({ x: 0, y: 0, width: 100, height: 100 }),
      });

      await expect(
        resolved.__storycap_takeScreenshot(
          {
            page: {
              viewportSize: () => ({ width: 100, height: 100 }),
              evaluate: async () => {},
              locator,
              screenshot: async () => Buffer.from('chunk'),
            },
            iframe: { locator },
          },
          filepath,
          { fullPage: true },
        ),
      ).rejects.toThrow(
        'The page did not scroll to 0,100 for a chunk of the full-page screenshot; it is at 0,0. With its fixed and sticky elements held, the window could scroll from 0,0 to 0,400, and the page measured 100x500 in a 100x100 viewport.',
      );
      // The pinned elements and the scroll handling are both restored.
      expect(restored).toHaveLength(2);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  // A page 500px tall, or 400px once `shrink` has run, in a 100x100 viewport
  const shrinkingPage = ({ shrinks }: { shrinks: number }) => {
    let height = 500;
    let captures = 0;
    const screenshots: unknown[] = [];
    const locator = () => ({
      evaluate: async (fn: unknown, arg?: any) => {
        if (isLoadingRead(fn)) return [];
        if (arg == null) return { width: 100, height };
        if (arg.vw != null) {
          captures += 1;
          return {
            start: { x: 0, y: 0 },
            facts: [],
            range: { min: { x: 0, y: 0 }, max: { x: 0, y: height - 100 } },
          };
        }
        if (typeof arg === 'string') {
          return String(fn).includes('stopImmediatePropagation')
            ? { background: 'transparent' }
            : undefined;
        }
        if (String(fn).includes('1e7')) {
          return { min: { x: 0, y: 0 }, max: { x: 0, y: height - 100 } };
        }
        // Scrolled past 100px, the page gets shorter in the first `shrinks`
        // captures
        if (arg.y > 100 && captures <= shrinks) height = 400;
        return { x: 0, y: Math.min(arg.y, height - 100), ratio: 1 };
      },
      boundingBox: async () => ({ x: 0, y: 0, width: 100, height: 100 }),
    });
    return {
      context: {
        page: {
          viewportSize: () => ({ width: 100, height: 100 }),
          evaluate: async (_fn: unknown, arg?: any) => {
            screenshots.push(arg);
            return Buffer.from('stitched').toString('base64');
          },
          locator,
          screenshot: async () => Buffer.from('chunk'),
        },
        iframe: { locator },
      },
      captures: () => captures,
      screenshots,
      reset: () => {
        height = 500;
      },
    };
  };

  test('captures a page that got smaller during the capture again at its new size', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-shrink-'));
    try {
      const filepath = path.join(dir, '.storycap-1.tmp');
      const resolved = getCommands({ output: { dir, file: '[name].png' } });
      await resolved.resolveScreenshotFilepath(
        { project: { name: '', config: { root: os.tmpdir() } } },
        { id: 's--a', name: 'A', file: 's.stories.tsx', testName: '' },
      );
      const page = shrinkingPage({ shrinks: 1 });

      await resolved.__storycap_takeScreenshot(page.context, filepath, {
        fullPage: true,
      });

      expect(page.captures()).toBe(2);
      // Stitched once, from the 4 chunks of the 400px page
      expect(page.screenshots).toHaveLength(1);
      expect(
        (page.screenshots[0] as { chunks: unknown[] }).chunks,
      ).toHaveLength(4);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('lists the images still loading where each chunk was taken, once', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-loading-'));
    try {
      const filepath = path.join(dir, '.storycap-1.tmp');
      const resolved = getCommands({ output: { dir, file: '[name].png' } });
      await resolved.resolveScreenshotFilepath(
        { project: { name: '', config: { root: os.tmpdir() } } },
        { id: 's--a', name: 'A', file: 's.stories.tsx', testName: '' },
      );
      const page = shrinkingPage({ shrinks: 0 });
      const locator = page.context.iframe.locator;
      // What the window shows still loads after each of the 5 chunks
      const loading = [
        [],
        ['/a.png'],
        ['/a.png', 'font "Late"'],
        [],
        ['/b.png'],
      ];
      page.context.iframe.locator = () => ({
        ...locator(),
        evaluate: async (fn: unknown, arg?: any): Promise<any> =>
          isLoadingRead(fn)
            ? (loading.shift() ?? [])
            : locator().evaluate(fn, arg),
      });

      await resolved.__storycap_takeScreenshot(page.context, filepath, {
        fullPage: true,
      });

      await expect(
        resolved.__storycap_readLoadingDuringTake({}, filepath),
      ).resolves.toEqual(['/a.png', 'font "Late"', '/b.png']);
      await expect(
        resolved.__storycap_readLoadingDuringTake({}, filepath),
      ).resolves.toEqual([]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('reads what is loading after each chunk is taken, and goes on when a read fails', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-loading-'));
    try {
      const filepath = path.join(dir, '.storycap-1.tmp');
      const resolved = getCommands({ output: { dir, file: '[name].png' } });
      await resolved.resolveScreenshotFilepath(
        { project: { name: '', config: { root: os.tmpdir() } } },
        { id: 's--a', name: 'A', file: 's.stories.tsx', testName: '' },
      );
      const page = shrinkingPage({ shrinks: 0 });
      const locator = page.context.iframe.locator;
      const order: string[] = [];
      page.context.iframe.locator = () => ({
        ...locator(),
        evaluate: async (fn: unknown, arg?: any): Promise<any> => {
          if (!isLoadingRead(fn)) return locator().evaluate(fn, arg);
          order.push('read');
          throw new Error('Execution context destroyed');
        },
      });
      const shoot = page.context.page.screenshot;
      page.context.page.screenshot = async (...args: unknown[]) => {
        order.push('shot');
        return (shoot as any)(...args);
      };

      await resolved.__storycap_takeScreenshot(page.context, filepath, {
        fullPage: true,
      });

      expect(order).toEqual(
        Array.from({ length: 5 }, () => ['shot', 'read']).flat(),
      );
      await expect(
        resolved.__storycap_readLoadingDuringTake({}, filepath),
      ).resolves.toEqual([]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('lists nothing for a take that does not scroll the page', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-loading-'));
    try {
      const filepath = path.join(dir, '.storycap-1.tmp');
      const resolved = getCommands({ output: { dir, file: '[name].png' } });
      await resolved.resolveScreenshotFilepath(
        { project: { name: '', config: { root: os.tmpdir() } } },
        { id: 's--a', name: 'A', file: 's.stories.tsx', testName: '' },
      );

      await resolved.__storycap_takeScreenshot(
        {
          page: {
            viewportSize: () => ({ width: 100, height: 100 }),
            evaluate: async () => {},
            locator: () => ({
              boundingBox: async () => ({
                x: 0,
                y: 0,
                width: 100,
                height: 100,
              }),
            }),
            screenshot: async () => Buffer.from('viewport'),
          },
        },
        filepath,
        { fullPage: false },
      );

      await expect(
        resolved.__storycap_readLoadingDuringTake({}, filepath),
      ).resolves.toEqual([]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('stops a take cut off while it scrolled a page that got smaller', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-shrink-'));
    try {
      const filepath = path.join(dir, '.storycap-1.tmp');
      const resolved = getCommands({ output: { dir, file: '[name].png' } });
      await resolved.resolveScreenshotFilepath(
        { project: { name: '', config: { root: os.tmpdir() } } },
        { id: 's--a', name: 'A', file: 's.stories.tsx', testName: '' },
      );
      const page = shrinkingPage({ shrinks: 1 });
      const screenshots: unknown[] = [];
      const locator = page.context.iframe.locator;
      let measures = 0;
      page.context.iframe.locator = () => ({
        ...locator(),
        evaluate: async (fn: unknown, arg?: any) => {
          // The hook times out while the capture reads how far the window
          // can scroll after it fell short of a chunk
          if (String(fn).includes('1e7') && arg?.vw == null) {
            await resolved.__storycap_abortScreenshot({}, filepath);
          }
          // Measured again, the page fits the viewport
          if (isLoadingRead(fn)) return [];
          if (arg == null && measures++ > 0) return { width: 100, height: 90 };
          return locator().evaluate(fn, arg);
        },
        screenshot: async () => {
          screenshots.push('body');
          return Buffer.from('body');
        },
      });

      await expect(
        resolved.__storycap_takeScreenshot(page.context, filepath, {
          fullPage: true,
        }),
      ).rejects.toThrow('The capture was aborted.');
      expect(screenshots).toEqual([]);
      await expect(fs.access(filepath)).rejects.toThrow('ENOENT');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('does not read the scroll range of a page whose take was cut off while scrolling', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-shrink-'));
    try {
      const filepath = path.join(dir, '.storycap-1.tmp');
      const resolved = getCommands({ output: { dir, file: '[name].png' } });
      await resolved.resolveScreenshotFilepath(
        { project: { name: '', config: { root: os.tmpdir() } } },
        { id: 's--a', name: 'A', file: 's.stories.tsx', testName: '' },
      );
      const page = shrinkingPage({ shrinks: 1 });
      const locator = page.context.iframe.locator;
      const reads: unknown[] = [];
      page.context.iframe.locator = () => ({
        ...locator(),
        evaluate: async (fn: unknown, arg?: any) => {
          if (String(fn).includes('1e7') && arg?.vw == null) reads.push(arg);
          const result = await locator().evaluate(fn, arg);
          // The hook times out while the window scrolls to a chunk that the
          // page, now smaller, cannot reach
          if (arg?.y > 300) {
            await resolved.__storycap_abortScreenshot({}, filepath);
          }
          return result;
        },
      });

      await expect(
        resolved.__storycap_takeScreenshot(page.context, filepath, {
          fullPage: true,
        }),
      ).rejects.toThrow('The capture was aborted.');
      expect(reads).toEqual([]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('does not take a page that fits the viewport when its take was cut off while it was measured', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-fit-'));
    try {
      const filepath = path.join(dir, '.storycap-1.tmp');
      const resolved = getCommands({ output: { dir, file: '[name].png' } });
      await resolved.resolveScreenshotFilepath(
        { project: { name: '', config: { root: os.tmpdir() } } },
        { id: 's--a', name: 'A', file: 's.stories.tsx', testName: '' },
      );
      const screenshots: string[] = [];
      const locator = () => ({
        evaluate: async () => {
          await resolved.__storycap_abortScreenshot({}, filepath);
          return { width: 100, height: 90 };
        },
        screenshot: async () => {
          screenshots.push('body');
          return Buffer.from('body');
        },
      });

      await expect(
        resolved.__storycap_takeScreenshot(
          {
            page: { viewportSize: () => ({ width: 100, height: 100 }) },
            iframe: { locator },
          },
          filepath,
          { fullPage: true },
        ),
      ).rejects.toThrow('The capture was aborted.');
      expect(screenshots).toEqual([]);
      await expect(fs.access(filepath)).rejects.toThrow('ENOENT');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('fails when the page got smaller during each of 3 captures', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-shrink-'));
    try {
      const filepath = path.join(dir, '.storycap-1.tmp');
      const resolved = getCommands({ output: { dir, file: '[name].png' } });
      await resolved.resolveScreenshotFilepath(
        { project: { name: '', config: { root: os.tmpdir() } } },
        { id: 's--a', name: 'A', file: 's.stories.tsx', testName: '' },
      );
      const page = shrinkingPage({ shrinks: Infinity });
      // The page is back to its full height at the start of every capture
      const evaluate = page.context.iframe.locator().evaluate;
      page.context.iframe.locator = () => ({
        ...page.context.page.locator(),
        evaluate: async (fn: unknown, arg?: any) => {
          if (arg == null && !isLoadingRead(fn)) page.reset();
          return evaluate(fn, arg);
        },
      });

      await expect(
        resolved.__storycap_takeScreenshot(page.context, filepath, {
          fullPage: true,
        }),
      ).rejects.toThrow(
        'The page got smaller while the full-page screenshot scrolled through it: the window could scroll from 0,0 to 0,400 when the capture started, and only from 0,0 to 0,300 at the chunk at 0,400. The page got smaller in each of 3 full-page captures',
      );
      expect(page.captures()).toBe(3);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('__storycap_abortScreenshot', () => {
  test('stops a full-page take after the chunk in flight and restores the page', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-abort-'));
    try {
      const filepath = path.join(dir, '.storycap-1.tmp');
      // Taking beside a path this plugin resolved is the only take allowed.
      const resolved = getCommands({
        output: { dir, file: '[name].png' },
      });
      await resolved.resolveScreenshotFilepath(
        { project: { name: '', config: { root: os.tmpdir() } } },
        { id: 'r--a', name: 'A', file: 'r.stories.tsx', testName: '' },
      );

      const scrolled: number[] = [];
      const tokens: string[] = [];
      const restored: string[] = [];
      const screenshot = vi.fn<() => Promise<Buffer>>(async () => {
        // The page asks to stop while the first chunk is being taken.
        await resolved.__storycap_abortScreenshot({}, filepath);
        return Buffer.from('chunk');
      });
      const locator = () => ({
        evaluate: async (fn: unknown, arg?: any) => {
          if (isLoadingRead(fn)) return [];
          if (arg == null) return { width: 100, height: 500 };
          if (arg.vw != null) {
            return {
              start: { x: 0, y: 0 },
              facts: [],
              range: { min: { x: 0, y: 0 }, max: { x: 0, y: 400 } },
            };
          }
          if (typeof arg === 'string') {
            const source = String(fn);
            if (source.includes('stopImmediatePropagation')) {
              tokens.push(arg);
              return { background: 'transparent' };
            }
            restored.push(
              `${source.includes('__storycapScroll') ? 'scroll' : 'pinned'} ${arg}`,
            );
            return undefined;
          }
          scrolled.push(arg.y);
          return { x: arg.x, y: arg.y };
        },
        boundingBox: async () => ({ x: 0, y: 0, width: 100, height: 100 }),
      });

      await expect(
        resolved.__storycap_takeScreenshot(
          {
            page: {
              viewportSize: () => ({ width: 100, height: 100 }),
              evaluate: async () => {},
              locator,
              screenshot,
            },
            iframe: { locator },
          },
          filepath,
          { fullPage: true },
        ),
      ).rejects.toThrow('The capture was aborted.');

      expect(screenshot).toHaveBeenCalledTimes(1);
      expect(scrolled).toEqual([0]);
      expect(restored).toEqual([`pinned ${tokens[0]}`, `scroll ${tokens[0]}`]);
      await expect(fs.access(filepath)).rejects.toThrow('ENOENT');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('ignores a path no take is running for', async () => {
    await expect(
      getCommands().__storycap_abortScreenshot({}, '/nowhere/.storycap-9.tmp'),
    ).resolves.toBeUndefined();
  });
});

describe('__storycap_readStrictEnvironment', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test.each([undefined, '1', '0'])(
    'returns STORYCAP_STRICT=%s from the Vitest process',
    async (value) => {
      vi.stubEnv('STORYCAP_STRICT', value);

      await expect(
        getCommands().__storycap_readStrictEnvironment({}),
      ).resolves.toBe(value);
    },
  );
});

describe('__storycap_prepareDiagnostics and __storycap_writeDiagnostics', () => {
  let dir: string;
  const story = {
    id: 'example--primary',
    name: 'Primary',
    file: 'Example.stories.tsx',
    displayName: 'Primary',
    testName: '',
  };
  const project = (name: string) => ({ project: { name } });
  const report = (content: string) => ({
    name: 'report.md',
    content,
    encoding: 'utf8',
  });

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-diagnostics-'));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  test('writes the files of a story under failures, by project, and resolves their paths', async () => {
    const commands = getCommands({ diagnostics: { dir } });

    const paths = await commands.__storycap_writeDiagnostics(
      project('storybook (chromium)'),
      { ...story, testName: 'has a child' },
      [
        report('# report'),
        {
          name: 'frame-1.png',
          content: Buffer.from('png').toString('base64'),
          encoding: 'base64',
        },
      ],
    );

    const storyDir = path.join(
      dir,
      'failures',
      'storybook (chromium)',
      'example--primary--has a child',
    );
    expect(paths).toEqual([
      path.join(storyDir, 'report.md'),
      path.join(storyDir, 'frame-1.png'),
    ]);
    await expect(fs.readFile(paths[0], 'utf8')).resolves.toBe('# report');
    await expect(fs.readFile(paths[1], 'utf8')).resolves.toBe('png');
  });

  test('removes what an earlier run wrote for the story only, and resolves that failures are diagnosed', async () => {
    const commands = getCommands({ diagnostics: { dir } });
    await commands.__storycap_writeDiagnostics(project(''), story, [
      report('old'),
    ]);
    const [other] = await commands.__storycap_writeDiagnostics(
      project(''),
      { ...story, id: 'example--secondary' },
      [report('other')],
    );

    await expect(
      commands.__storycap_prepareDiagnostics(project(''), story),
    ).resolves.toBe(true);

    await expect(
      fs.access(path.join(dir, 'failures', 'example--primary')),
    ).rejects.toThrow('ENOENT');
    await expect(fs.readFile(other, 'utf8')).resolves.toBe('other');
  });

  test('keeps a story id from the page inside the failures directory', async () => {
    const commands = getCommands({ diagnostics: { dir } });

    const [file] = await commands.__storycap_writeDiagnostics(
      project('../..'),
      { ...story, id: '../../escape' },
      [report('x')],
    );

    expect(path.relative(path.join(dir, 'failures'), file)).toBe(
      path.join('..___', '.._.._escape', 'report.md'),
    );
  });

  test('refuses a file name storycap does not write', async () => {
    const commands = getCommands({ diagnostics: { dir } });

    await expect(
      commands.__storycap_writeDiagnostics(project(''), story, [
        { name: '../evil.sh', content: 'x', encoding: 'utf8' },
      ]),
    ).rejects.toThrow('Cannot write "../evil.sh"');
    await expect(fs.readdir(dir)).resolves.toEqual([]);
  });

  test('touches nothing when failure diagnostics are turned off', async () => {
    const storyDir = path.join(dir, 'failures', 'example--primary');
    await fs.mkdir(storyDir, { recursive: true });
    const commands = getCommands({ diagnostics: { dir, failures: false } });

    await expect(
      commands.__storycap_prepareDiagnostics(project(''), story),
    ).resolves.toBe(false);
    await expect(fs.access(storyDir)).resolves.toBeUndefined();
    await expect(
      commands.__storycap_writeDiagnostics(project(''), story, [report('x')]),
    ).rejects.toThrow('Failure diagnostics are turned off.');
  });
});

describe('__storycap_readRepeatEnvironment', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('returns STORYCAP_REPEAT and STORYCAP_CPU_SLOWDOWN from the Vitest process', async () => {
    vi.stubEnv('STORYCAP_REPEAT', '5');
    vi.stubEnv('STORYCAP_CPU_SLOWDOWN', undefined);

    await expect(
      getCommands().__storycap_readRepeatEnvironment({}),
    ).resolves.toEqual({ repeat: '5', cpuSlowdown: undefined });
  });
});

describe('__storycap_prepareRepeat and __storycap_writeRepeatReport', () => {
  let dir: string;
  let output: string;
  const story = {
    id: 'example--primary',
    name: 'Primary',
    file: 'Example.stories.tsx',
    displayName: 'Primary',
    testName: '',
  };
  const project = (name: string) => ({ project: { name } });
  const report = (content: string) => ({
    name: 'report.md',
    content,
    encoding: 'utf8',
  });

  beforeEach(async () => {
    startNewRun();
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-repeat-'));
    output = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-output-'));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(output, { recursive: true, force: true });
  });

  test('resolves a path for each capture under repeat, by project, in the format of the screenshot', async () => {
    const commands = getCommands({
      diagnostics: { dir },
      output: { dir: output, file: '[name].jpg' },
    });

    const paths = await commands.__storycap_prepareRepeat(
      project('storybook (chromium)'),
      { ...story, testName: 'has a child' },
      3,
    );

    const storyDir = path.join(
      dir,
      'repeat',
      'storybook (chromium)',
      'example--primary--has a child',
    );
    expect(paths).toEqual([
      path.join(storyDir, 'capture-01.jpg'),
      path.join(storyDir, 'capture-02.jpg'),
      path.join(storyDir, 'capture-03.jpg'),
    ]);
    await expect(fs.readdir(output)).resolves.toEqual([]);
  });

  test('lets a capture be taken beside each path it resolves and moved onto it', async () => {
    const commands = getCommands({ diagnostics: { dir } });
    const [capture] = await commands.__storycap_prepareRepeat(
      project(''),
      story,
      1,
    );
    const temporary = path.join(path.dirname(capture), '.storycap-1.tmp');

    await commands.__storycap_takeScreenshot(
      {
        page: {
          viewportSize: () => ({ width: 100, height: 100 }),
          evaluate: async () => {},
          locator: () => ({
            boundingBox: async () => ({ x: 0, y: 0, width: 100, height: 100 }),
          }),
          screenshot: async () => Buffer.from('captured'),
        },
      },
      temporary,
      { fullPage: false },
    );
    await commands.__storycap_moveScreenshot({}, temporary, capture);

    expect(await fs.readFile(capture, 'utf8')).toBe('captured');
  });

  test('pads the capture number to the width of the count', async () => {
    const commands = getCommands({ diagnostics: { dir } });

    const paths: string[] = await commands.__storycap_prepareRepeat(
      project(''),
      story,
      100,
    );

    expect(path.basename(paths[0]!)).toBe('capture-001.png');
    expect(path.basename(paths[99]!)).toBe('capture-100.png');
  });

  test('removes what an earlier repeated capture left for the story only', async () => {
    const commands = getCommands({ diagnostics: { dir } });
    const [old] = await commands.__storycap_writeRepeatReport(
      project(''),
      story,
      [report('old')],
    );
    const [other] = await commands.__storycap_writeRepeatReport(
      project(''),
      { ...story, id: 'example--secondary' },
      [report('other')],
    );
    const failure = path.join(dir, 'failures', 'example--primary');
    await fs.mkdir(failure, { recursive: true });

    await commands.__storycap_prepareRepeat(project(''), story, 2);

    await expect(fs.access(old)).rejects.toThrow('ENOENT');
    await expect(fs.readFile(other, 'utf8')).resolves.toBe('other');
    await expect(fs.access(failure)).resolves.toBeUndefined();
  });

  test('keeps a story id from the page inside the repeat directory', async () => {
    const commands = getCommands({ diagnostics: { dir } });

    const [file] = await commands.__storycap_prepareRepeat(
      project('../..'),
      { ...story, id: '../../escape' },
      2,
    );

    expect(path.relative(path.join(dir, 'repeat'), file)).toBe(
      path.join('..___', '.._.._escape', 'capture-01.png'),
    );
  });

  test.each([0, 101, 2.5, Number.NaN])(
    'refuses a count of %s',
    async (count) => {
      const commands = getCommands({ diagnostics: { dir } });

      await expect(
        commands.__storycap_prepareRepeat(project(''), story, count),
      ).rejects.toThrow(`Cannot capture a story ${count} times`);
    },
  );

  test('writes the report and resolves its paths', async () => {
    const commands = getCommands({ diagnostics: { dir } });

    const paths = await commands.__storycap_writeRepeatReport(
      project(''),
      story,
      [
        report('# report'),
        { name: 'report.json', content: '{}', encoding: 'utf8' },
      ],
    );

    const storyDir = path.join(dir, 'repeat', 'example--primary');
    expect(paths).toEqual([
      path.join(storyDir, 'report.md'),
      path.join(storyDir, 'report.json'),
    ]);
    await expect(fs.readFile(paths[0], 'utf8')).resolves.toBe('# report');
  });

  test.each([
    { name: '../evil.sh', content: 'x', encoding: 'utf8' },
    { name: 'capture-01.png', content: 'x', encoding: 'utf8' },
    { name: 'report.md', content: 'x', encoding: 'base64' },
  ])('refuses to write $name as $encoding', async (file) => {
    const commands = getCommands({ diagnostics: { dir } });

    await expect(
      commands.__storycap_writeRepeatReport(project(''), story, [file]),
    ).rejects.toThrow(`Cannot write ${JSON.stringify(file.name)}`);
    await expect(fs.readdir(dir)).resolves.toEqual([]);
  });
});

describe('__storycap_prepareRecord and __storycap_writeRecord', () => {
  let dir: string;
  const story = {
    id: 'example--primary',
    name: 'Primary',
    file: 'Example.stories.tsx',
    displayName: 'Primary',
    testName: '',
  };
  const project = (name: string) => ({ project: { name } });

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storycap-records-'));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await fs.rm(dir, { recursive: true, force: true });
  });

  test('writes nothing unless the option or STORYCAP_RECORDS turns records on', async () => {
    vi.stubEnv('STORYCAP_RECORDS', undefined);
    const commands = getCommands({ diagnostics: { dir } });

    await expect(
      commands.__storycap_prepareRecord(project(''), story),
    ).resolves.toBe(false);
    await expect(
      commands.__storycap_writeRecord(project(''), story, '{}'),
    ).rejects.toThrow('Capture records are turned off.');
    await expect(fs.readdir(dir)).resolves.toEqual([]);
  });

  test.each([
    { option: true, env: undefined, expected: true },
    { option: false, env: '1', expected: true },
    { option: true, env: '0', expected: false },
    { option: undefined, env: '', expected: false },
  ])(
    'reads records $option with STORYCAP_RECORDS=$env as $expected',
    async ({ option, env, expected }) => {
      vi.stubEnv('STORYCAP_RECORDS', env);
      const commands = getCommands({
        diagnostics: { dir, ...(option != null && { records: option }) },
      });

      await expect(
        commands.__storycap_prepareRecord(project(''), story),
      ).resolves.toBe(expected);
      const plugin = storycap({
        diagnostics: { dir, ...(option != null && { records: option }) },
      }) as any;
      expect(plugin.config().test.provide).toEqual({
        storycapRecords: expected,
      });
    },
  );

  test('writes one file per story under records, by project, replacing an earlier one', async () => {
    const commands = getCommands({ diagnostics: { dir, records: true } });
    const child = { ...story, testName: 'has a child' };

    await commands.__storycap_writeRecord(
      project('storybook (chromium)'),
      child,
      'old',
    );
    const file = await commands.__storycap_writeRecord(
      project('storybook (chromium)'),
      child,
      '{"status":"captured"}\n',
    );

    expect(file).toBe(
      path.join(
        dir,
        'records',
        'storybook (chromium)',
        'example--primary--has a child.json',
      ),
    );
    await expect(fs.readFile(file, 'utf8')).resolves.toBe(
      '{"status":"captured"}\n',
    );
  });

  test('removes the record of an earlier run when records are on, and keeps it when they are off', async () => {
    const file = await getCommands({
      diagnostics: { dir, records: true },
    }).__storycap_writeRecord(project(''), story, '{}');

    vi.stubEnv('STORYCAP_RECORDS', '0');
    await getCommands({
      diagnostics: { dir, records: true },
    }).__storycap_prepareRecord(project(''), story);
    await expect(fs.readFile(file, 'utf8')).resolves.toBe('{}');

    vi.stubEnv('STORYCAP_RECORDS', '1');
    await expect(
      getCommands({ diagnostics: { dir } }).__storycap_prepareRecord(
        project(''),
        story,
      ),
    ).resolves.toBe(true);
    await expect(fs.access(file)).rejects.toThrow('ENOENT');
  });

  test('keeps a story id from the page inside the records directory', async () => {
    const commands = getCommands({ diagnostics: { dir, records: true } });

    const file = await commands.__storycap_writeRecord(
      project('../..'),
      { ...story, id: '../../escape' },
      '{}',
    );

    expect(path.relative(path.join(dir, 'records'), file)).toBe(
      path.join('..___', '.._.._escape.json'),
    );
  });
});
