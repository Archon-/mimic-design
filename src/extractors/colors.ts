import type { Analysis, PaletteColor } from '../schemas/analysis.ts';
import type { Capture } from '../schemas/raw.ts';
import {
  clampRgb,
  colorName,
  deltaE,
  isChromatic,
  parseColor,
  rgbToOklch,
  toHex,
  type Rgba,
} from '../utils/color.ts';
import { sanitizeCssValue } from '../utils/sanitize.ts';
import { Counter, share } from '../utils/stats.ts';
import { round } from '../utils/units.ts';
import { color, isTransparent, primaryBorder, type StyledElement } from './context.ts';

/**
 * ΔE_OK below which two colours are merged. Deliberately below the ~0.02 just-noticeable
 * difference: subtle surfaces (#f8fafc on #ffffff) are design decisions, rounding noise is not.
 */
export const CLUSTER_DELTA_E = 0.008;
export const MAX_PALETTE = 24;

type Channel = 'background' | 'text' | 'border' | 'other';

interface Observation {
  color: Rgba;
  channel: Channel;
  weight: number;
}

interface Cluster {
  rep: Rgba;
  alpha: number;
  weights: Record<Channel, number>;
  count: number;
  raw: Set<string>;
}

const alphaBucket = (a: number): number => Math.round(a * 100) / 100;

/** Collect colour observations from styled elements. Weights: area, text length, perimeter. */
export function observeColors(elements: StyledElement[]): Observation[] {
  const out: Observation[] = [];
  const byIndex = new Map<string, StyledElement>();
  for (const e of elements) byIndex.set(`${e.page}:${e.capture.viewport.name}:${e.index}`, e);

  for (const e of elements) {
    const bg = color(e, 'background-color');
    if (bg && !isTransparent(bg)) {
      const parent =
        e.el.p >= 0 ? byIndex.get(`${e.page}:${e.capture.viewport.name}:${e.el.p}`) : undefined;
      const parentBg = parent ? parseColor(parent.el.bg) : null;
      const repaint = !parentBg || deltaE(parentBg, bg) > 0.001 || parentBg.a !== bg.a;
      if (repaint)
        out.push({ color: bg, channel: 'background', weight: Math.max(1, e.el.w * e.el.h) });
    }
    if (e.el.tl > 0) {
      const fg = color(e, 'color');
      if (fg && !isTransparent(fg)) out.push({ color: fg, channel: 'text', weight: e.el.tl });
    }
    const border = primaryBorder(e);
    if (border) {
      const c = parseColor(border.color);
      if (c && !isTransparent(c)) {
        out.push({ color: c, channel: 'border', weight: Math.max(1, 2 * (e.el.w + e.el.h)) });
      }
    }
    const image = e.style['background-image'];
    if (image?.includes('gradient(')) {
      // Gradient stops paint the element's area, shared between the stops.
      const stops = gradientColors(image);
      for (const stop of stops) {
        out.push({
          color: stop,
          channel: 'background',
          weight: Math.max(1, (e.el.w * e.el.h) / stops.length),
        });
      }
    }
  }
  return out;
}

const COLOR_TOKEN = /#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)/gi;

export function gradientColors(value: string): Rgba[] {
  return [...value.matchAll(COLOR_TOKEN)]
    .map((m) => parseColor(m[0]))
    .filter((c): c is Rgba => c !== null && !isTransparent(c));
}

function cluster(observations: Observation[]): Cluster[] {
  // Heaviest observations first so representatives are the most used values.
  const sorted = [...observations].sort((a, b) => b.weight - a.weight);
  const clusters: Cluster[] = [];
  for (const o of sorted) {
    const c = clampRgb(o.color);
    const alpha = alphaBucket(c.a);
    let target = clusters.find((k) => k.alpha === alpha && deltaE(k.rep, c) < CLUSTER_DELTA_E);
    if (!target) {
      target = {
        rep: c,
        alpha,
        weights: { background: 0, text: 0, border: 0, other: 0 },
        count: 0,
        raw: new Set(),
      };
      clusters.push(target);
    }
    target.weights[o.channel] += o.weight;
    target.count++;
    target.raw.add(`${toHex(c)}/${alpha}`);
  }
  return clusters;
}

export interface ColorExtraction {
  palette: PaletteColor[];
  gradients: Analysis['colors']['gradients'];
  customProperties: Analysis['colors']['customProperties'];
  themeColorMeta: string | null;
  /** Find the palette entry for a colour (same clustering rule), if any. */
  match: (c: Rgba | null) => PaletteColor | null;
}

export function extractColors(elements: StyledElement[], captures: Capture[]): ColorExtraction {
  const observations = observeColors(elements);
  const clusters = cluster(observations);

  const totals: Record<Channel, number> = { background: 0, text: 0, border: 0, other: 0 };
  for (const c of clusters)
    for (const ch of Object.keys(totals) as Channel[]) totals[ch] += c.weights[ch];
  const norm = (c: Cluster, ch: Channel): number =>
    totals[ch] > 0 ? c.weights[ch] / totals[ch] : 0;
  const score = (c: Cluster): number =>
    norm(c, 'background') + norm(c, 'text') + 0.5 * norm(c, 'border') + 0.25 * norm(c, 'other');

  const ranked = [...clusters].sort((a, b) => score(b) - score(a) || b.count - a.count);
  const selected = ranked.slice(0, MAX_PALETTE);
  const totalScore = selected.reduce((s, c) => s + score(c), 0);

  // Custom properties (theme scopes) that resolve to colours.
  const customProps = new Map<string, Analysis['colors']['customProperties'][number]>();
  for (const capture of captures) {
    for (const p of capture.data.customProperties) {
      if (!p.color || p.scope === 'component') continue;
      const c = parseColor(p.color);
      if (!c) continue;
      const key = `${p.scope}|${p.name}`;
      if (!customProps.has(key)) {
        customProps.set(key, { name: p.name, hex: toHex(c), alpha: round(c.a, 3), scope: p.scope });
      }
    }
  }

  const usedNames = new Map<string, number>();
  const palette: PaletteColor[] = selected.map((c) => {
    const base = colorName(c.rep) + (c.alpha < 1 ? `-a${Math.round(c.alpha * 100)}` : '');
    const n = (usedNames.get(base) ?? 0) + 1;
    usedNames.set(base, n);
    const o = rgbToOklch(c.rep);
    const hex = toHex(c.rep);
    const props = [...customProps.values()]
      .filter((p) => p.hex === hex && alphaBucket(p.alpha) === c.alpha && p.scope !== 'class-dark')
      .map((p) => p.name)
      .slice(0, 6);
    return {
      name: n === 1 ? base : `${base}-${n}`,
      hex,
      alpha: c.alpha,
      oklch: [round(o.l, 4), round(o.c, 4), round(o.h ?? 0, 2)],
      chromatic: isChromatic(c.rep),
      count: c.count,
      share: share(score(c), totalScore),
      usage: {
        background: round(norm(c, 'background'), 4),
        text: round(norm(c, 'text'), 4),
        border: round(norm(c, 'border'), 4),
        other: round(norm(c, 'other'), 4),
      },
      merged: c.raw.size,
      customProperties: props,
    };
  });

  const match = (input: Rgba | null): PaletteColor | null => {
    if (!input) return null;
    const c = clampRgb(input);
    const alpha = alphaBucket(c.a);
    let best: PaletteColor | null = null;
    let bestDist = CLUSTER_DELTA_E;
    for (const p of palette) {
      if (p.alpha !== alpha) continue;
      const pc = parseColor(p.hex);
      if (!pc) continue;
      const d = deltaE(pc, c);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  };

  const gradients = new Counter<string>();
  for (const e of elements) {
    const image = e.style['background-image'];
    if (image?.includes('gradient(')) gradients.add(sanitizeCssValue(image, 300));
  }

  const themeColorRaw = captures.find((c) => c.data.document.themeColor)?.data.document.themeColor;
  const themeColor = themeColorRaw ? parseColor(themeColorRaw) : null;

  return {
    palette,
    gradients: gradients.top(8, 'count').map((t) => ({ value: t.key, count: t.count })),
    customProperties: [...customProps.values()].slice(0, 60),
    themeColorMeta: themeColor ? toHex(themeColor) : null,
    match,
  };
}
