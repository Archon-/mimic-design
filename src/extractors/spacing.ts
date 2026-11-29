import type { Analysis } from '../schemas/analysis.ts';
import { clusterNumbers, share, type WeightedValue } from '../utils/stats.ts';
import { round } from '../utils/units.ts';
import { get, px, type StyledElement } from './context.ts';

export const BASE_CANDIDATES = [8, 6, 5, 4, 2] as const;
const MAX_SCALE = 12;

type Step = Analysis['spacing']['scale'][number];

function toValues(raw: number[]): WeightedValue[] {
  const counts = new Map<number, number>();
  for (const v of raw) {
    const r = round(v, 1);
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  return [...counts.entries()].map(([value, count]) => ({ value, count, weight: count }));
}

/** Merge near values (±1 px up to 24 px, ±5 % above) and keep the most frequent steps. */
export function spacingScale(raw: number[], limit = MAX_SCALE): Step[] {
  const values = toValues(raw.filter((v) => v > 0));
  const total = values.reduce((s, v) => s + v.count, 0);
  const small = clusterNumbers(
    values.filter((v) => v.value <= 24),
    1,
  );
  const large = clusterNumbers(
    values.filter((v) => v.value > 24),
    0,
    0.05,
  );
  const clusters = [...small, ...large];
  const minCount = total >= 50 ? 2 : 1;
  return clusters
    .filter((c) => c.count >= minCount)
    .sort((a, b) => b.count - a.count || a.value - b.value)
    .slice(0, limit)
    .map((c) => ({ value: c.value, count: c.count, share: share(c.count, total) }))
    .sort((a, b) => a.value - b.value);
}

/** Share of values that are multiples of `base` (within 0.5 px). */
export function coverage(values: number[], base: number): number {
  const positive = values.filter((v) => v > 0);
  if (positive.length === 0) return 0;
  const hits = positive.filter((v) => Math.abs(v - Math.round(v / base) * base) <= 0.5).length;
  return hits / positive.length;
}

/**
 * Pick the largest base unit that explains most values: its coverage must be ≥ 0.75 and within
 * 0.1 of the 2 px coverage (so an 8 px base is not chosen for a 4 px system).
 */
export function detectBaseUnit(values: number[]): { base: number | null; coverage: number } {
  const finest = coverage(values, 2);
  for (const base of BASE_CANDIDATES) {
    const c = coverage(values, base);
    if (c >= 0.75 && c >= finest - 0.1) return { base, coverage: round(c, 3) };
  }
  return { base: null, coverage: round(finest, 3) };
}

export function extractSpacing(elements: StyledElement[]): Analysis['spacing'] {
  const paddings: number[] = [];
  const margins: number[] = [];
  const gaps: number[] = [];
  for (const e of elements) {
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const p = px(e, `padding-${side}`);
      if (p !== null && p > 0) paddings.push(p);
    }
    const ml = px(e, 'margin-left') ?? 0;
    const mr = px(e, 'margin-right') ?? 0;
    // Symmetric large horizontal margins are auto-centering, not spacing decisions.
    const centered = ml > 32 && Math.abs(ml - mr) <= 1;
    for (const side of ['top', 'right', 'bottom', 'left']) {
      if (centered && (side === 'left' || side === 'right')) continue;
      const m = px(e, `margin-${side}`);
      if (m !== null && m > 0 && m <= 400) margins.push(m);
    }
    const display = get(e, 'display');
    if (/flex|grid/.test(display)) {
      for (const prop of ['row-gap', 'column-gap']) {
        const g = px(e, prop);
        if (g !== null && g > 0) gaps.push(g);
      }
    }
  }
  const all = [...paddings, ...margins, ...gaps];
  const { base, coverage: cov } = detectBaseUnit(all);
  return {
    baseUnit: base,
    baseCoverage: cov,
    scale: spacingScale(all),
    byProperty: {
      padding: spacingScale(paddings, 8),
      margin: spacingScale(margins, 8),
      gap: spacingScale(gaps, 8),
    },
  };
}
