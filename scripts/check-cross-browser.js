// Runs the stories of examples/v10-react-vite in Chromium, Firefox and WebKit
// and fails unless every browser passes all its tests and writes the same
// images as Chromium, each with the same dimensions. The viewport resize, the
// full-page clip and the device scale factor all show up in the dimensions,
// while pixels are left alone: font rendering differs between browsers.
//
// Plain Node with no dependencies. Expects the example's dependencies and the
// three Playwright browsers to be installed.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REFERENCE_BROWSER = 'chromium';
export const BROWSERS = [REFERENCE_BROWSER, 'firefox', 'webkit'];

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

/**
 * Reads the dimensions from a PNG's IHDR chunk, which the format requires to
 * come first.
 *
 * @param {Buffer} buffer
 * @returns {{ width: number, height: number }}
 */
export const readPngSize = (buffer) => {
  if (
    buffer.length < 24 ||
    !buffer.subarray(0, 8).equals(PNG_SIGNATURE) ||
    buffer.toString('ascii', 12, 16) !== 'IHDR'
  ) {
    throw new Error('Not a PNG file');
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
};

/**
 * @typedef {Map<string, { width: number, height: number }>} ImageSizes
 */

/**
 * @param {string} dir
 * @returns {ImageSizes} keyed by the path relative to `dir`, `/`-separated
 */
export const readImageSizes = (dir) => {
  /** @type {ImageSizes} */
  const sizes = new Map();
  const files = fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.png'))
    .sort();
  for (const file of files) {
    const key = file.split(path.sep).join('/');
    sizes.set(key, readPngSize(fs.readFileSync(path.join(dir, file))));
  }
  return sizes;
};

/** @param {{ width: number, height: number }} size */
const formatSize = ({ width, height }) => `${width}x${height}`;

/**
 * Lists how `actual` differs from the reference browser's images.
 *
 * @param {ImageSizes} expected
 * @param {ImageSizes} actual
 * @returns {string[]} one line per difference, empty when they match
 */
export const compareImageSizes = (expected, actual) => {
  /** @type {string[]} */
  const problems = [];
  for (const [file, size] of expected) {
    const other = actual.get(file);
    if (other === undefined) {
      problems.push(`missing: ${file}`);
    } else if (other.width !== size.width || other.height !== size.height) {
      problems.push(
        `size: ${file} is ${formatSize(other)}, ${formatSize(size)} in ${REFERENCE_BROWSER}`,
      );
    }
  }
  for (const file of actual.keys()) {
    if (!expected.has(file)) {
      problems.push(`extra: ${file}`);
    }
  }
  return problems;
};

/**
 * @param {string} cwd
 * @param {string[]} args
 * @param {NodeJS.ProcessEnv} [env]
 */
const pnpm = (cwd, args, env = process.env) =>
  spawnSync('pnpm', args, { cwd, env, stdio: 'inherit' }).status === 0;

const main = () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const example = path.join(root, 'examples', 'v10-react-vite');
  const output = path.join(root, '__screenshots__');
  const diagnostics = path.join(root, '__storycap_diagnostics__');
  const reports = path.join(example, '__storycap_diagnostics__');
  for (const dir of [output, diagnostics, reports]) {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  /** @type {string[]} */
  const failures = [];
  /** @type {Map<string, ImageSizes>} */
  const results = new Map();
  for (const browser of BROWSERS) {
    console.log(`\n=== ${browser} ===`);
    if (!pnpm(example, ['run', 'clean'])) {
      throw new Error('pnpm run clean failed');
    }
    const passed = pnpm(example, ['run', 'test'], {
      ...process.env,
      CI: 'true',
      E2E_BROWSER: browser,
    });
    const images = path.join(example, '__screenshots__');
    if (fs.existsSync(images)) {
      fs.mkdirSync(output, { recursive: true });
      fs.renameSync(images, path.join(output, browser));
      results.set(browser, readImageSizes(path.join(output, browser)));
    }
    // The next browser's run rewrites or removes warnings.json, so each
    // browser's diagnostics are kept apart for the CI artifact.
    if (fs.existsSync(reports)) {
      fs.mkdirSync(diagnostics, { recursive: true });
      fs.renameSync(reports, path.join(diagnostics, browser));
    }
    if (!passed) {
      failures.push(`${browser}: the tests failed`);
    }
  }

  const expected = results.get(REFERENCE_BROWSER) ?? new Map();
  if (expected.size === 0) {
    failures.push(`${REFERENCE_BROWSER}: no images were written`);
  }
  console.log('');
  for (const browser of BROWSERS.slice(1)) {
    const problems = compareImageSizes(
      expected,
      results.get(browser) ?? new Map(),
    );
    console.log(
      `${browser}: ${results.get(browser)?.size ?? 0} images, ${problems.length === 0 ? `same dimensions as ${REFERENCE_BROWSER} (${expected.size})` : `${problems.length} differences`}`,
    );
    failures.push(...problems.map((problem) => `${browser}: ${problem}`));
  }

  if (failures.length > 0) {
    console.log('');
    for (const failure of failures) {
      console.log(`::error title=Cross-browser capture::${failure}`);
    }
    process.exitCode = 1;
  }
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}
