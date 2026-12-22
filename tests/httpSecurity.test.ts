import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createAppHttpServer,
  resolveSafeStaticPath,
  SECURITY_HEADERS,
} from '../src/server/httpServer.js';

function requestRaw(
  port: number,
  rawPath: string,
  method = 'GET',
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: rawPath, method },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

describe('HTTP server security headers, /healthz, and path traversal protection', () => {
  let tmpDir: string;
  let server: http.Server;
  let port: number;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-capy-dist-'));
    fs.writeFileSync(path.join(tmpDir, 'index.html'), '<!doctype html><h1>SKY CAPY</h1>');
    fs.mkdirSync(path.join(tmpDir, 'assets'));
    fs.writeFileSync(path.join(tmpDir, 'assets', 'app.js'), 'console.log("ok");');
    fs.writeFileSync(path.join(tmpDir, '.env'), 'SECRET=should_never_serve');

    server = createAppHttpServer(tmpDir);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('serves GET /healthz with 200 {"ok":true} and all security headers', async () => {
    const res = await requestRaw(port, '/healthz');
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ ok: true });
    for (const [k, expected] of Object.entries(SECURITY_HEADERS)) {
      expect(res.headers[k.toLowerCase()]).toBe(expected);
    }
    expect(res.headers['content-security-policy']).not.toContain('unsafe-eval');
  });

  it('serves index.html for / and /?room=ABC234, and rejects POST with 405', async () => {
    const rootRes = await requestRaw(port, '/?room=ABC234');
    expect(rootRes.status).toBe(200);
    expect(rootRes.body).toContain('SKY CAPY');

    const postRes = await requestRaw(port, '/healthz', 'POST');
    expect(postRes.status).toBe(405);
  });

  it('blocks path traversal, encoded traversal, dotfiles, and null bytes', async () => {
    expect(resolveSafeStaticPath(tmpDir, '/../package.json')).toBeNull();
    expect(resolveSafeStaticPath(tmpDir, '/%2e%2e/package.json')).toBeNull();
    expect(resolveSafeStaticPath(tmpDir, '/assets/../../package.json')).toBeNull();
    expect(resolveSafeStaticPath(tmpDir, '/.env')).toBeNull();
    expect(resolveSafeStaticPath(tmpDir, '/index.html%00.png')).toBeNull();
    expect(resolveSafeStaticPath(tmpDir, '/\\..\\package.json')).toBeNull();

    const r1 = await requestRaw(port, '/%2e%2e/package.json');
    expect(r1.status).toBe(400);

    const r2 = await requestRaw(port, '/.env');
    expect(r2.status).toBe(400);

    const r3 = await requestRaw(port, '/assets/missing.js');
    expect(r3.status).toBe(404);
  });
});
