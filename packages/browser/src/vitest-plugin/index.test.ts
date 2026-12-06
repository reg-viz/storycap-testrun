import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import storycap from './index';

type Viewport = { width: number; height: number };
type Styles = { iframe: string; wrapper: string };

const getCommands = (options?: Parameters<typeof storycap>[0]) => {
  const plugin = storycap(options) as any;
  return plugin.config().test.browser.commands;
};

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

    await commands.__storycap_prepareViewport(context);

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
      width: 375,
      height: 800,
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

    await commands.__storycap_prepareViewport(context, { height: 800 });

    expect(context.page.setViewportSize).toHaveBeenCalledWith({
      width: 1366,
      height: 800,
    });
  });

  test('partial override falls back to the page viewport without a plugin viewport', async () => {
    const commands = getCommands();
    const context = createMockContext({ width: 1280, height: 720 });

    await commands.__storycap_prepareViewport(context, { height: 800 });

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

    await commands.__storycap_prepareViewport(context, { height: 600 });

    expect(context.page.setViewportSize).not.toHaveBeenCalled();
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
      commands.__storycap_prepareViewport(context, { width: -100 }),
    ).rejects.toThrow('Screen width and height values must be positive');
    await commands.__storycap_restoreViewport(context);

    expect(context.page.viewportSize()).toEqual({ width: 1280, height: 720 });

    await commands.__storycap_prepareViewport(context, { width: 400 });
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
      commands.__storycap_prepareViewport(context, { width: -100 }),
    ).rejects.toThrow('rejected size');
  });

  test('restoreViewport undoes an override resize', async () => {
    const commands = getCommands({
      viewport: { width: 1366, height: 600 },
    });
    const context = createMockContext({ width: 1366, height: 600 });

    await commands.__storycap_prepareViewport(context, { height: 800 });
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

    await commands.__storycap_prepareViewport(context);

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

    await commands.__storycap_prepareViewport(context, { height: 800 });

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

    await commands.__storycap_prepareViewport(context, { height: 800 });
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
  test('warns once for a file name that selects no image format', async () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const resolve = (file: string) =>
      getCommands({
        output: { dir: '/out', file },
      }).resolveScreenshotFilepath({}, { id: 'a', name: 'A', file: 'a' });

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
        {},
        { id: 'a', name: 'A', file: '../shared/a.stories.tsx' },
      ),
    ).rejects.toThrow(
      'Screenshot path "/shared/a.stories.tsx/A.png" falls outside `output.dir` "/out"',
    );
  });

  describe('when output.dir is not set', () => {
    const story = { id: 'a', name: 'A', file: 'a.stories.tsx' };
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
        story,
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
      const plugin = storycap() as any;
      plugin.configureVitest({ vitest: { onTestsRerun } });
      const commands = plugin.config().test.browser.commands;
      const rerun = commandContext('rerun', '/repo/packages/rerun');

      await commands.resolveScreenshotFilepath(rerun, story);
      onTestsRerun.mock.calls[0]![0]();
      await commands.resolveScreenshotFilepath(rerun, story);
      expect(consoleWarn).toHaveBeenCalledTimes(2);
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
    const plugin = storycap() as any;
    plugin.configureVitest({ vitest: { onTestsRerun } });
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
