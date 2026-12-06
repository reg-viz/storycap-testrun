/**
 * What the page showed right before a capture, for the checks that warn about
 * a capture which passed but may be wrong
 */
export type CaptureContent = {
  /**
   * `null` when something in the page is visible. Otherwise the element the
   * story renders into, as a selector (`#storybook-root`, or `body > div`
   * for the bare `div` Storybook's composed stories render into), and the
   * number of elements inside it.
   */
  empty: { root: string; elements: number } | null;
  /**
   * Images that failed to load, by URL, and web fonts that failed to load,
   * as `font "<family>"`
   */
  failed: string[];
  /** The origin of the page, which the URLs of its own files start with */
  origin: string;
};

/**
 * Runs in the page right before a capture. The node package passes its source
 * to Playwright's `page.evaluate`, so it must not use anything defined outside
 * its own body, imports and module constants included.
 */
export const inspectCapture = async (): Promise<CaptureContent> => {
  // Storybook's composed stories, as `@storybook/addon-vitest` runs them,
  // render into a bare `div` appended to `body`.
  const bare = document.body.querySelector(
    ':scope > div:not([id]):not([class])',
  );
  const root =
    document.querySelector('#storybook-root') ??
    document.querySelector('#root') ??
    bare ??
    document.body;
  const rootSelector =
    root === bare
      ? 'body > div'
      : root.id === ''
        ? 'body'
        : `#${CSS.escape(root.id)}`;

  // Computed colors carry an alpha only when it is not 1: `rgba(r, g, b, a)`
  // or `color(… / a)`. An opaque `rgb(255, 0, 0)` ends in `, 0)` too.
  const isTransparent = (color: string): boolean =>
    color === 'transparent' ||
    /^rgba\([^,]*,[^,]*,[^,]*,\s*0(?:\.0+)?\)$/.test(color) ||
    /\/\s*0(?:\.0+)?\)$/.test(color);

  const isOnPage = (rect: DOMRect): boolean =>
    rect.width > 0 &&
    rect.height > 0 &&
    rect.right + window.scrollX > 0 &&
    rect.bottom + window.scrollY > 0;

  // Whether an ancestor without width or height clips what overflows it. A
  // fixed element is placed against the viewport and escapes its ancestors.
  const isClipped = (node: Node): boolean => {
    let child = node instanceof Element ? node : null;
    for (
      let current = node.parentElement;
      current != null && current !== document.body;
      child = current, current = current.parentElement
    ) {
      if (child != null && getComputedStyle(child).position === 'fixed') {
        return false;
      }
      const rect = current.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        continue;
      }
      const { display, overflowX, overflowY } = getComputedStyle(current);
      if (
        display !== 'contents' &&
        (overflowX !== 'visible' || overflowY !== 'visible')
      ) {
        return true;
      }
    }
    return false;
  };

  // An element with `display: contents` has no box, which `checkVisibility`
  // reports as hidden, so its nearest ancestor with one is asked instead.
  const isShown = (element: Element): boolean => {
    let boxed: Element | null = element;
    while (
      boxed != null &&
      boxed !== document.body &&
      getComputedStyle(boxed).display === 'contents'
    ) {
      boxed = boxed.parentElement;
    }
    return (
      boxed == null ||
      typeof boxed.checkVisibility !== 'function' ||
      boxed.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    );
  };

  // Elements that show something of their own at any size.
  const replaced = new Set([
    'audio',
    'button',
    'canvas',
    'embed',
    'hr',
    'iframe',
    'img',
    'input',
    'meter',
    'object',
    'progress',
    'select',
    'svg',
    'textarea',
    'video',
  ]);

  const paints = (element: Element): boolean => {
    if (
      !isOnPage(element.getBoundingClientRect()) ||
      !isShown(element) ||
      isClipped(element)
    ) {
      return false;
    }
    // A custom element or a shadow host may draw in a shadow root, which a
    // closed one keeps out of reach.
    if (
      replaced.has(element.localName) ||
      element.localName.includes('-') ||
      element.shadowRoot != null
    ) {
      return true;
    }
    const style = getComputedStyle(element);
    if (
      !isTransparent(style.backgroundColor) ||
      style.backgroundImage !== 'none' ||
      style.boxShadow !== 'none' ||
      (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0)
    ) {
      return true;
    }
    for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
      const width = parseFloat(style.getPropertyValue(`border-${side}-width`));
      const borderStyle = style.getPropertyValue(`border-${side}-style`);
      if (
        width > 0 &&
        borderStyle !== 'none' &&
        borderStyle !== 'hidden' &&
        !isTransparent(style.getPropertyValue(`border-${side}-color`))
      ) {
        return true;
      }
    }
    return ['::before', '::after'].some((pseudo) => {
      const { content } = getComputedStyle(element, pseudo);
      return content !== 'none' && content !== 'normal';
    });
  };

  const showsText = (node: Node): boolean => {
    const parent = node.parentElement;
    if (
      (node.textContent ?? '').trim() === '' ||
      parent == null ||
      ['script', 'style', 'noscript', 'template', 'title'].includes(
        parent.localName,
      ) ||
      !isShown(parent) ||
      isClipped(node)
    ) {
      return false;
    }
    const range = document.createRange();
    range.selectNodeContents(node);
    return isOnPage(range.getBoundingClientRect());
  };

  // The whole body, not only the story root, so that a portal counts. A page
  // too large to walk counts as showing something.
  const walker = document.createTreeWalker(
    document.body,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
  );
  let visible = false;
  let walked = 0;
  for (
    let node = walker.nextNode();
    node != null && !visible;
    node = walker.nextNode()
  ) {
    walked += 1;
    visible =
      walked > 20_000 ||
      (node.nodeType === Node.TEXT_NODE
        ? showsText(node)
        : paints(node as Element));
  }

  const failed: string[] = [];
  for (const image of Array.from(document.images)) {
    const src = image.currentSrc || image.src;
    if (src === '' || !image.complete || image.naturalWidth > 0) {
      continue;
    }
    // An SVG without a size of its own also has no natural width, but it
    // decodes.
    try {
      await image.decode();
    } catch {
      failed.push(src);
    }
  }
  for (const font of Array.from(document.fonts)) {
    if (font.status === 'error') {
      failed.push(`font "${font.family.replace(/^["']|["']$/g, '')}"`);
    }
  }

  return {
    empty: visible
      ? null
      : { root: rootSelector, elements: root.querySelectorAll('*').length },
    failed,
    origin: window.location.origin,
  };
};
