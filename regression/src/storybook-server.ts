import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

export const STORYBOOK_URL_ENVIRONMENT_VARIABLE = 'REGRESSION_STORYBOOK_URL';

const CONTENT_TYPES = new Map([
  ['.html', 'text/html'],
  ['.js', 'text/javascript'],
  ['.mjs', 'text/javascript'],
  ['.css', 'text/css'],
  ['.json', 'application/json'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.woff2', 'font/woff2'],
]);

/**
 * Builds the Storybook in `root` into `outDir`
 */
export const buildStorybook = async (
  root: string,
  outDir: string,
): Promise<void> => {
  const bin = path.join(root, 'node_modules', 'storybook', 'dist', 'bin');
  const child = spawn(
    process.execPath,
    [
      path.join(bin, 'dispatcher.js'),
      'build',
      '--test',
      '--quiet',
      '--disable-telemetry',
      '--output-dir',
      outDir,
    ],
    { cwd: root, stdio: ['ignore', 'ignore', 'pipe'] },
  );
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk;
  });
  const code = await new Promise<number | null>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  if (code !== 0) {
    throw new Error(`storybook build exited with ${code}:\n${stderr}`);
  }
};

/**
 * Serves the files of `dir` on a free localhost port
 */
export const serveDirectory = async (
  dir: string,
): Promise<{ url: string; close: () => Promise<void> }> => {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(
      new URL(req.url ?? '/', 'http://localhost').pathname,
    );
    const file = path.join(
      dir,
      pathname,
      pathname.endsWith('/') ? 'index.html' : '',
    );
    if (!file.startsWith(dir + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    fs.readFile(file).then(
      (body) => {
        res.writeHead(200, {
          'content-type':
            CONTENT_TYPES.get(path.extname(file)) ?? 'application/octet-stream',
        });
        res.end(body);
      },
      () => {
        res.writeHead(404).end();
      },
    );
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error == null ? resolve() : reject(error)));
      }),
  };
};
