// `changeset version` and `changeset status` throw a TypeError when a fixed
// group matches a workspace package that has no version (a private package
// such as regression/), which stops the Publish job on main. This looks for
// such a match up front and names the entry to fix.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync('.changeset/config.json', 'utf8'));
const workspace = JSON.parse(
  execFileSync('pnpm', ['ls', '-r', '--json', '--depth', '-1'], {
    encoding: 'utf8',
  }),
).filter((pkg) => pkg.name !== undefined);

const toRegExp = (pattern) =>
  new RegExp(
    `^${pattern
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`,
  );

const errors = [];
const grouped = new Set();

for (const key of ['fixed', 'linked']) {
  for (const group of config[key] ?? []) {
    for (const pattern of group) {
      const matches = workspace.filter((pkg) =>
        toRegExp(pattern).test(pkg.name),
      );
      if (matches.length === 0) {
        errors.push(`${key} entry "${pattern}" matches no workspace package`);
      }
      for (const pkg of matches) {
        if (key === 'fixed') grouped.add(pkg.name);
        if (pkg.version === undefined) {
          errors.push(
            `${key} entry "${pattern}" matches ${pkg.name}, which has no version, so changeset throws; list the published packages by name instead of a glob`,
          );
        }
      }
    }
  }
}

for (const pkg of workspace) {
  if (!pkg.private && !grouped.has(pkg.name)) {
    errors.push(
      `${pkg.name} is published but is in no fixed group, so it would not be released in step with the others`,
    );
  }
}

if (errors.length > 0) {
  console.error(
    `.changeset/config.json:\n${errors.map((e) => `  - ${e}`).join('\n')}`,
  );
  process.exit(1);
}
