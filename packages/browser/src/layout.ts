import type {
  ScreenshotAdapter,
  ScreenshotContext,
} from '@storycap-testrun/internal';

const LAYOUT_CLASSES: Record<string, string> = {
  centered: 'sb-main-centered',
  fullscreen: 'sb-main-fullscreen',
  padded: 'sb-main-padded',
};

const STYLE_ID = '::x-storycap-layout';
const ROOT_ATTRIBUTE = 'data-storycap-story-root';

/**
 * Finds the element the story renders into
 */
const findStoryRoot = (): Element | null =>
  // Storybook's composed story renders into a bare `div` it appends to `body`
  // for each story, without the `#storybook-root` id the layout CSS centers.
  // Earlier `div` children, such as the `previewBody` wrappers or a portal
  // root a decorator added once, carry a class or an id.
  document.body.querySelector(':scope > div:not([id]):not([class])');

/**
 * Lays the page out by the story's `layout` parameter as Storybook's preview
 * does, and returns a function that undoes it
 */
export const applyStoryLayout = (layout: unknown): (() => void) => {
  const { body } = document;
  // Storybook's preview uses `padded` for a story without `layout`, and only
  // `sb-show-main` for `none` or a value it does not know, `null` included.
  const resolved = layout === undefined ? 'padded' : layout;
  const layoutClass =
    typeof resolved === 'string' && Object.hasOwn(LAYOUT_CLASSES, resolved)
      ? LAYOUT_CLASSES[resolved]
      : undefined;
  const added = ['sb-show-main', layoutClass].filter(
    (name): name is string => name != null && !body.classList.contains(name),
  );
  body.classList.add(...added);

  // The body rules come with the Storybook CSS that `@storybook/addon-vitest`
  // puts on the page, but the root rules there select `#storybook-root`.
  const root = findStoryRoot();
  root?.setAttribute(ROOT_ATTRIBUTE, '');
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .sb-show-main.sb-main-centered > [${ROOT_ATTRIBUTE}] {
      box-sizing: border-box;
      margin: auto;
      padding: 1rem;
      max-height: 100%;
    }
  `;
  document.head.appendChild(style);

  return () => {
    body.classList.remove(...added);
    root?.removeAttribute(ROOT_ATTRIBUTE);
    style.remove();
  };
};

/**
 * Wraps an adapter so that each capture lays the story out by `layout` before
 * the hooks run, and undoes it when the capture ends, failed or not
 */
export const withStoryLayout = <
  Page,
  TestContext,
  Context extends ScreenshotContext,
>(
  adapter: ScreenshotAdapter<Page, TestContext, Context>,
  layout: unknown,
): ScreenshotAdapter<Page, TestContext, Context> => {
  let restore: (() => void) | undefined;
  return {
    ...adapter,
    prepareCapture: async (page, context, viewport) => {
      restore = applyStoryLayout(layout);
      await adapter.prepareCapture?.(page, context, viewport);
    },
    cleanupCapture: async (page, context) => {
      // Undone before the adapter's cleanup awaits a browser command: after an
      // abort the next story may reach its own prepare meanwhile, and a later
      // restore would take the body classes it found already in place.
      restore?.();
      restore = undefined;
      await adapter.cleanupCapture?.(page, context);
    },
  };
};
