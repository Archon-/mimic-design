import type { Analysis, Shadow, ShadowLayer } from '../schemas/analysis.ts';
import { parseColor, toCss } from '../utils/color.ts';
import { sanitizeCssValue } from '../utils/sanitize.ts';
import { Counter, share } from '../utils/stats.ts';
import { parsePx, round, splitTopLevel } from '../utils/units.ts';
import { get, type StyledElement } from './context.ts';

/** Parse a computed `box-shadow` (e.g. `rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, …`). */
export function parseShadow(value: string): ShadowLayer[] | null {
  if (value.trim() === '' || value.trim() === 'none') return null;
  const layers: ShadowLayer[] = [];
  for (const layer of splitTopLevel(value, ',')) {
    const tokens = splitTopLevel(layer, ' ');
    let inset = false;
    let colorValue: string | null = null;
    const lengths: number[] = [];
    for (const t of tokens) {
      if (t === 'inset') {
        inset = true;
        continue;
      }
      const len = parsePx(t);
      if (len !== null) {
        lengths.push(len);
        continue;
      }
      const c = parseColor(t);
      if (c) {
        colorValue = toCss(c);
        continue;
      }
      return null; // unsupported token (calc, var) — skip the whole value
    }
    if (lengths.length < 2) return null;
    layers.push({
      offsetX: lengths[0] ?? 0,
      offsetY: lengths[1] ?? 0,
      blur: lengths[2] ?? 0,
      spread: lengths[3] ?? 0,
      color: colorValue ?? 'rgb(0 0 0 / 1)',
      inset,
    });
  }
  return layers.length > 0 ? layers : null;
}

export function shadowCss(layers: ShadowLayer[]): string {
  return layers
    .map(
      (l) =>
        `${l.inset ? 'inset ' : ''}${round(l.offsetX)}px ${round(l.offsetY)}px ${round(l.blur)}px ${round(l.spread)}px ${l.color}`,
    )
    .join(', ');
}

/** Rough elevation used for ordering shadows (larger = higher). */
export function elevation(layers: ShadowLayer[]): number {
  return Math.max(...layers.filter((l) => !l.inset).map((l) => l.blur + Math.abs(l.offsetY)), 0);
}

export function extractEffects(
  elements: StyledElement[],
  labelOf: (e: StyledElement) => string = (e) => e.el.k,
): Analysis['effects'] {
  const shadows = new Map<
    string,
    { layers: ShadowLayer[]; count: number; usedBy: Counter<string> }
  >();
  const textShadows = new Counter<string>();
  const backdrop = new Counter<string>();
  const filters = new Counter<string>();
  const opacities = new Counter<number>();

  for (const e of elements) {
    const layers = parseShadow(get(e, 'box-shadow'));
    if (layers) {
      const css = shadowCss(layers);
      const entry = shadows.get(css) ?? { layers, count: 0, usedBy: new Counter<string>() };
      entry.count++;
      entry.usedBy.add(labelOf(e));
      shadows.set(css, entry);
    }
    const ts = get(e, 'text-shadow');
    if (ts !== 'none') textShadows.add(sanitizeCssValue(ts, 160));
    const bf = get(e, 'backdrop-filter');
    if (bf !== 'none') backdrop.add(sanitizeCssValue(bf, 120));
    const f = get(e, 'filter');
    if (f !== 'none') filters.add(sanitizeCssValue(f, 120));
    const o = Number(get(e, 'opacity'));
    if (Number.isFinite(o) && o < 1) opacities.add(round(o, 2));
  }

  const total = [...shadows.values()].reduce((s, v) => s + v.count, 0);
  const shadowList: Shadow[] = [...shadows.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 6)
    .map(([css, v]) => ({
      css,
      layers: v.layers,
      count: v.count,
      share: share(v.count, total),
      usedBy: v.usedBy.top(3, 'count').map((u) => u.key),
    }))
    .sort((a, b) => elevation(a.layers) - elevation(b.layers));

  const list = (c: Counter<string>, n: number) =>
    c.top(n, 'count').map((t) => ({ value: t.key, count: t.count }));
  return {
    shadows: shadowList,
    textShadows: list(textShadows, 4),
    backdropFilters: list(backdrop, 4),
    filters: list(filters, 4),
    opacities: opacities
      .top(6, 'count')
      .map((t) => ({ value: t.key, count: t.count }))
      .sort((a, b) => a.value - b.value),
  };
}
