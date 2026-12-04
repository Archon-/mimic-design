import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIXTURES_DIR = resolve(fileURLToPath(new URL('../fixtures/sites', import.meta.url)));

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

export interface FixtureServer {
  origin: string;
  url: (path: string) => string;
  close: () => Promise<void>;
}

/**
 * Local fixture server (127.0.0.1, random port). Serves tests/fixtures/sites and a few
 * special routes used by security tests.
 */
export async function startFixtureServer(port = 0): Promise<FixtureServer> {
  const server: Server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
    switch (path) {
      case '/__redirect-internal':
        res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' }).end();
        return;
      case '/__download':
        res
          .writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Disposition': 'attachment; filename="data.bin"',
          })
          .end(Buffer.alloc(1024));
        return;
      case '/__forbidden':
        res.writeHead(403, { 'Content-Type': 'text/html' }).end('<h1>Forbidden</h1>');
        return;
      case '/__slow':
        // Never responds within test timeouts.
        return;
      case '/__big.css': {
        // 2.5 MB stylesheet sent in chunks without Content-Length.
        res.writeHead(200, { 'Content-Type': 'text/css' });
        const chunk = `.x{color:red}\n`.repeat(10_000);
        for (let sent = 0; sent < 2_500_000; sent += chunk.length) res.write(chunk);
        res.end(':root{--big-marker:#123456}');
        return;
      }
      case '/__stalled.css':
        // Headers and part of the body, then nothing.
        res.writeHead(200, { 'Content-Type': 'text/css' });
        res.write(':root{--stalled-marker:#654321}');
        return;
      default:
        break;
    }
    let file = normalize(join(FIXTURES_DIR, path));
    if (!file.startsWith(FIXTURES_DIR)) {
      res.writeHead(403).end();
      return;
    }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    if (extname(file) === '.html') {
      // A second origin for the same server: 127.0.0.1 and localhost are different origins.
      const altOrigin = `http://localhost:${(server.address() as AddressInfo).port}`;
      res.end(readFileSync(file, 'utf8').replaceAll('__ALT_ORIGIN__', altOrigin));
      return;
    }
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done));
  const address = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${address.port}`;
  return {
    origin,
    url: (path) => `${origin}${path.startsWith('/') ? path : `/${path}`}`,
    close: () =>
      new Promise<void>((done) => {
        server.closeAllConnections();
        server.close(() => {
          done();
        });
      }),
  };
}
