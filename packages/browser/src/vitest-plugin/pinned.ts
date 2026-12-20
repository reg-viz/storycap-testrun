import type { BrowserCommandContext } from 'vitest/node';

type Frame = BrowserCommandContext['iframe'];

export type Size = { width: number; height: number };
export type Offset = { x: number; y: number };

export type Edges = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};

/**
 * What a single viewport-pinned element, `position: fixed` or a sticky one that
 * stays sticky, needs to be held at the place it has when the capture starts.
 */
export type PinnedFact = {
  /** Position in the browser-side element list, used to address it per chunk. */
  index: number;
  /** Used inset values in px, as the browser resolved them. */
  used: Edges;
  /**
   * Whether each *computed* inset is `auto`. Only CSS Typed OM reports this:
   * `getComputedStyle` resolves an omitted inset to a pixel value. `null` when
   * Typed OM is unavailable.
   */
  auto: { top: boolean; bottom: boolean; left: boolean; right: boolean } | null;
  /**
   * The element's effective `zoom`. Its insets are CSS px scaled by it, while
   * scroll offsets are px of the viewport.
   */
  zoom: number;
  /**
   * A sticky element, which keeps its insets: an axis with neither inset set
   * is left alone, since writing one would make the element sticky there.
   */
  sticky?: true;
};

/**
 * The scroll offsets the window can take. `min` is where the image of a
 * full-page capture starts: `0` unless the document scrolls from its end, as
 * a right-to-left one does horizontally, where it is negative.
 */
export type ScrollRange = { min: Offset; max: Offset };

/**
 * What `setupPinnedElements` found, and the token that `applyPinnedInsets` and
 * `restorePinnedElements` need to act on it.
 */
export type PinnedElements = {
  /**
   * Names this capture's state in the window. Another capture of the window
   * replaces the state, and a call with the token of an earlier one does
   * nothing, so that a capture cut off by a timeout cannot move or restore
   * the elements of the next story.
   */
  token: string;
  /**
   * Where the story left the page scrolled. Pinned elements are held where
   * this screen shows them, and the page is scrolled back here afterwards.
   */
  start: Offset;
  facts: PinnedFact[];
  /**
   * How far the window scrolls with the sticky elements held in place. Held, a sticky
   * element no longer draws its overflow where it would be stuck at the end
   * of the page. Scrolling there while it is still sticky would extend the
   * page by that overflow, and Firefox and WebKit keep that size afterwards.
   */
  range: ScrollRange;
};

/** Inline insets to apply for one chunk. `null` leaves that inset as it is. */
export type ChunkInsets = {
  index: number;
  top: number | null;
  bottom: number | null;
  left: number | null;
  right: number | null;
};

/**
 * Shifts the insets of one axis by `delta`, how far the chunk is scrolled
 * past the start, so that the element is painted where it is at the start.
 *
 * Only the insets the author set move: an `auto` one stays `auto`, so the
 * element keeps the size it has on screen. Setting the opposite inset as well
 * would turn an `auto` size into one stretched between the two insets, which
 * changes how percentage sizes inside it resolve. Without Typed OM both move,
 * which keeps the box where it is and its size too.
 */
const shiftAxis = (
  used: { lead: number; trail: number },
  auto: { lead: boolean; trail: boolean } | null,
  delta: number,
): { lead: number | null; trail: number | null } => {
  const lead = used.lead - delta;
  const trail = used.trail + delta;
  if (auto == null) {
    return { lead, trail };
  }
  // Neither inset set: the box sits at its static position, which the used
  // leading inset already holds.
  const moveLead = !auto.lead || auto.trail;
  return {
    lead: moveLead ? lead : null,
    trail: auto.trail ? null : trail,
  };
};

/**
 * Translates the scroll offset of one chunk into inline insets that hold the
 * element where it is at the scroll offset the capture started from.
 *
 * This matches Playwright's own full-page screenshot of a page, which the node
 * package takes: the page is painted beyond the viewport without scrolling
 * it, and a fixed element stays where the screen shows it, scrolled or not.
 * An element that overlaps only part of a chunk is placed across the clip
 * boundary, and each chunk paints its own slice; a chunk it does not overlap
 * paints none of it.
 */
export const computeChunkInsets = (
  fact: PinnedFact,
  { start, reached }: { start: Offset; reached: Offset },
): ChunkInsets => {
  const axis = (
    used: { lead: number; trail: number },
    auto: { lead: boolean; trail: boolean } | null,
    delta: number,
  ) =>
    fact.sticky === true && auto?.lead === true && auto.trail
      ? { lead: null, trail: null }
      : shiftAxis(used, auto, delta / fact.zoom);
  const vertical = axis(
    { lead: fact.used.top, trail: fact.used.bottom },
    fact.auto == null ? null : { lead: fact.auto.top, trail: fact.auto.bottom },
    reached.y - start.y,
  );
  const horizontal = axis(
    { lead: fact.used.left, trail: fact.used.right },
    fact.auto == null ? null : { lead: fact.auto.left, trail: fact.auto.right },
    reached.x - start.x,
  );
  return {
    index: fact.index,
    top: vertical.lead,
    bottom: vertical.trail,
    left: horizontal.lead,
    right: horizontal.trail,
  };
};

/**
 * Holds sticky elements where they are at the scroll offset the story left,
 * and measures the fixed ones.
 *
 * A sticky element is measured where it is stuck now, then turned into
 * `position: relative` offset to that same place, so it tiles across chunks
 * like any other content and is painted once. A `bottom: 0` element thus
 * stays stuck to the bottom of the screen the story left, as Playwright paints
 * it, and its slot in the flow stays empty. Only elements whose scroll port is
 * the document are touched, so a sticky table header inside its own scroll
 * container keeps behaving normally.
 *
 * A sticky element that is a scroll-state container (`container-type:
 * scroll-state`) is the exception: `position: relative` matches no
 * `scroll-state(stuck: …)` query, so it stays sticky and its insets move with
 * each chunk like a fixed element's, which keeps it stuck, or not, exactly as
 * on the screen the story left. One under an ancestor (or itself) with
 * `transform`, `filter` or the like is turned into `relative` as above.
 *
 * Fixed elements are probed by scrolling: one whose rect does not move with the
 * viewport — `position: fixed` under a `transform`, `filter` or `contain: paint`
 * ancestor — is not duplicated by stitching, so it is left alone.
 *
 * Elements inside open shadow roots are found too. A fixed `::before`,
 * `::after` or `::backdrop` cannot be styled inline, so its insets are set by
 * a rule in a constructed stylesheet that selects the element it belongs to
 * by a marker attribute. It has no rect to probe, so the ancestors that would
 * contain it are read instead.
 */
export const setupPinnedElements = async (
  frame: Frame,
  { viewport, token }: { viewport: Size; token: string },
): Promise<PinnedElements> =>
  frame.locator('body').evaluate(
    (body, { vw, vh, token }): PinnedElements => {
      const doc = body.ownerDocument;
      const view = doc.defaultView;
      if (view == null) {
        const none = { x: 0, y: 0 };
        return {
          token,
          start: none,
          facts: [],
          range: { min: none, max: none },
        };
      }
      const start = { x: view.scrollX, y: view.scrollY };
      const measureRange = (): ScrollRange => {
        const far = 1e7;
        view.scrollTo({ left: -far, top: -far, behavior: 'instant' });
        const min = { x: view.scrollX, y: view.scrollY };
        view.scrollTo({ left: far, top: far, behavior: 'instant' });
        const max = { x: view.scrollX, y: view.scrollY };
        view.scrollTo({ left: start.x, top: start.y, behavior: 'instant' });
        return { min, max };
      };

      // The element a node is drawn inside of, through slots and shadow hosts.
      const composedParent = (el: Element): Element | null => {
        if (el.assignedSlot != null) return el.assignedSlot;
        if (el.parentElement != null) return el.parentElement;
        const root = el.getRootNode();
        return root instanceof view.ShadowRoot ? root.host : null;
      };

      // `clip` and `visible` do not create a scroll port; `hidden` does, since
      // it is still programmatically scrollable.
      const scrollable = ['auto', 'scroll', 'hidden', 'overlay'];
      const hasOwnScrollPort = (el: Element): boolean => {
        for (let p = composedParent(el); p != null; p = composedParent(p)) {
          if (p === doc.body || p === doc.documentElement) break;
          const style = view.getComputedStyle(p);
          if (
            scrollable.includes(style.overflowX) ||
            scrollable.includes(style.overflowY)
          ) {
            return true;
          }
        }
        return false;
      };

      // Whether `position: fixed` inside this element is placed against it
      // and not the viewport.
      const containsFixed = (style: CSSStyleDeclaration): boolean =>
        [
          style.transform,
          style.translate,
          style.rotate,
          style.scale,
          style.perspective,
          style.filter,
          style.backdropFilter,
        ].some((value) => value !== '' && value !== 'none') ||
        /\b(layout|paint|strict|content)\b/.test(style.contain) ||
        /\b(transform|perspective|filter|backdrop-filter|layout|paint)\b/.test(
          style.willChange,
        ) ||
        style.contentVisibility === 'auto';
      const fixedPseudoIsContained = (el: Element): boolean => {
        for (let p: Element | null = el; p != null; p = composedParent(p)) {
          if (containsFixed(view.getComputedStyle(p))) return true;
        }
        return false;
      };

      // A sticky element that is a scroll-state container has descendants
      // styled by whether it is stuck, and only a sticky box matches that.
      const isScrollStateContainer = (el: Element): boolean =>
        view
          .getComputedStyle(el)
          .getPropertyValue('container-type')
          .split(/\s+/)
          .includes('scroll-state');

      const sticky: HTMLElement[] = [];
      const keptSticky: HTMLElement[] = [];
      const fixed: HTMLElement[] = [];
      const pseudos: { el: HTMLElement; pseudo: string }[] = [];
      const inTopLayer = (el: Element): boolean =>
        [':modal', ':popover-open', ':fullscreen'].some((selector) => {
          try {
            return el.matches(selector);
          } catch {
            return false;
          }
        });
      // A shadow tree is walked right after its host: what is slotted into it
      // is drawn inside it, and an element has to come after the ancestors it
      // is drawn inside.
      const pending: Element[] = [doc.documentElement];
      while (pending.length > 0) {
        const el = pending.pop() as HTMLElement;
        const style = view.getComputedStyle(el);
        if (style.position === 'sticky') {
          if (hasOwnScrollPort(el)) {
            // Left alone
          } else if (
            isScrollStateContainer(el) &&
            !fixedPseudoIsContained(el)
          ) {
            keptSticky.push(el);
          } else {
            sticky.push(el);
          }
        } else if (style.position === 'fixed') {
          fixed.push(el);
        }
        for (const pseudo of ['::before', '::after']) {
          const pseudoStyle = view.getComputedStyle(el, pseudo);
          if (
            pseudoStyle.position === 'fixed' &&
            pseudoStyle.content !== 'none' &&
            pseudoStyle.content !== 'normal'
          ) {
            pseudos.push({ el, pseudo });
          }
        }
        if (
          inTopLayer(el) &&
          view.getComputedStyle(el, '::backdrop').position === 'fixed'
        ) {
          pseudos.push({ el, pseudo: '::backdrop' });
        }
        const children = [...Array.from(el.children)];
        if (el.shadowRoot != null) children.unshift(...el.shadowRoot.children);
        for (let i = children.length - 1; i >= 0; i--) {
          pending.push(children[i]!);
        }
      }
      const state = view as unknown as { __storycapPinned?: unknown };
      if (
        sticky.length === 0 &&
        keptSticky.length === 0 &&
        fixed.length === 0 &&
        pseudos.length === 0
      ) {
        state.__storycapPinned = {
          token,
          start,
          candidates: [],
          styles: [],
          pinned: [],
          marked: [],
          sheets: [],
        };
        return { token, start, facts: [], range: measureRange() };
      }

      // Only the properties this pass writes are snapshotted, so that putting
      // them back cannot overwrite what the story's own code rendered during
      // the capture (an element it hid, an opacity it changed).
      const written = ['position', 'top', 'right', 'bottom', 'left', 'inset'];
      const candidates = [...sticky, ...keptSticky, ...fixed];
      const styles = candidates.map((el) => ({
        attribute: el.getAttribute('style'),
        written: written.map((property) => ({
          property,
          value: el.style.getPropertyValue(property),
          priority: el.style.getPropertyPriority(property),
        })),
      }));

      const stuck = sticky.map((el) => el.getBoundingClientRect());
      for (const el of sticky) {
        el.style.setProperty('position', 'relative', 'important');
        el.style.setProperty('inset', 'auto', 'important');
      }
      // Ancestors first, so an element inside a sticky one is measured
      // after its ancestor has been moved to where it was stuck.
      sticky.forEach((el, i) => {
        const at = stuck[i]!;
        const flow = el.getBoundingClientRect();
        // `top` and `left` are in the element's own px, while the rects are in
        // the viewport's: `zoom` and the `transform` of an ancestor map one to
        // the other. How far one px of each moves the box is read by moving it.
        // Back to `auto` and not `0px` after each probe, and the probe moves
        // up and left: a transition does not run from `auto`, and a
        // left-to-right page does not grow where it cannot scroll.
        const step = -100;
        const displacement = (property: 'top' | 'left') => {
          el.style.setProperty(property, `${step}px`, 'important');
          const moved = el.getBoundingClientRect();
          el.style.setProperty(property, 'auto', 'important');
          return {
            x: (moved.left - flow.left) / step,
            y: (moved.top - flow.top) / step,
          };
        };
        const alongTop = displacement('top');
        const alongLeft = displacement('left');
        const det = alongLeft.x * alongTop.y - alongTop.x * alongLeft.y;
        // A singular map (`scale(0)`) draws nothing wherever it is placed.
        if (Math.abs(det) < 1e-9) {
          el.style.setProperty('top', '0px', 'important');
          el.style.setProperty('left', '0px', 'important');
          return;
        }
        const solve = (want: { x: number; y: number }) => ({
          left: (want.x * alongTop.y - alongTop.x * want.y) / det,
          top: (alongLeft.x * want.y - want.x * alongLeft.y) / det,
        });
        // The last probe left `left` at `auto` with no style flush since.
        el.getBoundingClientRect();
        let place = solve({ x: at.left - flow.left, y: at.top - flow.top });
        el.style.setProperty('top', `${place.top}px`, 'important');
        el.style.setProperty('left', `${place.left}px`, 'important');
        // Layout keeps 1/64 px, so the probe reads the map a little off
        // (100 px under `zoom: 0.333` is 33.296875), and the error grows with
        // the distance. What is left over is moved once more, through `auto`
        // so that no transition runs between two lengths.
        for (let round = 0; round < 3; round++) {
          const now = el.getBoundingClientRect();
          const rest = { x: at.left - now.left, y: at.top - now.top };
          if (Math.abs(rest.x) < 0.01 && Math.abs(rest.y) < 0.01) break;
          const more = solve(rest);
          place = { left: place.left + more.left, top: place.top + more.top };
          el.style.setProperty('top', 'auto', 'important');
          el.style.setProperty('left', 'auto', 'important');
          el.getBoundingClientRect();
          el.style.setProperty('top', `${place.top}px`, 'important');
          el.style.setProperty('left', `${place.left}px`, 'important');
        }
      });
      const range = measureRange();

      // The probe only tells anything when the page moves, and a page the
      // story left at its end can only move back.
      const probeTo = (from: number, size: number, min: number, max: number) =>
        from < max ? Math.min(from + size, max) : Math.max(min, from - size);
      const base = fixed.map((el) => el.getBoundingClientRect());
      view.scrollTo({
        top: probeTo(start.y, vh, range.min.y, range.max.y),
        left: probeTo(start.x, vw, range.min.x, range.max.x),
        behavior: 'instant',
      });
      const probe = { x: view.scrollX - start.x, y: view.scrollY - start.y };
      const probed = fixed.map((el) => el.getBoundingClientRect());
      view.scrollTo({ top: start.y, left: start.x, behavior: 'instant' });

      const zoomOf = (el: Element): number =>
        (el as Element & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
      const inset = (value: string, fallback: number): number => {
        const parsed = Number.parseFloat(value);
        return Number.isFinite(parsed) ? parsed : fallback;
      };

      const pinned: {
        el: HTMLElement;
        pseudo: string | null;
        rule: CSSStyleRule | null;
      }[] = [];
      const collected: PinnedFact[] = [];
      // The insets of an element that a chunk moves, as they are at the start.
      const factOf = (
        el: HTMLElement,
        rect: DOMRect,
      ): Omit<PinnedFact, 'index'> => {
        const style = view.getComputedStyle(el);
        const map =
          typeof el.computedStyleMap === 'function'
            ? el.computedStyleMap()
            : null;
        const isAuto = (property: string): boolean =>
          map?.get(property)?.toString() === 'auto';
        const zoom = zoomOf(el);
        return {
          used: {
            top: inset(style.top, rect.top / zoom),
            bottom: inset(style.bottom, (vh - rect.bottom) / zoom),
            left: inset(style.left, rect.left / zoom),
            right: inset(style.right, (vw - rect.right) / zoom),
          },
          auto:
            map == null
              ? null
              : {
                  top: isAuto('top'),
                  bottom: isAuto('bottom'),
                  left: isAuto('left'),
                  right: isAuto('right'),
                },
          zoom,
        };
      };
      // A kept sticky element keeps its position, and its insets move with
      // the chunk like a fixed one's: the area it sticks within, the
      // scrollport less its insets, stays where it is at the start, so the
      // element is stuck in each chunk exactly when it is stuck there.
      for (const el of keptSticky) {
        collected.push({
          index: pinned.length,
          ...factOf(el, el.getBoundingClientRect()),
          sticky: true,
        });
        pinned.push({ el, pseudo: null, rule: null });
      }
      fixed.forEach((el, i) => {
        const rect = base[i]!;
        const after = probed[i]!;
        // Neither axis could be probed, so nothing can duplicate either.
        const movesWithViewport =
          Math.abs(probe.y) >= 1
            ? Math.abs(after.top - rect.top) < 0.5
            : Math.abs(probe.x) >= 1
              ? Math.abs(after.left - rect.left) < 0.5
              : true;
        if (!movesWithViewport) return;

        collected.push({ index: pinned.length, ...factOf(el, rect) });
        pinned.push({ el, pseudo: null, rule: null });
      });

      // Each element a pseudo-element belongs to is marked, and one rule per
      // pseudo-element places it. The rule lives in the stylesheet list of the
      // element's own tree, so that it matches inside a shadow root. The
      // selector adds ids through `:not()`, which matches every element, so
      // that it outweighs an author `!important` rule with up to three ids;
      // one in a cascade layer wins regardless.
      const marked: HTMLElement[] = [];
      const sheets: { root: Document | ShadowRoot; sheet: CSSStyleSheet }[] =
        [];
      for (const { el, pseudo } of pseudos) {
        if (pseudo !== '::backdrop' && fixedPseudoIsContained(el)) continue;
        const style = view.getComputedStyle(el, pseudo);
        const id = pinned.length;
        const root = el.getRootNode() as Document | ShadowRoot;
        let entry = sheets.find((it) => it.root === root);
        if (entry == null) {
          entry = { root, sheet: new view.CSSStyleSheet() };
          sheets.push(entry);
        }
        entry.sheet.insertRule(
          `[data-storycap-pinned~="${id}"]${':not(#storycap-pinned)'.repeat(4)}${pseudo} {}`,
          entry.sheet.cssRules.length,
        );
        const rule = entry.sheet.cssRules[
          entry.sheet.cssRules.length - 1
        ] as CSSStyleRule;
        el.setAttribute(
          'data-storycap-pinned',
          `${el.getAttribute('data-storycap-pinned') ?? ''} ${id}`.trim(),
        );
        marked.push(el);
        // The pseudo-element has no rect and no Typed OM entry, so the used
        // values are all there is: every inset moves, which keeps its size.
        collected.push({
          index: id,
          used: {
            top: inset(style.top, 0),
            bottom: inset(style.bottom, 0),
            left: inset(style.left, 0),
            right: inset(style.right, 0),
          },
          auto: null,
          zoom: zoomOf(el) * (Number.parseFloat(style.zoom) || 1),
        });
        pinned.push({ el, pseudo, rule });
      }
      for (const { root, sheet } of sheets) {
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      }

      state.__storycapPinned = {
        token,
        start,
        candidates,
        styles,
        pinned,
        marked,
        sheets,
      };
      return { token, start, facts: collected, range };
    },
    { vw: viewport.width, vh: viewport.height, token },
  );

/** Places every pinned element for the chunk the page is currently scrolled to. */
export const applyPinnedInsets = async (
  frame: Frame,
  token: string,
  insets: ChunkInsets[],
): Promise<void> => {
  if (insets.length === 0) return;
  await frame.locator('body').evaluate(
    (body, { applied, token }: { applied: ChunkInsets[]; token: string }) => {
      const state = (
        body.ownerDocument.defaultView as unknown as {
          __storycapPinned?: {
            token: string;
            pinned: {
              el: HTMLElement;
              rule: CSSStyleRule | null;
            }[];
          };
        } | null
      )?.__storycapPinned;
      if (state?.token !== token) return;

      for (const it of applied) {
        const target = state.pinned[it.index];
        if (target == null) continue;
        // `important` so an author rule that also uses it cannot win back the
        // original placement; the used values this is derived from already
        // account for that rule.
        const declarations = target.rule?.style ?? target.el.style;
        for (const property of ['top', 'bottom', 'left', 'right'] as const) {
          const value = it[property];
          if (value != null) {
            declarations.setProperty(property, `${value}px`, 'important');
          }
        }
      }
    },
    { applied: insets, token },
  );
};

/**
 * Puts the inline properties the capture wrote back as they were, unless the
 * story wrote them since, and the page back where the story left it scrolled.
 */
export const restorePinnedElements = async (
  frame: Frame,
  token: string,
): Promise<void> => {
  await frame.locator('body').evaluate((body, token) => {
    const view = body.ownerDocument.defaultView as
      | (Window & {
          __storycapPinned?: {
            token: string;
            start: Offset;
            candidates: HTMLElement[];
            styles: {
              attribute: string | null;
              written: { property: string; value: string; priority: string }[];
            }[];
            marked: HTMLElement[];
            sheets: { root: Document | ShadowRoot; sheet: CSSStyleSheet }[];
          };
        })
      | null;
    const state = view?.__storycapPinned;
    if (view == null || state?.token !== token) return;

    state.candidates.forEach((el, i) => {
      const { attribute, written } = state.styles[i]!;
      // `inset: var(--x) auto auto auto` reads back empty through each of its
      // longhands, so the shorthand is the one put back.
      const inset = written.find((it) => it.property === 'inset')!;
      const viaShorthand =
        inset.value !== '' &&
        written.every(
          (it) =>
            it.property === 'inset' ||
            it.property === 'position' ||
            it.value === '',
        );
      const insets = ['top', 'right', 'bottom', 'left'];
      // Put back as a whole only while the capture's writes still cover all
      // four, so that a longhand the story wrote since is not overwritten.
      const putBackInset =
        viaShorthand &&
        insets.every((it) => el.style.getPropertyPriority(it) === 'important');
      for (const { property, value, priority } of written) {
        if (property === 'inset') continue;
        // Everything this pass writes is `!important`, so a value without it
        // is one the story wrote after, and stays.
        if (el.style.getPropertyPriority(property) !== 'important') continue;
        if (viaShorthand && property !== 'position') {
          el.style.removeProperty(property);
        } else if (value === '') {
          el.style.removeProperty(property);
        } else {
          el.style.setProperty(property, value, priority);
        }
      }
      if (putBackInset) {
        el.style.setProperty('inset', inset.value, inset.priority);
      }
      if (attribute == null && el.getAttribute('style') === '') {
        el.removeAttribute('style');
      }
    });
    for (const el of state.marked) {
      el.removeAttribute('data-storycap-pinned');
    }
    for (const { root, sheet } of state.sheets) {
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter(
        (it) => it !== sheet,
      );
    }
    delete view.__storycapPinned;
    // A story that renders after a capture cut off by a timeout would
    // otherwise start at the last chunk. The token only tells that no later
    // full-page capture has set up its own state yet; a story that scrolls
    // itself in that time is scrolled back to where the cut-off one was.
    view.scrollTo({
      top: state.start.y,
      left: state.start.x,
      behavior: 'instant',
    });
  }, token);
};
