import { createServer, request as httpRequest, type IncomingMessage, type Server } from 'node:http';
import { connect, isIP, type AddressInfo, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import {
  classifyHost,
  classifyIp,
  decide,
  systemResolver,
  type PolicyOptions,
} from './url-policy.ts';

/**
 * Local forward proxy that enforces the destination policy on every connection the browser
 * opens, including redirect hops and subresources that `page.route()` does not see.
 *
 * DNS is resolved here and the upstream socket connects to the vetted address, so a hostname
 * cannot be re-resolved to an internal address between validation and connection (rebinding).
 */

export interface PolicyProxy {
  /** `http://127.0.0.1:<port>` for Playwright's `proxy.server`. */
  server: string;
  blocked: { host: string; reason: string }[];
  close: () => Promise<void>;
}

interface Resolved {
  allowed: boolean;
  reason: string;
  address: string | null;
}

export async function startPolicyProxy(
  options: PolicyOptions & { allowLoopback: boolean },
): Promise<PolicyProxy> {
  const resolver = options.resolver ?? systemResolver;
  const context = { allowPrivate: options.allowPrivate, allowLoopback: options.allowLoopback };
  const blocked: PolicyProxy['blocked'] = [];
  const sockets = new Set<Socket | Duplex>();

  async function resolve(host: string): Promise<Resolved> {
    const bare = host.replace(/^\[|\]$/g, '');
    try {
      const classes = await classifyHost(bare, resolver);
      const decision = decide(classes, context);
      if (!decision.allowed) return { allowed: false, reason: decision.reason, address: null };
      if (isIP(bare)) return { allowed: true, reason: 'allowed', address: bare };
      if (bare === 'localhost' || bare.endsWith('.localhost')) {
        return { allowed: true, reason: 'allowed', address: '127.0.0.1' };
      }
      // Connect to an address that was actually vetted.
      const addresses = await resolver(bare);
      const address = addresses.find((a) => decide([classifyIp(a)], context).allowed) ?? null;
      return address
        ? { allowed: true, reason: 'allowed', address }
        : { allowed: false, reason: 'no allowed address', address: null };
    } catch {
      return { allowed: false, reason: 'DNS resolution failed', address: null };
    }
  }

  const reject = (host: string, reason: string): void => {
    if (blocked.length < 200) blocked.push({ host, reason });
  };

  const server: Server = createServer((req: IncomingMessage, res) => {
    // Plain HTTP requests arrive in absolute form: GET http://host/path HTTP/1.1
    let url: URL;
    try {
      url = new URL(req.url ?? '');
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (url.protocol !== 'http:') {
      res.writeHead(400).end();
      return;
    }
    void resolve(url.hostname).then((r) => {
      if (!r.allowed || !r.address) {
        reject(url.host, r.reason);
        res
          .writeHead(403, { 'X-Mimic-Blocked': r.reason, 'Content-Type': 'text/plain' })
          .end('Blocked by Mimic Design network policy');
        return;
      }
      const headers = { ...req.headers };
      delete headers['proxy-connection'];
      delete headers['proxy-authorization'];
      const upstream = httpRequest(
        {
          host: r.address,
          port: Number(url.port || 80),
          method: req.method,
          path: `${url.pathname}${url.search}`,
          headers: { ...headers, host: url.host },
          setHost: false,
        },
        (up) => {
          res.writeHead(up.statusCode ?? 502, up.headers);
          up.pipe(res);
        },
      );
      upstream.on('error', () => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      req.pipe(upstream);
    });
  });

  // HTTPS (and WebSocket) tunnels: CONNECT host:port
  server.on('connect', (req: IncomingMessage, client: Duplex, head: Buffer) => {
    sockets.add(client);
    client.on('close', () => sockets.delete(client));
    client.on('error', () => client.destroy());
    const target = req.url ?? '';
    const m = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(target);
    if (!m) {
      client.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    const host = m[1] ?? '';
    const port = Number(m[2]);
    void resolve(host).then((r) => {
      if (!r.allowed || !r.address) {
        reject(target, r.reason);
        client.end(`HTTP/1.1 403 Forbidden\r\nX-Mimic-Blocked: ${r.reason}\r\n\r\n`);
        return;
      }
      const upstream = connect({ host: r.address, port }, () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length > 0) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      sockets.add(upstream);
      upstream.on('close', () => sockets.delete(upstream));
      upstream.on('error', () => client.destroy());
    });
  });

  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });

  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return {
    server: `http://127.0.0.1:${port}`,
    blocked,
    close: () =>
      new Promise<void>((done) => {
        for (const s of sockets) s.destroy();
        server.close(() => {
          done();
        });
      }),
  };
}
