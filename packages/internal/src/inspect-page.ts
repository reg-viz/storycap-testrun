/**
 * An element as failure diagnostics record it
 */
export type ObservedElement = {
  /**
   * A CSS selector for the element, built from its id, `data-testid`,
   * classes and position among its siblings, at most five levels deep
   */
  selector: string;
  /** The start of the element's text, when it has any */
  text?: string;
};

/**
 * Changes of one kind to one element during the observation
 */
export type ObservedMutation = {
  /**
   * `added` and `removed` for child elements, `attribute` for an attribute,
   * `text` for its text
   */
  kind: 'added' | 'removed' | 'attribute' | 'text';
  /** Selector of the element whose children, attribute or text changed */
  target: string;
  /** The added or removed element, as its tag, id and classes */
  node?: string;
  /** The changed attribute */
  attribute?: string;
  count: number;
};

/**
 * An animation that was running at the end of the observation
 */
export type ObservedAnimation = {
  type: 'CSSAnimation' | 'CSSTransition' | 'Animation';
  /**
   * The `@keyframes` name of a CSS animation, the property of a CSS
   * transition, or the `id` of another animation
   */
  name: string;
  target: ObservedElement | null;
  iterations: number | 'infinite';
};

/**
 * What changed in the page while it was recorded
 */
export type PageActivity = {
  /** The most frequent changes first, at most 50 */
  mutations: ObservedMutation[];
  /** Every change, including those left out of `mutations` */
  mutationCount: number;
  animations: ObservedAnimation[];
};

/**
 * A part of the page where two frames differ, in CSS pixels from the top
 * left of the frame
 */
export type FrameRegion = {
  x: number;
  y: number;
  width: number;
  height: number;
  /** The innermost elements that overlap the region most, at most three */
  elements: ObservedElement[];
};

/**
 * Where two frames differ
 */
export type FrameComparison = {
  /** The size of each frame in image pixels */
  sizes: { width: number; height: number }[];
  /** The largest regions first, at most ten */
  regions: FrameRegion[];
  /** Every region, including those left out of `regions` */
  regionCount: number;
  /**
   * Whether the elements of every listed region were looked up, which the
   * comparison's time budget can cut short
   */
  elementsComplete: boolean;
};

/**
 * The text of one element, from its own text nodes
 */
export type ObservedText = {
  /**
   * A selector for the element, as in `ObservedElement`, followed by ` (2)`,
   * ` (3)` and so on for later elements with the same selector
   */
  selector: string;
  /** Its text with whitespace collapsed, at most 200 characters */
  text: string;
};

/**
 * What `inspectPage` does: start recording changes, finish recording and
 * return them, read the text of the elements in the page, or compare two
 * frames (base64 images of type `mime`)
 */
export type InspectPageRequest =
  | { type: 'start' }
  | { type: 'finish' }
  | { type: 'text' }
  | {
      type: 'compare';
      frames: string[];
      mime: string;
      scale: 'css' | 'device';
      /** Whether the frames show the whole page rather than the viewport */
      fullPage: boolean;
      /**
       * Milliseconds the comparison may take; past them, regions are listed
       * without the elements there
       */
      budget: number;
    };

/**
 * What `inspectPage` resolves with for each request
 */
export type InspectPageResult<R extends InspectPageRequest> = R extends {
  type: 'start';
}
  ? null
  : R extends { type: 'finish' }
    ? PageActivity
    : R extends { type: 'text' }
      ? ObservedText[]
      : FrameComparison;

/**
 * Runs in the page to diagnose a failed capture. The node package passes its
 * source to Playwright's `page.evaluate`, so it must not use anything defined
 * outside its own body, imports and module constants included.
 */
export const inspectPage = async (
  request: InspectPageRequest,
): Promise<PageActivity | FrameComparison | ObservedText[] | null> => {
  const stateKey = '__storycapPageActivity';
  type Recording = {
    observer: MutationObserver;
    record: (records: MutationRecord[]) => void;
    changes: Map<string, ObservedMutation>;
    total: () => number;
  };
  const globals = window as unknown as Record<string, Recording | undefined>;

  const selectorOf = (element: Element): string => {
    const parts: string[] = [];
    for (
      let current: Element | null = element;
      current != null && parts.length < 5;
      current = current.parentElement
    ) {
      const tag = current.localName;
      if (current.id !== '') {
        parts.unshift(`#${CSS.escape(current.id)}`);
        break;
      }
      const testId = current.getAttribute('data-testid');
      if (testId != null) {
        parts.unshift(`${tag}[data-testid=${JSON.stringify(testId)}]`);
        break;
      }
      if (current === document.body || current === document.documentElement) {
        parts.unshift(tag);
        break;
      }
      let part =
        tag +
        Array.from(current.classList)
          .slice(0, 2)
          .map((name) => `.${CSS.escape(name)}`)
          .join('');
      const siblings = Array.from(current.parentElement?.children ?? []).filter(
        (sibling) => sibling.localName === tag,
      );
      if (siblings.length > 1) {
        part += `:nth-of-type(${siblings.indexOf(current) + 1})`;
      }
      parts.unshift(part);
    }
    return parts.join(' > ');
  };

  const describe = (element: Element): ObservedElement => {
    const text = (element.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    return text === ''
      ? { selector: selectorOf(element) }
      : { selector: selectorOf(element), text };
  };

  const labelOf = (element: Element): string =>
    element.id === ''
      ? element.localName +
        Array.from(element.classList)
          .slice(0, 2)
          .map((name) => `.${CSS.escape(name)}`)
          .join('')
      : `${element.localName}#${CSS.escape(element.id)}`;

  if (request.type === 'text') {
    // Two elements share a selector when they sit deeper than the five
    // levels it names, or share an id or `data-testid`; the later ones are
    // numbered so that each keeps its own text.
    const texts = new Map<string, string>();
    const seen = new Map<string, number>();
    const elements = Array.from(document.body?.querySelectorAll('*') ?? []);
    for (const element of elements.slice(0, 10_000)) {
      if (
        ['script', 'style', 'noscript', 'template'].includes(element.localName)
      ) {
        continue;
      }
      const own = Array.from(element.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (own === '') {
        continue;
      }
      const selector = selectorOf(element);
      const occurrence = (seen.get(selector) ?? 0) + 1;
      seen.set(selector, occurrence);
      texts.set(
        occurrence === 1 ? selector : `${selector} (${occurrence})`,
        own.slice(0, 200),
      );
    }
    return Array.from(texts, ([selector, text]) => ({ selector, text }));
  }

  if (request.type === 'start') {
    globals[stateKey]?.observer.disconnect();
    const changes = new Map<string, ObservedMutation>();
    let total = 0;
    const add = (change: Omit<ObservedMutation, 'count'>) => {
      total += 1;
      const key = [
        change.kind,
        change.target,
        change.node ?? '',
        change.attribute ?? '',
      ].join('\u0000');
      const existing = changes.get(key);
      if (existing != null) {
        existing.count += 1;
      } else if (changes.size < 1000) {
        changes.set(key, { ...change, count: 1 });
      }
    };
    // Bounded in time and size, since `finish` never comes when the test
    // is aborted during the observation or `start` reaches the page after
    // storycap stopped waiting, and the observer would then keep recording
    // the stories rendered after it.
    const startedAt = performance.now();
    const record = (records: MutationRecord[]) => {
      if (performance.now() - startedAt > 10_000) {
        observer.disconnect();
        return;
      }
      for (const mutation of records) {
        const element =
          mutation.target instanceof Element
            ? mutation.target
            : mutation.target.parentElement;
        if (element == null) {
          continue;
        }
        // Read when the change is delivered, while a removed node's parent is
        // still in the page.
        const target = selectorOf(element);
        if (mutation.type === 'attributes') {
          add({
            kind: 'attribute',
            target,
            attribute: mutation.attributeName ?? '',
          });
        } else if (mutation.type === 'characterData') {
          add({ kind: 'text', target });
        } else {
          for (const [kind, nodes] of [
            ['added', mutation.addedNodes],
            ['removed', mutation.removedNodes],
          ] as const) {
            for (const node of Array.from(nodes)) {
              if (node instanceof Element) {
                add({ kind, target, node: labelOf(node) });
              } else if (node.nodeType === Node.TEXT_NODE) {
                add({ kind: 'text', target });
              }
            }
          }
        }
      }
    };
    const observer = new MutationObserver(record);
    observer.observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    globals[stateKey] = { observer, record, changes, total: () => total };
    return null;
  }

  if (request.type === 'finish') {
    const recording = globals[stateKey];
    delete globals[stateKey];
    if (recording == null) {
      throw new Error('Changes to the page were not being recorded.');
    }
    recording.record(recording.observer.takeRecords());
    recording.observer.disconnect();
    const animations = document
      .getAnimations()
      .filter((animation) => animation.playState === 'running')
      .slice(0, 50)
      .map((animation): ObservedAnimation => {
        const effect =
          animation.effect instanceof KeyframeEffect ? animation.effect : null;
        const iterations = animation.effect?.getTiming().iterations ?? 1;
        let type: ObservedAnimation['type'] = 'Animation';
        let name = animation.id;
        if (animation instanceof CSSAnimation) {
          type = 'CSSAnimation';
          name = animation.animationName;
        } else if (animation instanceof CSSTransition) {
          type = 'CSSTransition';
          name = animation.transitionProperty;
        }
        const target = effect?.target ?? null;
        const observed = target == null ? null : describe(target);
        if (observed != null && effect?.pseudoElement != null) {
          observed.selector += effect.pseudoElement;
        }
        return {
          type,
          name,
          target: observed,
          iterations: iterations === Infinity ? 'infinite' : iterations,
        };
      });
    return {
      mutations: [...recording.changes.values()]
        .sort((a, b) => b.count - a.count)
        .slice(0, 50),
      mutationCount: recording.total(),
      animations,
    };
  }

  const { frames, mime, scale, fullPage, budget } = request;
  const startedAt = performance.now();
  // The comparison runs without yielding, so the caller's timer cannot stop
  // it: it stops itself.
  let cut = false;
  const overBudget = () => {
    cut ||= performance.now() - startedAt > budget;
    return cut;
  };
  const images = await Promise.all(
    frames.map(
      (data, index) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const image = new Image();
          image.onload = () => {
            resolve(image);
          };
          image.onerror = () => {
            reject(new Error(`Could not decode frame ${index + 1}.`));
          };
          image.src = `data:${mime};base64,${data}`;
        }),
    ),
  );
  const ratio = scale === 'device' ? window.devicePixelRatio : 1;
  const cssWidth = Math.ceil(
    Math.max(...images.map((image) => image.naturalWidth)) / ratio,
  );
  const cssHeight = Math.ceil(
    Math.max(...images.map((image) => image.naturalHeight)) / ratio,
  );
  // Compared at CSS pixels, and smaller still for a large page, which keeps
  // the canvases within memory. Two identical frames still scale to
  // identical pixels.
  const shrink = Math.max(1, Math.sqrt((cssWidth * cssHeight) / 4_000_000));
  const width = Math.max(1, Math.ceil(cssWidth / shrink));
  const height = Math.max(1, Math.ceil(cssHeight / shrink));
  const pixels = images.map((image) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context == null) {
      throw new Error('Could not create a canvas to compare the frames.');
    }
    // A smaller frame leaves the rest transparent, so a change of size shows
    // as a differing region too.
    context.drawImage(
      image,
      0,
      0,
      image.naturalWidth / ratio / shrink,
      image.naturalHeight / ratio / shrink,
    );
    return context.getImageData(0, 0, width, height).data;
  });
  const [first, second] = pixels;
  if (first == null || second == null) {
    throw new Error('Two frames are needed for a comparison.');
  }

  const cell = 8;
  const columns = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const marked = new Uint8Array(columns * rows);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      if (
        first[index] !== second[index] ||
        first[index + 1] !== second[index + 1] ||
        first[index + 2] !== second[index + 2] ||
        first[index + 3] !== second[index + 3]
      ) {
        marked[Math.floor(y / cell) * columns + Math.floor(x / cell)] = 1;
      }
    }
  }

  // Groups touching cells, diagonals included, into one box each.
  const boxes: Omit<FrameRegion, 'elements'>[] = [];
  const seen = new Uint8Array(marked.length);
  for (let start = 0; start < marked.length; start += 1) {
    if (marked[start] !== 1 || seen[start] === 1) {
      continue;
    }
    seen[start] = 1;
    const stack = [start];
    let left = columns;
    let top = rows;
    let right = 0;
    let bottom = 0;
    for (let current = stack.pop(); current != null; current = stack.pop()) {
      const column = current % columns;
      const row = (current - column) / columns;
      left = Math.min(left, column);
      right = Math.max(right, column);
      top = Math.min(top, row);
      bottom = Math.max(bottom, row);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nextColumn = column + dx;
          const nextRow = row + dy;
          if (
            nextColumn < 0 ||
            nextRow < 0 ||
            nextColumn >= columns ||
            nextRow >= rows
          ) {
            continue;
          }
          const next = nextRow * columns + nextColumn;
          if (marked[next] === 1 && seen[next] !== 1) {
            seen[next] = 1;
            stack.push(next);
          }
        }
      }
    }
    const x = Math.floor(left * cell * shrink);
    const y = Math.floor(top * cell * shrink);
    boxes.push({
      x,
      y,
      width: Math.min(cssWidth, Math.ceil((right + 1) * cell * shrink)) - x,
      height: Math.min(cssHeight, Math.ceil((bottom + 1) * cell * shrink)) - y,
    });
  }
  boxes.sort((a, b) => b.width * b.height - a.width * a.height);

  // Where the frames start in the page: at the viewport for a viewport
  // capture; for a full-page one at the top of the document, or at the body
  // when the frames are the body's box, as the browser package captures a
  // page that fits the viewport.
  let originX = window.scrollX;
  let originY = window.scrollY;
  if (fullPage) {
    originX = 0;
    originY = 0;
    const body = document.body?.getBoundingClientRect();
    // Either frame: the body may have grown or shrunk between the two.
    if (
      body != null &&
      images.some(
        (image) =>
          Math.abs(body.width - image.naturalWidth / ratio) <= 1 &&
          Math.abs(body.height - image.naturalHeight / ratio) <= 1,
      )
    ) {
      originX = body.left + window.scrollX;
      originY = body.top + window.scrollY;
    }
  }
  const placed: {
    element: Element;
    x: number;
    y: number;
    width: number;
    height: number;
  }[] = [];
  for (const element of Array.from(
    document.body?.querySelectorAll('*') ?? [],
  ).slice(0, 10_000)) {
    if (overBudget()) {
      break;
    }
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      placed.push({
        element,
        x: rect.left + window.scrollX - originX,
        y: rect.top + window.scrollY - originY,
        width: rect.width,
        height: rect.height,
      });
    }
  }
  const regions = boxes.slice(0, 10).map((box): FrameRegion => {
    if (overBudget()) {
      return { ...box, elements: [] };
    }
    const overlap = (entry: (typeof placed)[number]) =>
      Math.max(
        0,
        Math.min(entry.x + entry.width, box.x + box.width) -
          Math.max(entry.x, box.x),
      ) *
      Math.max(
        0,
        Math.min(entry.y + entry.height, box.y + box.height) -
          Math.max(entry.y, box.y),
      );
    const hits = placed.filter((entry) => overlap(entry) > 0).slice(0, 2000);
    // An element with a hit inside it is not innermost; marking the
    // ancestors of each hit keeps this linear in the depth of the page.
    const outer = new Set<Element>();
    for (const { element } of hits) {
      for (
        let parent = element.parentElement;
        parent != null && !outer.has(parent);
        parent = parent.parentElement
      ) {
        outer.add(parent);
      }
    }
    const innermost = hits.filter((entry) => !outer.has(entry.element));
    innermost.sort((a, b) => overlap(b) - overlap(a));
    return {
      ...box,
      elements: innermost.slice(0, 3).map((entry) => describe(entry.element)),
    };
  });

  return {
    sizes: images.map((image) => ({
      width: image.naturalWidth,
      height: image.naturalHeight,
    })),
    regions,
    regionCount: boxes.length,
    // With no region, running out while placing elements leaves nothing
    // unlooked-up.
    elementsComplete: !cut || boxes.length === 0,
  };
};
