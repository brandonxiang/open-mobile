import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { createAgentMiddleware } from './routes';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.bin': 'application/octet-stream',
  '.map': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

export interface OpenMobileServerOptions {
  /** Directory that holds the built web app (`dist`). */
  distDir: string;
}

function resolveFile(distDir: string, urlPath: string) {
  const decoded = decodeURIComponent(urlPath.split('?')[0] ?? '/');
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const candidate = path.resolve(distDir, relative);
  if (!candidate.startsWith(distDir)) return undefined;
  if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;

  const fallback = path.join(distDir, 'index.html');
  return existsSync(fallback) ? fallback : undefined;
}

/** HTTP server that serves the built web app plus the `/api/agent/*` Pi endpoints. */
export function createOpenMobileServer({ distDir }: OpenMobileServerOptions) {
  const agentMiddleware = createAgentMiddleware();

  return http.createServer((req, res) => {
    agentMiddleware(req, res, () => {
      const file = resolveFile(distDir, req.url ?? '/');
      if (!file) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('dist/index.html not found. Run "vp build" before starting the server.');
        return;
      }

      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, {
        'content-type': MIME_TYPES[ext] ?? 'application/octet-stream',
        'cache-control': ext === '.html' ? 'no-store' : 'public, max-age=31536000, immutable',
      });
      createReadStream(file).pipe(res);
    });
  });
}
