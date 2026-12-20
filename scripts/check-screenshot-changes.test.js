import { describe, expect, test } from 'vitest';
import {
  classifyScreenshots,
  evaluate,
  parseDeclaration,
  parseRegFiles,
  parseRegTarget,
  pickCiRun,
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

const compared = { pr: '7', base: 'abc1234' };

/**
 * @param {{ files: ReturnType<typeof parseRegFiles>, body: string }} input
 * @param {Partial<{ state: string, mergeBase: string, otherPulls: number[], compared: typeof compared, baselineRunUrl: string | null }>} [overrides]
 */
const run = ({ files, body }, overrides = {}) =>
  evaluate({
    files,
    compared: overrides.compared ?? compared,
    pull: {
      number: '7',
      state: overrides.state ?? 'open',
      body,
      mergeBase: overrides.mergeBase ?? 'abc1234',
    },
    otherPulls: overrides.otherPulls ?? [],
    baselineRunUrl: overrides.baselineRunUrl ?? null,
  });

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

  test('follows GitHub for unclosed comments, fence kinds, and `<!--` in code', () => {
    expect(
      parseDeclaration('<!-- notes\n## Screenshot changes\n- `hidden.png`: x')
        .entries,
    ).toEqual([]);
    const fences = [
      '````',
      '```',
      '~~~',
      '````',
      'Handles `<!--` in prose',
      '## Screenshot changes',
      '- `a.png`: ok',
      '<!-- template -->',
    ].join('\n');
    expect(parseDeclaration(fences).entries).toEqual([
      { file: 'a.png', reason: 'ok' },
    ]);
  });

  test('does not close a fence on a line with an info string', () => {
    const body = [
      '```',
      '```js',
      '## Screenshot changes',
      '- `a.png`: x',
      '```',
      '```foo``` is inline code, not a fence',
      '## Screenshot changes',
      '- `b.png`: y',
    ].join('\n');
    expect(parseDeclaration(body).entries).toEqual([
      { file: 'b.png', reason: 'y' },
    ]);
  });

  test('reports items without a path or a reason', () => {
    const body =
      '### screenshot changes\n- a.png: x\n- `b.png`\n- `c.png`:  \n- `d.png`: <why it changed>';
    expect(parseDeclaration(body).errors).toEqual([
      'Could not read `- a.png: x`: start the item with the image path in backticks.',
      '`b.png` needs a reason after the path.',
      '`c.png` needs a reason after the path.',
      '`d.png` needs a reason in place of `<why it changed>`.',
    ]);
  });
});

describe('evaluate', () => {
  const files = parseRegFiles(listing);

  test('fails when a changed or deleted image is not declared, with a block to paste', () => {
    const report = run({ files, body: 'Closes #1' });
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
    const report = run({ files, body });
    expect(report.ok).toBe(true);
    expect(report.markdown).toContain('- `v10/Header/New.png`');
  });

  test('passes without a declaration when nothing changed', () => {
    const unchanged = parseRegFiles(
      '1_actual/a.png\n2_expected/a.png\n1_actual/b.png\n',
    );
    expect(run({ files: unchanged, body: '' }).ok).toBe(true);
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
    const report = run({ files, body });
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
    expect(run({ files, body }).ok).toBe(false);
  });

  test('fails when the base had no screenshots, with the rerun instruction', () => {
    const missing = parseRegFiles('1_actual/a.png\n1_actual/b.png\n');
    const body = '## Screenshot changes\n- `a.png`: x';
    const report = run(
      { files: missing, body },
      { baselineRunUrl: 'https://example.com/run/1' },
    );
    expect(report.ok).toBe(false);
    expect(report.markdown).toContain(
      'Rerun CI for `abc1234` on main (https://example.com/run/1) to regenerate it.',
    );
    expect(report.markdown).toContain('push to this PR');
  });

  const declared = [
    '## Screenshot changes',
    '- `v10/Button/Primary.png`: label changed',
    '- `v10/Header/Gone.png`: story removed',
  ].join('\n');

  test('fails when CI compared for another PR or another base', () => {
    expect(run({ files, body: declared }).ok).toBe(true);
    const otherPr = run(
      { files, body: declared },
      { compared: { pr: '8', base: 'abc1234' } },
    );
    expect(otherPr.ok).toBe(false);
    expect(otherPr.title).toBe('CI compared the screenshots with another base');
    expect(run({ files, body: declared }, { mergeBase: 'def5678' }).ok).toBe(
      false,
    );
  });

  test('fails when CI recorded no PR or merge base', () => {
    const report = run(
      { files, body: declared },
      { compared: parseRegTarget('') },
    );
    expect(report.title).toBe('CI did not record what it compared with');
  });

  test('fails when another open PR has the same head', () => {
    const report = run({ files, body: declared }, { otherPulls: [9] });
    expect(report.ok).toBe(false);
    expect(report.markdown).toContain('PR #9 also has this commit as its head');
  });

  test('fails when the pull request is not open', () => {
    expect(run({ files, body: declared }, { state: 'closed' }).ok).toBe(false);
  });
});

describe('parseRegTarget', () => {
  test('reads the PR and the merge base', () => {
    expect(parseRegTarget('pr=7\nbase=abc1234\n')).toEqual(compared);
    expect(parseRegTarget('')).toEqual({ pr: '', base: '' });
  });
});

describe('pickCiRun', () => {
  const run = (id, conclusion) => ({
    id,
    status: 'completed',
    conclusion,
    html_url: `u${id}`,
  });

  test('takes the newest run that was not cancelled', () => {
    expect(
      pickCiRun([run(1, 'success'), run(3, 'cancelled'), run(2, 'success')])
        ?.id,
    ).toBe(2);
  });

  test('falls back to the newest run when every run was cancelled', () => {
    expect(pickCiRun([run(1, 'cancelled'), run(2, 'cancelled')])?.id).toBe(2);
    expect(pickCiRun([])).toBeNull();
  });
});
