import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildStorybook,
  serveDirectory,
  STORYBOOK_URL_ENVIRONMENT_VARIABLE,
} from './storybook-server.js';

const root = path.resolve(import.meta.dirname, '..');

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
  };
}
