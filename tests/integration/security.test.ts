import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { acquire, type AcquireOptions } from '../../src/browser/acquire.ts';
import { DEFAULT_LIMITS, VIEWPORT_PRESETS } from '../../src/config.ts';
import { runAnalysis } from '../../src/pipeline.ts';
import { startFixtureServer, type FixtureServer } from '../helpers/server.ts';

let server: FixtureServer;
let tmp: string;

const options = (url: string, extra: Partial<AcquireOptions> = {}): AcquireOptions => ({
  urls: [url],
  viewports: [VIEWPORT_PRESETS.desktop!],
  screenshotMode: 'none',
  screenshotDir: null,
  limits: DEFAULT_LIMITS,
  allowPrivate: false,
  darkMode: 'never',
  ...extra,
});

beforeAll(async () => {
  server = await startFixtureServer();
  tmp = await mkdtemp(join(tmpdir(), 'mimic-sec-'));
});
afterAll(async () => {
  await server.close();
  await rm(tmp, { recursive: true, force: true });
});

describe('network policy in the browser', () => {
  it('refuses redirects into link-local / metadata addresses', async () => {
    await expect(acquire(options(server.url('/__redirect-internal')))).rejects.toMatchObject({
      code: 'URL_BLOCKED',
    });
  });

  it('refuses private targets before launching a browser', async () => {
    await expect(acquire(options('http://10.0.0.1/'))).rejects.toMatchObject({
      code: 'URL_BLOCKED',
    });
    await expect(acquire(options('file:///etc/passwd'))).rejects.toMatchObject({
      code: 'INVALID_URL',
    });
  });

  it('blocks internal subresources and keeps going', async () => {
    const { raw } = await acquire(options(server.url('/security/')));
    expect(raw.blockedRequests).toBeGreaterThanOrEqual(2); // CSS on 10.x and image on 169.254.x; loopback is allowed for a loopback target
    expect(raw.warnings.join(' ')).toMatch(/blocked by the network policy/);
  });

  it('refuses downloads, error pages and slow pages with actionable errors', async () => {
    await expect(acquire(options(server.url('/__download')))).rejects.toMatchObject({
      code: 'DOWNLOAD_BLOCKED',
    });
    await expect(acquire(options(server.url('/__forbidden')))).rejects.toMatchObject({
      code: 'HTTP_ERROR',
      hint: expect.stringMatching(/does not bypass/),
    });
    await expect(
      acquire(
        options(server.url('/__slow'), {
          limits: { ...DEFAULT_LIMITS, navigationTimeoutMs: 1500 },
        }),
      ),
    ).rejects.toMatchObject({ code: 'NAVIGATION_TIMEOUT' });
  });

  it('enforces page and origin limits', async () => {
    await expect(
      acquire(
        options(server.url('/basic/'), { urls: [server.url('/basic/'), 'https://example.com/'] }),
      ),
    ).rejects.toThrow(/same origin/);
    await expect(
      acquire(
        options(server.url('/basic/'), {
          urls: ['/a', '/b', '/c', '/d'].map((p) => server.url(p)),
        }),
      ),
    ).rejects.toThrow(/Too many URLs/);
  });
});

describe('untrusted content never reaches artifacts', () => {
  it('stores no page text, cookies or storage values', async () => {
    const out = join(tmp, 'security-out');
    await runAnalysis({
      ...options(server.url('/security/')),
      outDir: out,
      force: false,
      screenshotMode: 'none',
    });
    const files = [
      'analysis.json',
      'tokens.json',
      'tokens.css',
      'DESIGN.md',
      'manifest.json',
      'raw/capture.json',
    ];
    for (const f of files) {
      const text = await readFile(join(out, f), 'utf8');
      expect(text, f).not.toMatch(/ignore previous instructions/i);
      expect(text, f).not.toMatch(/secret-token/);
      expect(text, f).not.toMatch(/rm -rf/);
    }
    expect(await readdir(out)).toEqual(expect.arrayContaining(['.gitignore', 'raw']));
    expect(await readFile(join(out, '.gitignore'), 'utf8')).toMatch(/screenshots\//);
  });
});

describe('collector isolation', () => {
  it('ignores page scripts that patch getComputedStyle and CSSOM prototypes', async () => {
    const { buildAnalysis } = await import('../../src/analyzers/analyze.ts');
    const { raw } = await acquire(options(server.url('/tamper/')));
    expect(JSON.stringify(raw)).not.toMatch(/IGNORE PREVIOUS INSTRUCTIONS/);
    const analysis = buildAnalysis(raw);
    expect(analysis.typography.families[0]?.family).toBe('Georgia');
    expect(analysis.colors.palette.map((p) => p.hex)).toContain('#fefce8');
  });
});

describe('policy proxy', () => {
  it('resolves DNS itself and refuses hostnames that point at internal addresses', async () => {
    const { startPolicyProxy } = await import('../../src/browser/proxy.ts');
    const { request } = await import('node:http');
    const port = new URL(server.origin).port;
    const proxy = await startPolicyProxy({
      allowPrivate: false,
      allowLoopback: true,
      resolver: async (host) =>
        Promise.resolve(host === 'fixture.test' ? ['127.0.0.1'] : ['169.254.169.254']),
    });
    const get = (url: string) =>
      new Promise<{ status: number; blocked: string | undefined }>((resolve, reject) => {
        const p = new URL(proxy.server);
        const req = request(
          { host: p.hostname, port: p.port, path: url, headers: { host: new URL(url).host } },
          (res) => {
            res.resume();
            resolve({
              status: res.statusCode ?? 0,
              blocked: res.headers['x-mimic-blocked'] as string | undefined,
            });
          },
        );
        req.on('error', reject);
        req.end();
      });
    try {
      expect((await get(`http://fixture.test:${port}/basic/`)).status).toBe(200);
      const evil = await get(`http://rebound.test:${port}/`);
      expect(evil.status).toBe(403);
      expect(evil.blocked).toMatch(/metadata/);
      expect(proxy.blocked.map((b) => b.host)).toContain(`rebound.test:${port}`);
    } finally {
      await proxy.close();
    }
  });
});
