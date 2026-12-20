import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildStorybook,
  serveDirectory,
  STORYBOOK_URL_ENVIRONMENT_VARIABLE,
} from './storybook-server.js';
import { DIAGNOSTICS_DIR, WARNING_FREE_FILES } from './warnings.js';

const root = path.resolve(import.meta.dirname, '..');

/**
 * Fails the run when a capture of a story in `WARNING_FREE_FILES` reported a
 * warning, which the plugin lists in the diagnostics directory when the tests
 * end. An error thrown from a teardown does not change the exit code, so it
 * is set here.
 */
const failOnWarnings = async (): Promise<void> => {
  const file = path.join(DIAGNOSTICS_DIR, 'warnings.json');
  const listed = await fs.readFile(file, 'utf8').catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  });
  if (listed == null) return;
  const warnings = (
    JSON.parse(listed) as { message: string; story: { file: string } }[]
  ).filter(({ story }) => WARNING_FREE_FILES.includes(story.file));
  if (warnings.length === 0) return;
  console.error(
    `The captures reported ${warnings.length} warning(s) in a story file that must have none:\n- ${warnings.map(({ message }) => message).join('\n- ')}`,
  );
  process.exitCode = 1;
};

/**
 * Clears the images of the previous run, and builds and serves the
 * Storybook that the native full-page screenshots are taken of. The
 * commands run in this process, so they find it through the environment.
 */
export default async function setup(): Promise<() => Promise<void>> {
  await fs.rm(path.join(root, '__screenshots__'), {
    recursive: true,
    force: true,
  });
  const outDir = await fs.mkdtemp(
    path.join(os.tmpdir(), 'storycap-regression-'),
  );
  await buildStorybook(root, outDir);
  const server = await serveDirectory(outDir);
  process.env[STORYBOOK_URL_ENVIRONMENT_VARIABLE] = server.url;
  return async () => {
    delete process.env[STORYBOOK_URL_ENVIRONMENT_VARIABLE];
    await server.close();
    await fs.rm(outDir, { recursive: true, force: true });
    await failOnWarnings().catch((error: unknown) => {
      console.error('Could not read the warnings of the run:', error);
      process.exitCode = 1;
    });
  };
}
