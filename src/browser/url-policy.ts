import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { MimicError } from '../errors.ts';

/**
 * Destination policy for reference URLs and every request the page makes.
 *
 * - Only `http:` and `https:` targets; no embedded credentials.
 * - Loopback is allowed when the user explicitly targets a local app. Subresources may reach
 *   loopback only when the target itself is loopback.
 * - Private, link-local and CGNAT ranges require `allowPrivate`.
 * - Cloud metadata endpoints, unspecified, multicast and reserved ranges are always blocked.
 */

export type AddressClass =
  | 'public'
  | 'loopback'
  | 'private'
  | 'link-local'
  | 'cgnat'
  | 'metadata'
  | 'unspecified'
  | 'multicast'
  | 'reserved';

export type Resolver = (hostname: string) => Promise<string[]>;

export const systemResolver: Resolver = async (hostname) => {
  const results = await lookup(hostname, { all: true, order: 'verbatim' });
  return results.map((r) => r.address);
};

export interface PolicyOptions {
  allowPrivate: boolean;
  resolver?: Resolver;
}

export interface PolicyDecision {
  allowed: boolean;
  reason: string;
  classes: AddressClass[];
}

const METADATA_HOSTS = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
  'instance-data.ec2.internal',
]);
const METADATA_IPS = new Set([
  '169.254.169.254',
  '169.254.170.2',
  '100.100.100.200',
  'fd00:ec2::254',
]);

// ---------------------------------------------------------------------------------------------
// Address classification
// ---------------------------------------------------------------------------------------------

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

function inV4(ip: number, cidr: string): boolean {
  const [base, bitsStr] = cidr.split('/');
  const bits = Number(bitsStr);
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ip & mask) === (ipv4ToInt(base ?? '0.0.0.0') & mask);
}

export function classifyIPv4(ip: string): AddressClass {
  if (METADATA_IPS.has(ip)) return 'metadata';
  const n = ipv4ToInt(ip);
  if (inV4(n, '0.0.0.0/8')) return 'unspecified';
  if (inV4(n, '127.0.0.0/8')) return 'loopback';
  if (inV4(n, '10.0.0.0/8') || inV4(n, '172.16.0.0/12') || inV4(n, '192.168.0.0/16')) {
    return 'private';
  }
  if (inV4(n, '169.254.0.0/16')) return 'link-local';
  if (inV4(n, '100.64.0.0/10')) return 'cgnat';
  if (inV4(n, '224.0.0.0/4')) return 'multicast';
  if (
    inV4(n, '240.0.0.0/4') ||
    inV4(n, '192.0.0.0/24') ||
    inV4(n, '192.0.2.0/24') ||
    inV4(n, '198.18.0.0/15') ||
    inV4(n, '198.51.100.0/24') ||
    inV4(n, '203.0.113.0/24')
  ) {
    return 'reserved';
  }
  return 'public';
}

/** Expand an IPv6 address into eight 16-bit groups. Returns null when invalid. */
export function expandIPv6(input: string): number[] | null {
  let ip = input.toLowerCase();
  const zone = ip.indexOf('%');
  if (zone !== -1) ip = ip.slice(0, zone);
  let tail: number[] = [];
  const lastColon = ip.lastIndexOf(':');
  const maybeV4 = ip.slice(lastColon + 1);
  if (maybeV4.includes('.')) {
    if (isIP(maybeV4) !== 4) return null;
    const n = ipv4ToInt(maybeV4);
    tail = [(n >>> 16) & 0xffff, n & 0xffff];
    ip = `${ip.slice(0, lastColon + 1)}${tail.length ? '0:0' : ''}`;
  }
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const parse = (s: string): number[] => (s === '' ? [] : s.split(':').map((h) => parseInt(h, 16)));
  const head = parse(halves[0] ?? '');
  const rest = halves.length === 2 ? parse(halves[1] ?? '') : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 && missing !== 0) return null;
  if (missing < 0) return null;
  const groups = [
    ...head,
    ...new Array<number>(halves.length === 2 ? missing : 0).fill(0),
    ...rest,
  ];
  if (groups.length !== 8 || groups.some((g) => !Number.isInteger(g) || g < 0 || g > 0xffff)) {
    return null;
  }
  if (tail.length === 2) {
    groups[6] = tail[0] ?? 0;
    groups[7] = tail[1] ?? 0;
  }
  return groups;
}

export function classifyIPv6(ip: string): AddressClass {
  const g = expandIPv6(ip);
  if (!g) return 'reserved';
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = g;
  const embeddedV4 = `${g6 >>> 8}.${g6 & 0xff}.${g7 >>> 8}.${g7 & 0xff}`;
  if (g.every((x) => x === 0)) return 'unspecified';
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0 &&
    g6 === 0 &&
    g7 === 1
  ) {
    return 'loopback';
  }
  // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible / NAT64 (64:ff9b::a.b.c.d)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return classifyIPv4(embeddedV4);
  }
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return classifyIPv4(embeddedV4);
  }
  const normalized = g.map((x) => x.toString(16)).join(':');
  if (normalized === 'fd00:ec2:0:0:0:0:0:254') return 'metadata';
  if ((g0 & 0xffc0) === 0xfe80) return 'link-local';
  if ((g0 & 0xfe00) === 0xfc00) return 'private';
  if ((g0 & 0xff00) === 0xff00) return 'multicast';
  if (g0 === 0x2001 && g1 === 0x0db8) return 'reserved';
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return 'reserved';
  return 'public';
}

export function classifyIp(ip: string): AddressClass {
  const version = isIP(ip);
  if (version === 4) return classifyIPv4(ip);
  if (version === 6) return classifyIPv6(ip);
  return 'reserved';
}

// ---------------------------------------------------------------------------------------------
// Hostname resolution and decisions
// ---------------------------------------------------------------------------------------------

function stripBrackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
}

/** Resolve a hostname to address classes. `localhost` and `*.localhost` are loopback (RFC 6761). */
export async function classifyHost(hostname: string, resolver: Resolver): Promise<AddressClass[]> {
  const host = stripBrackets(hostname.toLowerCase()).replace(/\.$/, '');
  if (METADATA_HOSTS.has(host)) return ['metadata'];
  if (host === 'localhost' || host.endsWith('.localhost')) return ['loopback'];
  if (isIP(host)) return [classifyIp(host)];
  let addresses: string[];
  try {
    addresses = await resolver(host);
  } catch (error) {
    throw new MimicError(
      'DNS_FAILED',
      `Could not resolve "${host}".`,
      'Check the URL and your network connection.',
      { cause: error },
    );
  }
  if (addresses.length === 0) {
    throw new MimicError('DNS_FAILED', `"${host}" did not resolve to any address.`);
  }
  return [...new Set(addresses.map(classifyIp))];
}

const ALWAYS_BLOCKED = new Set<AddressClass>(['metadata', 'unspecified', 'multicast', 'reserved']);
const PRIVATE_CLASSES = new Set<AddressClass>(['private', 'link-local', 'cgnat']);

export function decide(
  classes: AddressClass[],
  context: { allowPrivate: boolean; allowLoopback: boolean },
): PolicyDecision {
  for (const c of classes) {
    if (ALWAYS_BLOCKED.has(c)) {
      return { allowed: false, reason: `${c} addresses are always blocked`, classes };
    }
    if (PRIVATE_CLASSES.has(c) && !context.allowPrivate) {
      return {
        allowed: false,
        reason: `${c} network addresses are blocked (use --allow-private for LAN development servers)`,
        classes,
      };
    }
    if (c === 'loopback' && !context.allowLoopback && !context.allowPrivate) {
      return {
        allowed: false,
        reason: 'loopback requests are only allowed when the reference URL itself is local',
        classes,
      };
    }
  }
  return { allowed: true, reason: 'allowed', classes };
}

export interface ValidatedTarget {
  url: URL;
  classes: AddressClass[];
  isLoopback: boolean;
}

/** Validate a user-supplied reference URL. Throws `MimicError` when it must not be visited. */
export async function validateTargetUrl(
  input: string,
  options: PolicyOptions,
): Promise<ValidatedTarget> {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new MimicError(
      'INVALID_URL',
      `"${input}" is not a valid absolute URL.`,
      'Pass a full URL such as https://example.com or http://localhost:3000.',
    );
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new MimicError(
      'INVALID_URL',
      `Unsupported URL scheme "${url.protocol}".`,
      'Only http: and https: URLs can be analysed.',
    );
  }
  if (url.username !== '' || url.password !== '') {
    throw new MimicError(
      'INVALID_URL',
      'URLs with embedded credentials are not allowed.',
      'Mimic Design does not log in to websites. Remove the credentials from the URL.',
    );
  }
  if (url.hostname === '') throw new MimicError('INVALID_URL', 'The URL has no host.');
  const classes = await classifyHost(url.hostname, options.resolver ?? systemResolver);
  // The explicit target may be loopback (local development); everything else follows `decide`.
  const decision = decide(classes, { allowPrivate: options.allowPrivate, allowLoopback: true });
  if (!decision.allowed) {
    throw new MimicError(
      'URL_BLOCKED',
      `Refusing to analyse ${url.origin}: ${decision.reason}.`,
      'Mimic Design blocks internal network destinations by default to prevent SSRF-style access.',
    );
  }
  return { url, classes, isLoopback: classes.every((c) => c === 'loopback') };
}

/**
 * Create a per-run request guard. Hostname decisions are cached for the lifetime of the guard.
 * Non-network schemes used by pages for inline resources (`data:`, `blob:`, `about:`) pass.
 */
export function createRequestGuard(
  target: ValidatedTarget,
  options: PolicyOptions,
): (requestUrl: string) => Promise<PolicyDecision> {
  const cache = new Map<string, Promise<PolicyDecision>>();
  const resolver = options.resolver ?? systemResolver;
  const context = { allowPrivate: options.allowPrivate, allowLoopback: target.isLoopback };
  return async (requestUrl) => {
    let url: URL;
    try {
      url = new URL(requestUrl);
    } catch {
      return { allowed: false, reason: 'unparseable URL', classes: [] };
    }
    if (url.protocol === 'data:' || url.protocol === 'blob:' || url.protocol === 'about:') {
      return { allowed: true, reason: 'inline resource', classes: [] };
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { allowed: false, reason: `scheme ${url.protocol} blocked`, classes: [] };
    }
    if (url.username !== '' || url.password !== '') {
      return { allowed: false, reason: 'credentials in URL', classes: [] };
    }
    const host = url.hostname.toLowerCase();
    let decision = cache.get(host);
    if (!decision) {
      decision = classifyHost(host, resolver).then(
        (classes) => decide(classes, context),
        () => ({ allowed: false, reason: 'DNS resolution failed', classes: [] }),
      );
      cache.set(host, decision);
    }
    return decision;
  };
}
