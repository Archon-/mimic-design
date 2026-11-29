import type { Analysis } from '../schemas/analysis.ts';
import { parseColor, toHex } from '../utils/color.ts';
import { Counter, share } from '../utils/stats.ts';
import { round } from '../utils/units.ts';
import { maxRadius, primaryBorder, type StyledElement } from './context.ts';

const PILL = 9999;

/** Classify a radius: `full` for pills and circles, otherwise px. */
export function radiusValue(e: StyledElement): { value: string; px: number | null } | null {
  const r = maxRadius(e);
  if (r.px === null) {
    return r.value.includes('%') && parseFloat(r.value) >= 50 ? { value: 'full', px: null } : null;
  }
  if (r.px <= 0) return null;
  const minSide = Math.min(e.el.w, e.el.h);
  if (r.px >= PILL || (minSide > 0 && r.px >= minSide / 2 - 0.5 && r.px > 8)) {
    return { value: 'full', px: null };
  }
  return { value: `${round(r.px, 1)}px`, px: round(r.px, 1) };
}

export function extractShapes(
  elements: StyledElement[],
  labelOf: (e: StyledElement) => string = (e) => e.el.k,
): Analysis['shapes'] {
  const radii = new Counter<string>();
  const radiusPx = new Map<string, number | null>();
  const radiusUse = new Map<string, Counter<string>>();
  const borders = new Counter<string>();

  for (const e of elements) {
    const r = radiusValue(e);
    if (r) {
      radii.add(r.value);
      radiusPx.set(r.value, r.px);
      const use = radiusUse.get(r.value) ?? new Counter<string>();
      use.add(labelOf(e));
      radiusUse.set(r.value, use);
    }
    const b = primaryBorder(e);
    if (b) {
      const c = parseColor(b.color);
      if (c && c.a > 0) borders.add(`${round(b.width, 2)}|${b.style}|${toHex(c)}`);
    }
  }

  return {
    radii: radii
      .top(8, 'count')
      .map((t) => ({
        value: t.key,
        px: radiusPx.get(t.key) ?? null,
        count: t.count,
        share: share(t.count, radii.totalCount),
        usedBy: (radiusUse.get(t.key)?.top(3, 'count') ?? []).map((u) => u.key),
      }))
      .sort((a, b) => (a.px ?? Infinity) - (b.px ?? Infinity)),
    borders: borders.top(6, 'count').map((t) => {
      const [width = '1', style = 'solid', color = '#000000'] = t.key.split('|');
      return {
        width: Number(width),
        style,
        color,
        count: t.count,
        share: share(t.count, borders.totalCount),
      };
    }),
  };
}
