import type { Size } from './grow-frame';

/**
 * A single declaration changed by a freeze, kept so it can be put back.
 */
type FrozenDeclaration = [
  style: CSSStyleDeclaration,
  property: string,
  value: string,
  priority: string,
];

/**
 * Undoes a freeze
 */
export type UnfreezeViewportUnits = () => void;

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

const freezeDeclaration = (
  style: CSSStyleDeclaration,
  basis: ViewportBasis,
  frozen: FrozenDeclaration[],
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
    frozen.push([style, property, value, priority]);
    style.setProperty(property, frozenValue, priority);
  }
};

const freezeRules = (
  rules: CSSRuleList,
  basis: ViewportBasis,
  frozen: FrozenDeclaration[],
): void => {
  for (const rule of Array.from(rules)) {
    const style = (rule as CSSStyleRule).style;
    if (style != null) {
      freezeDeclaration(style, basis, frozen);
    }
    // Covers the grouping rules — @media, @supports, @container, @layer and
    // keyframes all nest the declarations that matter.
    const nested = (rule as CSSGroupingRule).cssRules;
    if (nested != null) {
      freezeRules(nested, basis, frozen);
    }
  }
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
 * Pins every viewport-relative length to the pixel length it currently
 * resolves to, and returns a function that puts them all back.
 *
 * Capturing a full page means growing the iframe to the height of its
 * content, but `100vh` resolves against that same iframe, so the content
 * grows with it and the measurement is never reached. Rewriting the units
 * first breaks that dependency: the values written back are the ones the
 * browser already computed, so the page renders identically, and growing the
 * frame afterwards no longer moves the layout.
 *
 * Stylesheets the tester cannot read, and units applied from JavaScript
 * rather than CSS, are out of reach here — `fitFrameToContent` re-measures
 * afterwards rather than assuming this worked.
 */
export const freezeViewportUnits = (
  document: Document,
  viewport: Size,
): UnfreezeViewportUnits => {
  const frozen: FrozenDeclaration[] = [];
  const writingMode =
    document.defaultView?.getComputedStyle(document.documentElement)
      .writingMode ?? '';
  const basis: ViewportBasis = {
    ...viewport,
    vertical: /^(?:vertical|sideways)/.test(writingMode),
  };

  for (const root of collectRoots(document)) {
    const sheets = [
      ...Array.from(root.styleSheets ?? []),
      ...Array.from(root.adoptedStyleSheets ?? []),
    ];
    for (const sheet of sheets) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        // A cross-origin stylesheet throws rather than exposing its rules.
        continue;
      }
      freezeRules(rules, basis, frozen);
    }
    for (const element of Array.from(root.querySelectorAll('[style]'))) {
      freezeDeclaration((element as HTMLElement).style, basis, frozen);
    }
  }

  return () => {
    // Reversed so a property written twice ends up with its original value.
    for (const [style, property, value, priority] of frozen.reverse()) {
      style.setProperty(property, value, priority);
    }
    frozen.length = 0;
  };
};
