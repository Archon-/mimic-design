import type { Analysis, TypeRole, TypeStyle } from '../schemas/analysis.ts';
import type { Capture } from '../schemas/raw.ts';
import { sanitizeFontFamily, sanitizeText } from '../utils/sanitize.ts';
import { Counter, median, share } from '../utils/stats.ts';
import { parsePx, round } from '../utils/units.ts';
import { fontWeight, get, primaryFamily, type StyledElement } from './context.ts';

const GENERIC_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  'math',
  'emoji',
  'fangsong',
  '-apple-system',
  'blinkmacsystemfont',
]);
const MONO_NAME = /mono|code|consol|menlo|courier|fira code|jetbrains|source code|sf mono|hack\b/i;
const MAX_STYLES = 14;

export interface TypographyExtraction {
  typography: Analysis['typography'];
  /** Style id lookup for an element. */
  styleOf: (e: StyledElement) => TypeStyle | undefined;
}

interface Draft {
  key: string;
  family: string;
  stack: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number | null;
  letterSpacing: number;
  textTransform: string;
  fontStyle: string;
  count: number;
  textLength: number;
  usedBy: Counter<string>;
}

/** Normalise a font stack: sanitise each family, drop empty entries, cap length. */
export function normalizeStack(stack: string): string {
  return stack
    .split(',')
    .map((f) => sanitizeFontFamily(f))
    .filter((f): f is string => f !== null)
    .slice(0, 6)
    .map((f) => (/\s/.test(f) && !GENERIC_FAMILIES.has(f.toLowerCase()) ? `"${f}"` : f))
    .join(', ');
}

export function genericOf(stack: string): string | null {
  const families = stack.split(',').map((f) => f.trim().replace(/^"|"$/g, '').toLowerCase());
  return [...families].reverse().find((f) => GENERIC_FAMILIES.has(f)) ?? null;
}

export function isMonospace(stack: string): boolean {
  const lower = stack.toLowerCase();
  return /\bmonospace\b|ui-monospace/.test(lower) || MONO_NAME.test(primaryFamily(stack));
}

/** Unitless line height from computed values (`24px` at 16px → 1.5). `normal` → null. */
export function lineHeightRatio(value: string, fontSize: number): number | null {
  const lh = parsePx(value);
  if (lh === null || fontSize <= 0) {
    const n = Number(value);
    return Number.isFinite(n) && value.trim() !== '' ? round(n, 2) : null;
  }
  return round(lh / fontSize, 2);
}

/** Letter spacing in em from computed px values. `normal` → 0. */
export function letterSpacingEm(value: string, fontSize: number): number {
  const ls = parsePx(value);
  if (ls === null || fontSize <= 0) return 0;
  return round(ls / fontSize, 3);
}

function usageLabel(e: StyledElement): string {
  if (e.el.k === 'heading') return `h${e.el.l ?? 2}`;
  if (e.el.k === 'text' || e.el.k === 'container') return e.el.t;
  return e.el.k;
}

/**
 * Estimate a modular scale ratio from distinct sizes (descending heading sizes down to body).
 * Returns the median ratio of consecutive sizes and a confidence based on their spread.
 */
export function estimateScaleRatio(sizes: number[]): { ratio: number | null; confidence: number } {
  const distinct = [...new Set(sizes.map((s) => round(s, 1)))].sort((a, b) => a - b);
  if (distinct.length < 3) return { ratio: null, confidence: 0 };
  const ratios: number[] = [];
  for (let i = 1; i < distinct.length; i++) {
    const prev = distinct[i - 1] ?? 0;
    const cur = distinct[i] ?? 0;
    if (prev > 0) ratios.push(cur / prev);
  }
  const m = median(ratios);
  if (m === null || m <= 1) return { ratio: null, confidence: 0 };
  const mean = ratios.reduce((s, r) => s + r, 0) / ratios.length;
  const sd = Math.sqrt(ratios.reduce((s, r) => s + (r - mean) ** 2, 0) / ratios.length);
  const confidence = Math.max(0, Math.min(1, 1 - sd / (mean - 1 + 1e-6) / 2));
  return { ratio: round(m, 3), confidence: round(confidence, 2) };
}

export function extractTypography(
  elements: StyledElement[],
  captures: Capture[],
): TypographyExtraction {
  const drafts = new Map<string, Draft>();
  const keyOf = new Map<StyledElement, string>();
  const familyCounter = new Counter<string>();
  const familyStack = new Map<string, string>();
  const familyUse = new Map<string, Set<'headings' | 'body' | 'ui' | 'code'>>();
  const familyWeights = new Map<string, Set<number>>();

  const text = elements.filter((e) => e.el.tl > 0);
  for (const e of text) {
    const stack = normalizeStack(get(e, 'font-family'));
    if (stack === '') continue;
    const family = primaryFamily(stack);
    const size = parsePx(get(e, 'font-size'));
    if (size === null) continue;
    const weight = fontWeight(e);
    const lh = lineHeightRatio(get(e, 'line-height'), size);
    const ls = letterSpacingEm(get(e, 'letter-spacing'), size);
    const transform = get(e, 'text-transform');
    const fstyle = get(e, 'font-style');
    const key = [family, size, weight, lh, ls, transform, fstyle].join('|');
    keyOf.set(e, key);
    let d = drafts.get(key);
    if (!d) {
      d = {
        key,
        family,
        stack,
        fontSize: round(size, 2),
        fontWeight: weight,
        lineHeight: lh,
        letterSpacing: ls,
        textTransform: transform,
        fontStyle: fstyle,
        count: 0,
        textLength: 0,
        usedBy: new Counter(),
      };
      drafts.set(key, d);
    }
    d.count++;
    d.textLength += e.el.tl;
    d.usedBy.add(usageLabel(e), e.el.tl);

    familyCounter.add(family, e.el.tl);
    if (!familyStack.has(family)) familyStack.set(family, stack);
    const use = familyUse.get(family) ?? new Set();
    if (e.el.k === 'heading') use.add('headings');
    else if (e.el.k === 'code') use.add('code');
    else if (['button', 'input', 'label', 'link', 'control'].includes(e.el.k)) use.add('ui');
    else use.add('body');
    familyUse.set(family, use);
    const weights = familyWeights.get(family) ?? new Set();
    weights.add(weight);
    familyWeights.set(family, weights);
  }

  const totalText = [...drafts.values()].reduce((s, d) => s + d.textLength, 0);
  const sortedDrafts = [...drafts.values()].sort(
    (a, b) => b.textLength - a.textLength || b.count - a.count,
  );
  const ids = new Map<string, string>();
  sortedDrafts.forEach((d, i) => ids.set(d.key, `ts-${i + 1}`));

  // Dominant style for a filter, weighted by text length.
  const dominant = (
    filter: (e: StyledElement) => boolean,
  ): { key: string; share: number } | null => {
    const c = new Counter<string>();
    for (const e of text) {
      const key = keyOf.get(e);
      if (key && filter(e)) c.add(key, e.el.tl);
    }
    const top = c.top(1)[0];
    return top ? { key: top.key, share: share(top.weight, c.totalWeight) } : null;
  };

  const roles: TypeRole[] = [];
  const addRole = (
    role: string,
    found: { key: string; share: number } | null,
    basis: TypeRole['basis'],
    rationale: string,
  ): void => {
    if (!found) return;
    const styleId = ids.get(found.key);
    if (!styleId) return;
    roles.push({ role, styleId, basis, confidence: round(found.share, 2), rationale });
  };

  for (let level = 1; level <= 6; level++) {
    addRole(
      `h${level}`,
      dominant((e) => e.el.k === 'heading' && e.el.l === level),
      'measured',
      `Dominant style of h${level} / heading level ${level} elements.`,
    );
  }
  const body = dominant(
    (e) => ['text', 'list-item', 'table-cell'].includes(e.el.k) && e.el.tl >= 20,
  );
  addRole(
    'body',
    body,
    'inferred',
    'Most text (by characters) in paragraphs, list items and cells.',
  );
  const bodySize = body ? (drafts.get(body.key)?.fontSize ?? null) : null;
  if (bodySize !== null) {
    addRole(
      'body-sm',
      dominant((e) => {
        const k = keyOf.get(e);
        const s = k ? drafts.get(k)?.fontSize : undefined;
        return (
          s !== undefined &&
          s < bodySize &&
          ['text', 'list-item', 'table-cell', 'label'].includes(e.el.k)
        );
      }),
      'inferred',
      'Most common text style smaller than body text (captions, metadata).',
    );
  }
  addRole(
    'label',
    dominant((e) => e.el.k === 'button' || e.el.k === 'label'),
    'measured',
    'Dominant text style of buttons and form labels.',
  );
  addRole(
    'code',
    dominant((e) => e.el.k === 'code'),
    'measured',
    'Dominant style of code, pre and kbd.',
  );

  const h1 = roles.find((r) => r.role === 'h1');
  const h1Size = h1 ? (sortedDrafts.find((d) => ids.get(d.key) === h1.styleId)?.fontSize ?? 0) : 0;
  const largest = sortedDrafts
    .filter((d) => d.count >= 1)
    .sort((a, b) => b.fontSize - a.fontSize)[0];
  if (largest && largest.fontSize >= Math.max(40, h1Size * 1.2)) {
    roles.unshift({
      role: 'display',
      styleId: ids.get(largest.key) ?? '',
      basis: 'inferred',
      confidence: 0.5,
      rationale: 'Largest text on the page, larger than the h1 style (hero/display text).',
    });
  }

  const roleIds = new Set(roles.map((r) => r.styleId));
  const chosen = sortedDrafts.filter((d, i) => roleIds.has(ids.get(d.key) ?? '') || i < MAX_STYLES);
  const styles: TypeStyle[] = chosen.slice(0, MAX_STYLES + roleIds.size).map((d) => ({
    id: ids.get(d.key) ?? d.key,
    family: d.family,
    stack: d.stack,
    fontSize: d.fontSize,
    fontWeight: d.fontWeight,
    lineHeight: d.lineHeight,
    letterSpacing: d.letterSpacing,
    textTransform: d.textTransform,
    fontStyle: d.fontStyle,
    count: d.count,
    textLength: d.textLength,
    share: share(d.textLength, totalText),
    usedBy: d.usedBy.top(4).map((t) => sanitizeText(t.key, 24)),
  }));

  const webfonts = new Set<string>();
  for (const c of captures) {
    for (const f of c.data.fontFaces) {
      if (f.status !== 'error') webfonts.add(f.family.toLowerCase());
    }
  }
  const families = familyCounter.top(6).map((t) => {
    const stack = familyStack.get(t.key) ?? t.key;
    return {
      family: t.key,
      stack,
      generic: genericOf(stack),
      monospace: isMonospace(stack),
      count: elements.filter(
        (e) => e.el.tl > 0 && primaryFamily(normalizeStack(get(e, 'font-family'))) === t.key,
      ).length,
      share: share(t.weight, familyCounter.totalWeight),
      usedFor: [...(familyUse.get(t.key) ?? new Set<'headings' | 'body' | 'ui' | 'code'>())].sort(),
      webfont: webfonts.has(t.key.toLowerCase()),
      weights: [...(familyWeights.get(t.key) ?? new Set<number>())].sort((a, b) => a - b),
    };
  });

  const scaleSizes = roles
    .map((r) => styles.find((s) => s.id === r.styleId)?.fontSize)
    .filter((s): s is number => s !== undefined);
  const { ratio, confidence } = estimateScaleRatio(scaleSizes);
  const rootFontSize = captures[0]?.data.document.rootFontSize ?? 16;

  const byId = new Map(styles.map((s) => [s.id, s]));
  return {
    typography: {
      rootFontSize,
      families,
      styles,
      roles,
      scale: {
        sizes: [...new Set(styles.map((s) => s.fontSize))].sort((a, b) => b - a),
        ratio,
        ratioConfidence: confidence,
      },
    },
    styleOf: (e) => {
      const key = keyOf.get(e);
      const id = key ? ids.get(key) : undefined;
      return id ? byId.get(id) : undefined;
    },
  };
}
