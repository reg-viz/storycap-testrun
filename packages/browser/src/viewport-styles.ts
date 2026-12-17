import type { Size } from './grow-frame';

/**
 * Undoes a freeze
 */
export type UnfreezeViewportStyles = () => void;

/**
 * The lengths viewport-relative units resolve against
 */
export type ViewportBasis = Size & {
  /**
   * Whether the root element's writing mode is vertical, which swaps the axes
   * of `vi` and `vb`
   */
  vertical: boolean;
};

// Every viewport-relative unit: `vh`, `vw`, `vi`, `vb`, `vmin` and `vmax`,
// each also with the `s`, `l` and `d` prefixes. The lookarounds keep a match
// from starting or ending inside an identifier or a file name, so `a100vh`
// and `100vw.png` are left alone while `calc(100% - 10vh)` is not.
const VIEWPORT_UNIT =
  /(?<![\w.-])(-?(?:\d+\.?\d*|\.\d+))([sld]?v(?:min|max|[hwib]))(?![\w.-])/gi;

// The parts of a value no unit is read from: `url()` tokens, which may be
// unquoted, and strings, such as a quoted `url()`, `content` or a font name.
const VERBATIM =
  /url\((?:[^()"'\\]|\\.|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')*\)|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/gi;

const basisOf = (
  unit: string,
  { width, height, vertical }: ViewportBasis,
): number => {
  // The `s`, `l` and `d` variants differ only where browser UI can collapse,
  // which an iframe has none of.
  switch (unit.toLowerCase().replace(/^[sld]/, '')) {
    case 'vh':
      return height;
    case 'vw':
      return width;
    case 'vi':
      return vertical ? height : width;
    case 'vb':
      return vertical ? width : height;
    case 'vmin':
      return Math.min(width, height);
    default:
      return Math.max(width, height);
  }
};

const freezeSegment = (segment: string, basis: ViewportBasis): string =>
  segment.replace(
    VIEWPORT_UNIT,
    (_, amount: string, unit: string) =>
      `${(Number.parseFloat(amount) * basisOf(unit, basis)) / 100}px`,
  );

/**
 * Rewrites the viewport-relative lengths in a value as the pixel lengths they
 * currently resolve to, leaving `url()` tokens and strings as they are.
 */
export const freezeValue = (value: string, basis: ViewportBasis): string => {
  let result = '';
  let last = 0;
  for (const match of value.matchAll(VERBATIM)) {
    result += freezeSegment(value.slice(last, match.index), basis) + match[0];
    last = match.index + match[0].length;
  }
  return result + freezeSegment(value.slice(last), basis);
};

type Undo = (() => void)[];

type MatchMedia = ((query: string) => MediaQueryList) | null;

const freezeDeclaration = (
  style: CSSStyleDeclaration,
  basis: ViewportBasis,
  undo: Undo,
): void => {
  // Indexed iteration reaches custom properties too, which is where a
  // framework often stashes a viewport-derived length.
  for (let i = 0; i < style.length; i++) {
    const property = style[i];
    if (property == null) {
      continue;
    }
    const value = style.getPropertyValue(property);
    const frozenValue = freezeValue(value, basis);
    if (frozenValue === value) {
      continue;
    }
    const priority = style.getPropertyPriority(property);
    undo.push(() => style.setProperty(property, value, priority));
    style.setProperty(property, frozenValue, priority);
  }
};

/**
 * Replaces a media query list with one that always evaluates the way it does
 * now, so that growing the frame does not switch a `min-width` rule on.
 */
const freezeMedia = (
  media: MediaList | null | undefined,
  matchMedia: MatchMedia,
  undo: Undo,
): void => {
  const text = media?.mediaText ?? '';
  if (media == null || matchMedia == null || text === '') {
    return;
  }
  media.mediaText = matchMedia(text).matches ? 'all' : 'not all';
  undo.push(() => {
    media.mediaText = text;
  });
};

const freezeRules = (
  rules: CSSRuleList,
  basis: ViewportBasis,
  matchMedia: MatchMedia,
  undo: Undo,
): void => {
  for (const rule of Array.from(rules)) {
    const style = (rule as CSSStyleRule).style;
    if (style != null) {
      freezeDeclaration(style, basis, undo);
    }
    // `@media` and `@import` rules carry a media list.
    freezeMedia((rule as CSSMediaRule).media, matchMedia, undo);
    const imported = (rule as CSSImportRule).styleSheet;
    if (imported != null) {
      freezeSheet(imported, basis, matchMedia, undo);
    }
    // Covers the grouping rules — @media, @supports, @container, @layer and
    // keyframes all nest the declarations that matter.
    const nested = (rule as CSSGroupingRule).cssRules;
    if (nested != null) {
      freezeRules(nested, basis, matchMedia, undo);
    }
  }
};

// Called from `freezeRules` for an `@import`, which runs only once both exist.
const freezeSheet = (
  sheet: CSSStyleSheet,
  basis: ViewportBasis,
  matchMedia: MatchMedia,
  undo: Undo,
): void => {
  let rules: CSSRuleList;
  try {
    rules = sheet.cssRules;
  } catch {
    // A cross-origin stylesheet throws rather than exposing its rules.
    return;
  }
  freezeRules(rules, basis, matchMedia, undo);
};

/**
 * Collects the document plus every open shadow root beneath it, since each
 * carries its own stylesheets.
 */
const collectRoots = (document: Document): (Document | ShadowRoot)[] => {
  const roots: (Document | ShadowRoot)[] = [document];
  for (let i = 0; i < roots.length; i++) {
    for (const element of Array.from(roots[i]!.querySelectorAll('*'))) {
      if (element.shadowRoot != null) {
        roots.push(element.shadowRoot);
      }
    }
  }
  return roots;
};

/**
 * Pins every style that depends on the viewport size to the value it has
 * now, and returns a function that puts them all back.
 *
 * Capturing a full page means growing the iframe to the size of its content,
 * but `100vh` and `@media (min-width: …)` resolve against that same iframe,
 * so the story would render differently in it. Each viewport-relative length
 * is rewritten as the pixel length it resolves to, and each media query as
 * `all` or `not all` by whether it matches, so the page renders identically
 * and growing the frame afterwards no longer changes the styles. That covers
 * style rules, `style` attributes, the `media` of a style sheet, an `@import`
 * or a `<source>`.
 *
 * Stylesheets the tester cannot read, and styles set from JavaScript, are out
 * of reach here — the grower compares the layout before and after instead of
 * assuming this worked.
 */
export const freezeViewportStyles = (
  document: Document,
  viewport: Size,
): UnfreezeViewportStyles => {
  const undo: Undo = [];
  const view = document.defaultView;
  const writingMode =
    view?.getComputedStyle(document.documentElement).writingMode ?? '';
  const basis: ViewportBasis = {
    ...viewport,
    vertical: /^(?:vertical|sideways)/.test(writingMode),
  };
  const matchMedia: MatchMedia =
    view == null ? null : (query) => view.matchMedia(query);

  for (const root of collectRoots(document)) {
    const sheets = [
      ...Array.from(root.styleSheets ?? []),
      ...Array.from(root.adoptedStyleSheets ?? []),
    ];
    for (const sheet of sheets) {
      freezeMedia(sheet.media, matchMedia, undo);
      freezeSheet(sheet, basis, matchMedia, undo);
    }
    for (const element of Array.from(root.querySelectorAll('[style]'))) {
      freezeDeclaration((element as HTMLElement).style, basis, undo);
    }
    for (const source of Array.from(root.querySelectorAll('source[media]'))) {
      const media = source.getAttribute('media') ?? '';
      if (matchMedia == null || media === '') {
        continue;
      }
      source.setAttribute(
        'media',
        matchMedia(media).matches ? 'all' : 'not all',
      );
      undo.push(() => source.setAttribute('media', media));
    }
  }

  return () => {
    // Reversed so a property written twice ends up with its original value.
    for (const restore of undo.reverse()) {
      restore();
    }
    undo.length = 0;
  };
};
