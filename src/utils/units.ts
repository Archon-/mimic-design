/** CSS value helpers for computed-style strings. */

/** Split on a separator that is not inside parentheses or quotes. */
export function splitTopLevel(value: string, separator = ','): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let current = '';
  for (const ch of value) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && (separator === ' ' ? /\s/.test(ch) : ch === separator)) {
      if (current.trim() !== '') parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim() !== '') parts.push(current.trim());
  return parts;
}

/** Parse a pixel length such as `16px` or `0`. Returns `null` for keywords and other units. */
export function parsePx(value: string | undefined): number | null {
  if (value === undefined) return null;
  const v = value.trim();
  if (v === '0') return 0;
  const m = /^(-?\d*\.?\d+(?:e[+-]?\d+)?)px$/i.exec(v);
  return m ? Number(m[1]) : null;
}

/** Parse a CSS time (`200ms`, `0.3s`) into milliseconds. */
export function parseTimeMs(value: string): number | null {
  const m = /^(-?\d*\.?\d+)(ms|s)$/i.exec(value.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return m[2]?.toLowerCase() === 's' ? Math.round(n * 1000) : Math.round(n);
}

/** Parse a comma-separated list of CSS times (as returned for `transition-duration`). */
export function parseTimeList(value: string | undefined): number[] {
  if (!value) return [];
  return splitTopLevel(value)
    .map(parseTimeMs)
    .filter((n): n is number => n !== null);
}

export type CubicBezier = [number, number, number, number];

const EASING_KEYWORDS: Record<string, CubicBezier> = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
};

export interface NormalizedEasing {
  /** Canonical CSS value (`cubic-bezier(...)`, `steps(...)`, `linear(...)`). */
  css: string;
  /** Keyword the value corresponds to, when it matches a CSS keyword. */
  keyword: string | null;
  /** Control points when representable as a cubic Bézier (DTCG `cubicBezier`). */
  cubicBezier: CubicBezier | null;
}

export function normalizeEasing(value: string): NormalizedEasing {
  const v = value.trim().toLowerCase().replace(/\s+/g, ' ');
  const kw = EASING_KEYWORDS[v];
  if (kw) return { css: `cubic-bezier(${kw.join(', ')})`, keyword: v, cubicBezier: kw };
  const m = /^cubic-bezier\(([^)]*)\)$/.exec(v);
  if (m) {
    const nums = (m[1] ?? '').split(',').map((s) => Number(s.trim()));
    if (nums.length === 4 && nums.every(Number.isFinite)) {
      const cb = nums as CubicBezier;
      const keyword =
        Object.entries(EASING_KEYWORDS).find(([, k]) => k.every((n, i) => n === cb[i]))?.[0] ??
        null;
      return { css: `cubic-bezier(${cb.join(', ')})`, keyword, cubicBezier: cb };
    }
  }
  return { css: v, keyword: null, cubicBezier: null };
}

/** Round to a fixed number of decimals, avoiding `-0`. */
export function round(n: number, decimals = 2): number {
  const f = 10 ** decimals;
  const r = Math.round(n * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

export function pxToRem(px: number, rootPx = 16): number {
  return round(px / rootPx, 4);
}
