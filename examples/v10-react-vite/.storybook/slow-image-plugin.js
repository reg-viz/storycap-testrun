const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#2e7d32"/></svg>';

/**
 * Serves `/__slow-image.svg?delay=<ms>` after `delay` milliseconds, so that a
 * story can hold an image that is still loading when its capture starts.
 * @returns {import('vite').Plugin}
 */
export const slowImagePlugin = () => ({
  name: 'slow-image',
  configureServer(server) {
    server.middlewares.use('/__slow-image.svg', (req, res) => {
      const url = new URL(req.url ?? '', 'http://localhost');
      const delay = Number(url.searchParams.get('delay') ?? 1500);
      setTimeout(() => {
        res.setHeader('content-type', 'image/svg+xml');
        res.setHeader('cache-control', 'no-store');
        res.end(svg);
      }, delay);
    });
  },
});
