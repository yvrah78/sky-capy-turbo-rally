import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; font-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
};

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

export function applySecurityHeaders(res: http.ServerResponse): void {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(k, v);
  }
}

/**
 * Resolves a request pathname safely inside `distDir`, rejecting any path traversal,
 * null bytes, malformed URI sequences, dotfiles, or symlink escapes.
 */
export function resolveSafeStaticPath(distDir: string, rawPathname: string): string | null {
  if (rawPathname.includes('\0') || rawPathname.includes('\\')) {
    return null;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return null;
  }

  if (decoded.includes('\0') || decoded.includes('\\')) {
    return null;
  }

  // Reject any explicit traversal segments or dotfiles before normalization
  const segments = decoded.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === '..' || seg === '.' || seg.startsWith('.')) {
      return null;
    }
  }

  const rootResolved = path.resolve(distDir);
  const rel = segments.length === 0 ? 'index.html' : segments.join(path.sep);
  const candidate = path.resolve(rootResolved, rel);

  const relativeToRoot = path.relative(rootResolved, candidate);
  if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) {
    return null;
  }

  return candidate;
}

export function createAppHttpServer(distDir: string): http.Server {
  const resolvedDist = path.resolve(distDir);

  return http.createServer((req, res) => {
    applySecurityHeaders(res);

    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
      return;
    }

    const rawUrl = req.url ?? '/';
    const queryIdx = rawUrl.indexOf('?');
    const rawPathname = queryIdx >= 0 ? rawUrl.slice(0, queryIdx) : rawUrl;

    if (rawPathname === '/healthz') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(method === 'HEAD' ? undefined : JSON.stringify({ ok: true }));
      return;
    }

    if (rawPathname === '/favicon.ico') {
      res.writeHead(204, { 'Cache-Control': 'public, max-age=86400' });
      res.end();
      return;
    }

    const safeFile = resolveSafeStaticPath(resolvedDist, rawPathname);
    if (!safeFile) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    const serveFile = (filePath: string) => {
      let realRoot: string;
      let realFile: string;
      try {
        realRoot = fs.realpathSync(resolvedDist);
        realFile = fs.realpathSync(filePath);
      } catch {
        return false;
      }

      const rel = path.relative(realRoot, realFile);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return true;
      }

      let stat: fs.Stats;
      try {
        stat = fs.statSync(realFile);
      } catch {
        return false;
      }
      if (!stat.isFile()) return false;

      const ext = path.extname(realFile).toLowerCase();
      const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
      const cacheControl =
        ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable';

      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stat.size,
        'Cache-Control': cacheControl,
      });

      if (method === 'HEAD') {
        res.end();
      } else {
        const stream = fs.createReadStream(realFile);
        stream.on('error', () => {
          if (!res.headersSent) {
            res.writeHead(500);
          }
          res.end();
        });
        stream.pipe(res);
      }
      return true;
    };

    if (serveFile(safeFile)) {
      return;
    }

    // SPA fallback ONLY for clean extensionless routes (e.g., "/" or "/join")
    const hasExtension = path.extname(rawPathname) !== '';
    if (!hasExtension) {
      const indexHtml = path.join(resolvedDist, 'index.html');
      if (serveFile(indexHtml)) {
        return;
      }
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });
}
