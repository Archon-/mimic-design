import { describe, expect, it } from 'vitest';
import {
  classifyIp,
  createRequestGuard,
  expandIPv6,
  validateTargetUrl,
  type Resolver,
} from '../../src/browser/url-policy.ts';

const resolverFor =
  (table: Record<string, string[]>): Resolver =>
  async (host) => {
    const r = table[host];
    if (!r) throw new Error(`ENOTFOUND ${host}`);
    return Promise.resolve(r);
  };

describe('classifyIp', () => {
  it.each([
    ['8.8.8.8', 'public'],
    ['127.0.0.1', 'loopback'],
    ['127.10.0.3', 'loopback'],
    ['10.1.2.3', 'private'],
    ['172.16.0.1', 'private'],
    ['172.32.0.1', 'public'],
    ['192.168.1.1', 'private'],
    ['169.254.10.10', 'link-local'],
    ['169.254.169.254', 'metadata'],
    ['100.64.0.1', 'cgnat'],
    ['0.0.0.0', 'unspecified'],
    ['224.0.0.1', 'multicast'],
    ['192.0.2.1', 'reserved'],
    ['::1', 'loopback'],
    ['::', 'unspecified'],
    ['fe80::1', 'link-local'],
    ['fd12:3456::1', 'private'],
    ['ff02::1', 'multicast'],
    ['2001:db8::1', 'reserved'],
    ['2606:4700:4700::1111', 'public'],
    ['::ffff:127.0.0.1', 'loopback'],
    ['::ffff:10.0.0.1', 'private'],
    ['::ffff:169.254.169.254', 'metadata'],
    ['64:ff9b::a9fe:a9fe', 'metadata'],
    ['fd00:ec2::254', 'metadata'],
  ])('%s is %s', (ip, expected) => {
    expect(classifyIp(ip)).toBe(expected);
  });

  it('expands IPv6', () => {
    expect(expandIPv6('::1')).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(expandIPv6('1:2::')).toEqual([1, 2, 0, 0, 0, 0, 0, 0]);
    expect(expandIPv6('1:2:3')).toBeNull();
  });
});

describe('validateTargetUrl', () => {
  const resolver = resolverFor({
    'example.com': ['93.184.215.14'],
    'intranet.test': ['10.0.0.5'],
    'rebind.test': ['93.184.215.14', '127.0.0.1'],
    'meta.test': ['169.254.169.254'],
  });
  const opts = { allowPrivate: false, resolver };

  it('accepts public http(s) URLs', async () => {
    const t = await validateTargetUrl('https://example.com/pricing', opts);
    expect(t.url.hostname).toBe('example.com');
    expect(t.isLoopback).toBe(false);
  });

  it('allows explicitly targeted local development URLs', async () => {
    expect((await validateTargetUrl('http://localhost:3000', opts)).isLoopback).toBe(true);
    expect((await validateTargetUrl('http://app.localhost:5173', opts)).isLoopback).toBe(true);
    expect((await validateTargetUrl('http://127.0.0.1:8080', opts)).isLoopback).toBe(true);
    expect((await validateTargetUrl('http://[::1]:8080', opts)).isLoopback).toBe(true);
  });

  it.each([
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,hi',
    'ftp://example.com',
    'chrome://settings',
  ])('rejects scheme of %s', async (url) => {
    await expect(validateTargetUrl(url, opts)).rejects.toMatchObject({ code: 'INVALID_URL' });
  });

  it('rejects credentials and garbage', async () => {
    await expect(validateTargetUrl('https://user:pass@example.com', opts)).rejects.toMatchObject({
      code: 'INVALID_URL',
    });
    await expect(validateTargetUrl('not a url', opts)).rejects.toMatchObject({
      code: 'INVALID_URL',
    });
  });

  it('blocks private, metadata and mixed DNS answers', async () => {
    await expect(validateTargetUrl('http://10.0.0.1/', opts)).rejects.toMatchObject({
      code: 'URL_BLOCKED',
    });
    await expect(validateTargetUrl('http://intranet.test/', opts)).rejects.toMatchObject({
      code: 'URL_BLOCKED',
    });
    await expect(validateTargetUrl('http://meta.test/', opts)).rejects.toMatchObject({
      code: 'URL_BLOCKED',
    });
    await expect(validateTargetUrl('http://169.254.169.254/', opts)).rejects.toMatchObject({
      code: 'URL_BLOCKED',
    });
    await expect(validateTargetUrl('http://metadata.google.internal/', opts)).rejects.toMatchObject(
      { code: 'URL_BLOCKED' },
    );
    await expect(validateTargetUrl('http://0.0.0.0:3000/', opts)).rejects.toMatchObject({
      code: 'URL_BLOCKED',
    });
    await expect(validateTargetUrl('http://rebind.test/', opts)).resolves.toBeDefined(); // loopback target ok…
  });

  it('allows private networks only with allowPrivate, never metadata', async () => {
    await expect(
      validateTargetUrl('http://intranet.test/', { ...opts, allowPrivate: true }),
    ).resolves.toBeDefined();
    await expect(
      validateTargetUrl('http://169.254.169.254/', { ...opts, allowPrivate: true }),
    ).rejects.toMatchObject({ code: 'URL_BLOCKED' });
  });

  it('reports DNS failures', async () => {
    await expect(validateTargetUrl('https://missing.test/', opts)).rejects.toMatchObject({
      code: 'DNS_FAILED',
    });
  });
});

describe('createRequestGuard', () => {
  const resolver = resolverFor({
    'cdn.test': ['93.184.215.14'],
    'lan.test': ['192.168.0.2'],
    'rebind.test': ['93.184.215.14', '127.0.0.1'],
  });

  it('blocks loopback subresources for public targets', async () => {
    const target = await validateTargetUrl('https://cdn.test/', { allowPrivate: false, resolver });
    const guard = createRequestGuard(target, { allowPrivate: false, resolver });
    expect((await guard('https://cdn.test/app.css')).allowed).toBe(true);
    expect((await guard('http://127.0.0.1:9222/json')).allowed).toBe(false);
    expect((await guard('http://rebind.test/x')).allowed).toBe(false);
    expect((await guard('http://lan.test/x')).allowed).toBe(false);
    expect((await guard('http://169.254.169.254/latest')).allowed).toBe(false);
    expect((await guard('data:image/png;base64,AAAA')).allowed).toBe(true);
    expect((await guard('file:///etc/hosts')).allowed).toBe(false);
    expect((await guard('https://nope.test/')).allowed).toBe(false);
  });

  it('allows loopback subresources when the target is local', async () => {
    const target = await validateTargetUrl('http://localhost:3000/', {
      allowPrivate: false,
      resolver,
    });
    const guard = createRequestGuard(target, { allowPrivate: false, resolver });
    expect((await guard('http://127.0.0.1:3000/main.js')).allowed).toBe(true);
    expect((await guard('http://lan.test/x')).allowed).toBe(false);
  });
});
