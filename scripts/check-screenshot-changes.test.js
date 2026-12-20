import { describe, expect, test } from 'vitest';
import {
  classifyScreenshots,
  evaluate,
  parseDeclaration,
  parseRegFiles,
} from './check-screenshot-changes.js';

const listing = [
  '0_diff/v10/Button/Primary.webp',
  '1_actual/v10/Button/Primary.png',
  '1_actual/v10/Button/Secondary.png',
  '1_actual/v10/Header/New.png',
  '2_expected/v10/Button/Primary.png',
  '2_expected/v10/Button/Secondary.png',
  '2_expected/v10/Header/Gone.png',
  '',
].join('\n');

const baseline = { sha: 'abc1234', runUrl: null };

describe('parseRegFiles + classifyScreenshots', () => {
  test('rebuilds the reg result from the workspace listing', () => {
    expect(classifyScreenshots(parseRegFiles(listing))).toEqual({
      changed: ['v10/Button/Primary.png'],
      passed: ['v10/Button/Secondary.png'],
      added: ['v10/Header/New.png'],
      deleted: ['v10/Header/Gone.png'],
    });
  });
});

describe('parseDeclaration', () => {
  test('reads items under the heading until the next heading', () => {
    const body = [
      'Closes #1',
      '',
      '## Screenshot changes',
      '',
      'Some prose.',
      '- `a.png`: reason a',
      '* `b.png` — reason b',
      '',
      '## Other',
      '- `c.png`: not part of it',
    ].join('\r\n');
    expect(parseDeclaration(body)).toEqual({
      entries: [
        { file: 'a.png', reason: 'reason a' },
        { file: 'b.png', reason: 'reason b' },
      ],
      errors: [],
    });
  });

  test('ignores HTML comments and fenced blocks', () => {
    const body = [
      '<!--',
      '## Screenshot changes',
      '- `hidden.png`: x',
      '-->',
      '```markdown',
      '## Screenshot changes',
      '- `fenced.png`: x',
      '```',
    ].join('\n');
    expect(parseDeclaration(body).entries).toEqual([]);
  });

  test('reports items without a path or a reason', () => {
    const body = '### screenshot changes\n- a.png: x\n- `b.png`\n- `c.png`:  ';
    expect(parseDeclaration(body).errors).toEqual([
      'Could not read `- a.png: x`: start the item with the image path in backticks.',
      '`b.png` needs a reason after the path.',
      '`c.png` needs a reason after the path.',
    ]);
  });
});

describe('evaluate', () => {
  const files = parseRegFiles(listing);

  test('fails when a changed or deleted image is not declared, with a block to paste', () => {
    const report = evaluate({ files, body: 'Closes #1', baseline });
    expect(report.ok).toBe(false);
    expect(report.title).toBe(
      '2 screenshot change(s) not declared in the PR body',
    );
    expect(report.markdown).toContain(
      [
        '## Screenshot changes',
        '',
        '- `v10/Button/Primary.png`: <why it changed>',
        '- `v10/Header/Gone.png`: <why it was deleted>',
      ].join('\n'),
    );
  });

  test('passes with an exact declaration and does not require new images', () => {
    const body = [
      '## Screenshot changes',
      '- `v10/Button/Primary.png`: label changed',
      '- `v10/Header/Gone.png`: story removed',
    ].join('\n');
    const report = evaluate({ files, body, baseline });
    expect(report.ok).toBe(true);
    expect(report.markdown).toContain('- `v10/Header/New.png`');
  });

  test('passes without a declaration when nothing changed', () => {
    const unchanged = parseRegFiles(
      '1_actual/a.png\n2_expected/a.png\n1_actual/b.png\n',
    );
    expect(evaluate({ files: unchanged, body: '', baseline }).ok).toBe(true);
  });

  test('fails when a declared image did not change, naming why', () => {
    const body = [
      '## Screenshot changes',
      '- `v10/Button/Primary.png`: label changed',
      '- `v10/Header/Gone.png`: story removed',
      '- `v10/Button/Secondary.png`: expected to change',
      '- `v10/Header/New.png`: new story',
      '- `v10/Typo.png`: typo',
    ].join('\n');
    const report = evaluate({ files, body, baseline });
    expect(report.ok).toBe(false);
    expect(report.markdown).toContain(
      [
        '- `v10/Button/Secondary.png` (unchanged)',
        '- `v10/Header/New.png` (new image, which needs no declaration)',
        '- `v10/Typo.png` (not captured)',
      ].join('\n'),
    );
  });

  test('fails when an item cannot be read even if the rest matches', () => {
    const body = [
      '## Screenshot changes',
      '- `v10/Button/Primary.png`: label changed',
      '- `v10/Header/Gone.png`: story removed',
      '- `v10/Button/Secondary.png`',
    ].join('\n');
    expect(evaluate({ files, body, baseline }).ok).toBe(false);
  });

  test('fails when the base had no screenshots, with the rerun instruction', () => {
    const missing = parseRegFiles('1_actual/a.png\n1_actual/b.png\n');
    const body = '## Screenshot changes\n- `a.png`: x';
    const report = evaluate({
      files: missing,
      body,
      baseline: { sha: 'abc1234', runUrl: 'https://example.com/run/1' },
    });
    expect(report.ok).toBe(false);
    expect(report.markdown).toContain(
      'Rerun CI for `abc1234` on main (https://example.com/run/1) to regenerate it',
    );
  });
});
