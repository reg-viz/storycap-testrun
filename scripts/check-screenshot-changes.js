// Fails a pull request whose example screenshots changed or were deleted
// unless its body declares each of them, with a reason, under a
// "Screenshot changes" heading. Runs in the automerge-gate workflow; reads
// the list of files reg-actions left in `__reg__` and what it compared with,
// which the CI run of the same head uploads as the `reg-files` artifact.
//
// Plain Node with no dependencies, so the workflow needs no install.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export const DECLARATION_HEADING = 'Screenshot changes';

const CI_WORKFLOW = 'ci.yaml';
const FILES_ARTIFACT = 'reg-files';
const FILES_NAME = 'reg-files.txt';
const TARGET_NAME = 'reg-target.txt';
const POLL_INTERVAL_MS = 20_000;

/**
 * Splits the `find` listing of `__reg__` into reg-actions' three directories.
 * Paths are relative to each directory, the form reg reports them in.
 *
 * @param {string} text
 * @returns {{ actual: string[], expected: string[], diff: string[] }}
 */
export const parseRegFiles = (text) => {
  /** @type {{ actual: string[], expected: string[], diff: string[] }} */
  const files = { actual: [], expected: [], diff: [] };
  /** @type {Record<string, 'actual' | 'expected' | 'diff'>} */
  const dirs = {
    '1_actual': 'actual',
    '2_expected': 'expected',
    '0_diff': 'diff',
  };
  for (const line of text.split('\n')) {
    const entry = line.trim();
    const slash = entry.indexOf('/');
    const key = dirs[entry.slice(0, slash)];
    if (slash > 0 && key !== undefined) {
      files[key].push(entry.slice(slash + 1));
    }
  }
  return files;
};

/** @param {string} file */
const stem = (file) => file.replace(/\.[^./]+$/, '');

/**
 * reg-actions v3 writes no result JSON, so the result is rebuilt from its
 * workspace: a diff image (`.webp` for any input) exists only for an image
 * that changed beyond the thresholds.
 *
 * @param {{ actual: string[], expected: string[], diff: string[] }} files
 */
export const classifyScreenshots = ({ actual, expected, diff }) => {
  const expectedSet = new Set(expected);
  const actualSet = new Set(actual);
  const diffStems = new Set(diff.map(stem));
  const sorted = (/** @type {string[]} */ list) => [...list].sort();
  return {
    changed: sorted(
      actual.filter((f) => expectedSet.has(f) && diffStems.has(stem(f))),
    ),
    passed: sorted(
      actual.filter((f) => expectedSet.has(f) && !diffStems.has(stem(f))),
    ),
    added: sorted(actual.filter((f) => !expectedSet.has(f))),
    deleted: sorted(expected.filter((f) => !actualSet.has(f))),
  };
};

/**
 * Reads the list items under every "Screenshot changes" heading of a PR body:
 * "- `path/to/image.png`: reason". The section ends at the next heading.
 *
 * @param {string} body
 * @returns {{ entries: { file: string, reason: string }[], errors: string[] }}
 */
export const parseDeclaration = (body) => {
  /** @type {Map<string, string>} */
  const entries = new Map();
  /** @type {string[]} */
  const errors = [];
  let inSection = false;
  /** @type {string | null} the opening fence while inside a code block */
  let fence = null;
  let inComment = false;
  // Line by line as GitHub renders them: a comment block runs from a line
  // starting with `<!--` to the line holding `-->` (or the end), and a fence
  // closes only on a bare run of the same character at least as long. Removing
  // every `<!--...-->` span instead would also cut from a `<!--` in code.
  for (const line of body.split(/\r?\n/)) {
    if (inComment) {
      inComment = !line.includes('-->');
      continue;
    }
    if (fence !== null) {
      const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line)?.[1];
      if (close?.[0] === fence[0] && close.length >= fence.length) {
        fence = null;
      }
      continue;
    }
    // A backtick fence's info string cannot hold a backtick.
    const open = /^\s{0,3}(`{3,}(?=[^`]*$)|~{3,})/.exec(line)?.[1];
    if (open !== undefined) {
      fence = open;
      continue;
    }
    if (/^\s{0,3}<!--/.test(line)) {
      inComment = !line.slice(line.indexOf('<!--') + 4).includes('-->');
      continue;
    }
    const heading = /^\s{0,3}#{1,6}\s+(.*?)[\s#]*$/.exec(line);
    if (heading) {
      inSection =
        (heading[1] ?? '').toLowerCase() === DECLARATION_HEADING.toLowerCase();
      continue;
    }
    const item = inSection ? /^\s*[-*+]\s+(.*)$/.exec(line) : null;
    if (!item) continue;
    const declared = /^`([^`]+)`(.*)$/.exec((item[1] ?? '').trim());
    if (!declared) {
      errors.push(
        `Could not read \`${line.trim()}\`: start the item with the image path in backticks.`,
      );
      continue;
    }
    const file = (declared[1] ?? '').trim();
    const reason = (declared[2] ?? '').replace(/^\s*[:\-–—]?\s*/, '').trim();
    if (reason === '') {
      errors.push(`\`${file}\` needs a reason after the path.`);
      continue;
    }
    // The block this check prints to paste holds `<why it changed>`.
    if (/^<[^>]*>$/.test(reason)) {
      errors.push(`\`${file}\` needs a reason in place of \`${reason}\`.`);
      continue;
    }
    entries.set(file, reason);
  }
  return {
    entries: [...entries].map(([file, reason]) => ({ file, reason })),
    errors,
  };
};

/**
 * @param {ReturnType<typeof classifyScreenshots>} result
 * @param {{ file: string }[]} entries
 */
export const compareDeclaration = (result, entries) => {
  const declared = new Set(entries.map((e) => e.file));
  const mustDeclare = [...result.changed, ...result.deleted];
  const mustDeclareSet = new Set(mustDeclare);
  const added = new Set(result.added);
  const passed = new Set(result.passed);
  return {
    undeclared: mustDeclare.filter((f) => !declared.has(f)).sort(),
    extra: entries
      .map((e) => e.file)
      .filter((f) => !mustDeclareSet.has(f))
      .sort()
      .map((file) => ({
        file,
        state: added.has(file)
          ? 'new'
          : passed.has(file)
            ? 'unchanged'
            : 'not captured',
      })),
  };
};

const COMPARE_AGAIN =
  'then push to this PR (an empty commit works) so that CI compares the screenshots again';

/**
 * Reads the `key=value` lines the Visual Regression Test job writes next to
 * the listing: the PR it ran for and the merge base reg-actions compared with.
 *
 * @param {string} text
 * @returns {{ pr: string, base: string }}
 */
export const parseRegTarget = (text) => {
  const values = new Map(
    text
      .split('\n')
      .map((line) => line.trim().split('='))
      .filter((pair) => pair.length === 2),
  );
  return { pr: values.get('pr') ?? '', base: values.get('base') ?? '' };
};

/**
 * Builds the check's message.
 *
 * @param {{
 *   files: { actual: string[], expected: string[], diff: string[] },
 *   compared: { pr: string, base: string },
 *   pull: { number: string, state: string, body: string, mergeBase: string },
 *   otherPulls: number[],
 *   baselineRunUrl: string | null,
 * }} input
 * @returns {{ ok: boolean, title: string, markdown: string }}
 */
export const evaluate = ({
  files,
  compared,
  pull,
  otherPulls,
  baselineRunUrl,
}) => {
  if (pull.state !== 'open') {
    return {
      ok: false,
      title: 'The pull request is not open',
      markdown: `PR #${pull.number} is ${pull.state}; its declaration cannot cover the head any more.`,
    };
  }
  // The required check belongs to the head commit, so another PR's result on
  // the same head would stand for this one.
  if (otherPulls.length > 0) {
    return {
      ok: false,
      title: 'Another open pull request has the same head',
      markdown: `${otherPulls.map((n) => `PR #${n}`).join(', ')} also has this commit as its head, and the required check on a commit cannot tell the PRs apart. Close the other PR, then re-run the automerge-gate workflow.`,
    };
  }
  if (compared.pr === '' || compared.base === '') {
    return {
      ok: false,
      title: 'CI did not record what it compared with',
      markdown: `The CI run of this head uploaded no PR number or merge base with its listing, so the comparison cannot be tied to PR #${pull.number}; ${COMPARE_AGAIN}.`,
    };
  }
  if (compared.pr !== pull.number || compared.base !== pull.mergeBase) {
    return {
      ok: false,
      title: 'CI compared the screenshots with another base',
      markdown: `CI compared this head for PR #${compared.pr} with \`${compared.base}\`, but PR #${pull.number} now compares with \`${pull.mergeBase}\` (for example, its base branch changed). Re-running that CI run repeats the old comparison; ${COMPARE_AGAIN}.`,
    };
  }
  if (files.expected.length === 0) {
    const rerun = baselineRunUrl
      ? `Rerun CI for \`${pull.mergeBase}\` on main (${baselineRunUrl}) to regenerate it. If that run is too old to rerun (GitHub allows 30 days), rebase the PR onto main instead`
      : `Rerun CI for \`${pull.mergeBase}\` on main to regenerate it. No CI run was found for that commit, so rebase the PR onto main instead`;
    return {
      ok: false,
      title: 'The base commit has no screenshots to compare with',
      markdown: [
        `The base commit \`${pull.mergeBase}\` has no screenshots to compare with: its CI artifact \`reg\` is missing or expired, so every image looked new and nothing was compared.`,
        '',
        `${rerun}, ${COMPARE_AGAIN}.`,
      ].join('\n'),
    };
  }

  const result = classifyScreenshots(files);
  const { entries, errors } = parseDeclaration(pull.body);
  const { undeclared, extra } = compareDeclaration(result, entries);
  /** @type {string[]} */
  const problems = [];

  if (undeclared.length > 0) {
    problems.push(
      `These existing screenshots changed or were deleted, but the PR body does not declare them. Users comparing images by path would see them as diffs. If the change is intended, add each one with the reason to the PR body (the check runs again when the body is edited); otherwise fix the change.`,
      '',
      '```markdown',
      `## ${DECLARATION_HEADING}`,
      '',
      ...undeclared.map(
        (f) =>
          `- \`${f}\`: ${result.deleted.includes(f) ? '<why it was deleted>' : '<why it changed>'}`,
      ),
      '```',
      '',
    );
  }
  if (extra.length > 0) {
    problems.push(
      'These declared screenshots did not change, so the declaration no longer matches the PR. Remove them from the PR body:',
      '',
      ...extra.map(
        ({ file, state }) =>
          `- \`${file}\` (${state === 'new' ? 'new image, which needs no declaration' : state})`,
      ),
      '',
    );
  }
  if (errors.length > 0) {
    problems.push(
      `The "${DECLARATION_HEADING}" section could not be read:`,
      '',
      ...errors.map((e) => `- ${e}`),
      '',
    );
  }

  const counts = `${result.changed.length} changed, ${result.deleted.length} deleted, ${result.added.length} new, ${result.passed.length} unchanged`;
  if (problems.length > 0) {
    return {
      ok: false,
      title:
        undeclared.length > 0
          ? `${undeclared.length} screenshot change(s) not declared in the PR body`
          : 'The screenshot declaration does not match the comparison',
      markdown: [...problems, `Comparison: ${counts}.`].join('\n'),
    };
  }
  return {
    ok: true,
    title: 'Screenshot changes match the declaration',
    markdown: [
      `Comparison: ${counts}.`,
      ...(entries.length > 0
        ? [
            '',
            'Declared:',
            '',
            ...entries.map((e) => `- \`${e.file}\`: ${e.reason}`),
          ]
        : []),
      ...(result.added.length > 0
        ? [
            '',
            'New (no declaration needed):',
            '',
            ...result.added.map((f) => `- \`${f}\``),
          ]
        : []),
    ].join('\n'),
  };
};

/** @param {string[]} args */
const gh = (args) => {
  const res = spawnSync('gh', args, { encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`gh ${args.join(' ')} failed: ${res.stderr.trim()}`);
  }
  return res.stdout;
};

/** @param {string[]} args */
const ghJson = (args) => JSON.parse(gh(args));

/** @typedef {{ id: number, status: string, conclusion: string | null, html_url: string }} CiRun */

/**
 * Picks the CI run to read among those of one head. Two pull_request runs
 * can start for one head in the same second, and CI's concurrency cancels
 * one, so a cancelled run is used only when it is all there is; run ids
 * grow, timestamps can tie.
 *
 * @param {CiRun[]} runs
 * @returns {CiRun | null}
 */
export const pickCiRun = (runs) => {
  const newest = [...runs].sort((a, b) => b.id - a.id);
  return newest.find((r) => r.conclusion !== 'cancelled') ?? newest[0] ?? null;
};

/** @param {{ repo: string, sha: string, event?: string }} input */
const findCiRun = ({ repo, sha, event }) => {
  const query = `head_sha=${sha}${event ? `&event=${event}` : ''}&per_page=20`;
  /** @type {{ workflow_runs: CiRun[] }} */
  const { workflow_runs } = ghJson([
    'api',
    `repos/${repo}/actions/workflows/${CI_WORKFLOW}/runs?${query}`,
  ]);
  return pickCiRun(workflow_runs);
};

/** @param {{ ok: boolean, title: string, markdown: string }} report */
const publish = (report) => {
  const heading = `### ${report.ok ? 'Passed' : 'Failed'}: ${report.title}`;
  const text = `${heading}\n\n${report.markdown}\n`;
  console.log(text);
  if (process.env['GITHUB_STEP_SUMMARY']) {
    fs.appendFileSync(process.env['GITHUB_STEP_SUMMARY'], text);
  }
  if (!report.ok) {
    const escape = (/** @type {string} */ s) =>
      s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
    console.log(
      `::error title=${escape(report.title)}::${escape(report.markdown)}`,
    );
    process.exitCode = 1;
  }
};

/** @param {string} name */
const requireEnv = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

const main = async () => {
  const repo = requireEnv('GITHUB_REPOSITORY');
  const prNumber = requireEnv('PR_NUMBER');
  const headSha = requireEnv('HEAD_SHA');
  const deadline =
    Date.now() + Number(process.env['WAIT_MINUTES'] ?? '17') * 60_000;

  let run = findCiRun({ repo, sha: headSha, event: 'pull_request' });
  while (run?.status !== 'completed') {
    if (Date.now() > deadline) {
      publish({
        ok: false,
        title: 'CI did not finish in time',
        markdown: `No completed CI run for \`${headSha}\` ${run ? `(${run.html_url} is ${run.status})` : '(none started)'}. Re-run the automerge-gate workflow once it has finished.`,
      });
      return;
    }
    console.log(
      `Waiting for CI on ${headSha}: ${run ? `${run.html_url} is ${run.status}` : 'no run yet'}`,
    );
    await sleep(POLL_INTERVAL_MS);
    run = findCiRun({ repo, sha: headSha, event: 'pull_request' });
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reg-files-'));
  try {
    gh([
      'run',
      'download',
      String(run.id),
      '-R',
      repo,
      '-n',
      FILES_ARTIFACT,
      '-D',
      dir,
    ]);
  } catch (e) {
    console.log(e instanceof Error ? e.message : String(e));
    publish({
      ok: false,
      title: 'CI did not compare the screenshots',
      markdown: `CI run ${run.html_url} ended with \`${run.conclusion}\` and did not upload \`${FILES_ARTIFACT}\` (the Visual Regression Test job writes it). Fix CI, ${COMPARE_AGAIN}.`,
    });
    return;
  }
  const files = parseRegFiles(
    fs.readFileSync(path.join(dir, FILES_NAME), 'utf8'),
  );
  if (files.actual.length === 0) {
    throw new Error(`${FILES_NAME} lists no captured screenshots`);
  }

  /** @type {{ state: string, body: string | null, base: { sha: string } }} */
  const pull = ghJson(['api', `repos/${repo}/pulls/${prNumber}`]);
  /** @type {{ number: number, state: string, head: { sha: string } }[]} */
  const headPulls = ghJson(['api', `repos/${repo}/commits/${headSha}/pulls`]);
  // reg-actions compares with the merge base of the PR's base and head.
  const mergeBase = gh([
    'api',
    `repos/${repo}/compare/${pull.base.sha}...${headSha}`,
    '--jq',
    '.merge_base_commit.sha',
  ]).trim();

  publish(
    evaluate({
      files,
      compared: parseRegTarget(
        fs.existsSync(path.join(dir, TARGET_NAME))
          ? fs.readFileSync(path.join(dir, TARGET_NAME), 'utf8')
          : '',
      ),
      pull: {
        number: prNumber,
        state: pull.state,
        body: pull.body ?? '',
        mergeBase,
      },
      otherPulls: headPulls
        .filter(
          (p) =>
            p.state === 'open' &&
            p.head.sha === headSha &&
            String(p.number) !== prNumber,
        )
        .map((p) => p.number),
      baselineRunUrl:
        files.expected.length === 0
          ? (findCiRun({ repo, sha: mergeBase })?.html_url ?? null)
          : null,
    }),
  );
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main();
}
