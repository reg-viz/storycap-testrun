import type { FrameRegion, ObservedElement } from './inspect-page';

const MAX_LISTED = 3;

/**
 * Joins `items` with commas, the first three and a count of the rest
 */
export const list = (items: string[]): string =>
  items.length > MAX_LISTED
    ? `${items.slice(0, MAX_LISTED).join(', ')} and ${items.length - MAX_LISTED} more`
    : items.join(', ');

export const plural = (count: number, noun: string): string =>
  `${count} ${noun}${count === 1 ? '' : 's'}`;

export const describeRegion = ({
  x,
  y,
  width,
  height,
  elements,
}: FrameRegion): string =>
  `${width}×${height} at (${x}, ${y})${elements[0] == null ? '' : ` on \`${elements[0].selector}\``}`;

const escapeCell = (value: string): string =>
  value.replaceAll('|', '\\|').replaceAll('\n', ' ');

/**
 * Renders a Markdown table
 */
export const table = (header: string[], rows: string[][]): string[] => [
  `| ${header.join(' | ')} |`,
  `| ${header.map(() => '---').join(' | ')} |`,
  ...rows.map((row) => `| ${row.map(escapeCell).join(' | ')} |`),
];

/**
 * Renders `value` as inline Markdown code
 */
export const code = (value: string): string =>
  `\`${value.replaceAll('`', "'")}\``;

export const describeElementCell = (element: ObservedElement): string =>
  element.text == null
    ? code(element.selector)
    : `${code(element.selector)} "${element.text}"`;
