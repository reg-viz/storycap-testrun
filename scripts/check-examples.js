import path from 'node:path';
import { $, fs, glob, YAML } from 'zx';

const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
];

const readJson = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));

const readWorkspace = async (dir) => {
  const file = path.join(dir, 'pnpm-workspace.yaml');
  return YAML.parse(await fs.readFile(file, 'utf8')) ?? {};
};

// The examples' lockfiles also hold the manifests of packages/*, so a version
// written there goes stale in them whenever Renovate updates it in the root
const checkPackageManifests = async (root) => {
  const problems = [];
  const files = await glob(['packages/*/package.json'], { cwd: root });

  for (const file of files.sort()) {
    const manifest = await readJson(path.join(root, file));
    for (const field of DEPENDENCY_FIELDS) {
      for (const [name, spec] of Object.entries(manifest[field] ?? {})) {
        if (spec.startsWith('workspace:') || spec.startsWith('catalog:')) {
          continue;
        }
        problems.push(
          `${file}: ${field}.${name} is "${spec}", which goes stale in the examples' lockfiles whenever it is updated. ` +
            `Change it to "catalog:", add ${name} to the catalog in pnpm-workspace.yaml and in the pnpm-workspace.yaml of each example that uses this package, ` +
            `then run \`pnpm install\` in the root and in those examples.`,
        );
      }
    }
  }

  return problems;
};

const checkExample = async (root, rootWorkspace, example) => {
  const problems = [];
  const dir = path.join(root, example);
  const workspace = await readWorkspace(dir);
  const catalog = workspace.catalog ?? {};
  const rootCatalog = rootWorkspace.catalog ?? {};

  // Each example is its own workspace, so the root's release age does not
  // reach the packages Renovate resolves into its lockfile
  const releaseAge = rootWorkspace.minimumReleaseAge;
  if (
    releaseAge !== undefined &&
    (workspace.minimumReleaseAge ?? 0) < releaseAge
  ) {
    problems.push(
      `${example}/pnpm-workspace.yaml: minimumReleaseAge is ${workspace.minimumReleaseAge ?? 'not set'}, below the root's ${releaseAge}. ` +
        `Set "minimumReleaseAge: ${releaseAge}".`,
    );
  }

  for (const [name, version] of Object.entries(catalog)) {
    const expected = rootCatalog[name];
    if (expected !== undefined && version !== expected) {
      problems.push(
        `${example}/pnpm-workspace.yaml: the catalog has ${name} ${version}, but the root catalog in pnpm-workspace.yaml has ${expected}. ` +
          `Set it to ${expected}, then run \`pnpm install\` in ${example}.`,
      );
    }
  }

  const manifest = await readJson(path.join(dir, 'package.json'));
  const spec =
    manifest.devDependencies?.playwright ?? manifest.dependencies?.playwright;
  if (
    spec !== undefined &&
    !spec.startsWith('catalog:') &&
    spec !== rootCatalog.playwright
  ) {
    problems.push(
      `${example}/package.json: playwright is "${spec}", but the root catalog in pnpm-workspace.yaml has ${rootCatalog.playwright}, ` +
        `the version whose browser build the e2e run installs. ` +
        `Set "playwright": "${rootCatalog.playwright}", then run \`pnpm install\` in ${example}.`,
    );
  }

  return problems;
};

// `install --dry-run` prints where each build of this Playwright version is
// installed, without launching a browser. The examples launch Chromium
// headless, which runs the headless shell build, so only that one is needed.
// Playwright writes the marker last, so a download cut short has none
const checkChromium = async (root, version) => {
  const { stdout } = await $({
    cwd: root,
    quiet: true,
  })`pnpm exec playwright install --dry-run chromium`;
  const shell = stdout.match(
    /\(playwright chromium-headless-shell v\d+\)\s*\n\s*Install location:\s+(.+)$/m,
  );

  if (shell === null) {
    return [
      `Could not find the chromium-headless-shell install location in the output of \`pnpm exec playwright install --dry-run chromium\`:\n${stdout}`,
    ];
  }

  const location = shell[1].trim();
  if (await fs.pathExists(path.join(location, 'INSTALLATION_COMPLETE'))) {
    return [];
  }

  return [
    `The Chromium build for playwright ${version} is not installed (no complete install at ${location}). ` +
      `Run \`pnpm exec playwright install chromium\` in the repository root.`,
  ];
};

/**
 * Checks that the examples can run with the root's Playwright browser build,
 * and returns one message per problem, each naming the command that fixes it.
 */
export const checkExamples = async ({ root, examples }) => {
  const rootWorkspace = await readWorkspace(root);
  const problems = await checkPackageManifests(root);

  for (const example of examples) {
    problems.push(...(await checkExample(root, rootWorkspace, example)));
  }

  problems.push(
    ...(await checkChromium(root, rootWorkspace.catalog?.playwright)),
  );

  return problems;
};
