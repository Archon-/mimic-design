import type { Analysis } from '../schemas/analysis.ts';
import {
  colorName,
  contrastRatio,
  deltaE,
  isChromatic,
  parseColor,
  rgbToOklch,
  type Rgba,
} from '../utils/color.ts';
import { dominantColors, type Raster } from '../utils/png.ts';
import { SCHEMA_VERSION } from '../version.ts';

export interface ScreenshotInput {
  /** File name, used in the reference label only. */
  name: string;
  raster: Raster;
}

const round = (n: number, digits = 3): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

function viewportName(width: number): string {
  if (width === 390) return 'mobile';
  if (width === 768) return 'tablet';
  if (width === 1440) return 'desktop';
  return `w${width}`;
}

/** Cap on the confidence of anything derived from pixels alone. */
export const SCREENSHOT_CONFIDENCE = 0.4;

/**
 * Estimate a colour system from screenshots. Only colours can be read from pixels; type, spacing
 * and layout need a browser. Everything returned is a visual estimate and is labelled as such.
 */
export function analyzeScreenshots(inputs: ScreenshotInput[]): Analysis {
  const merged: { rgb: Rgba; hex: string; share: number }[] = [];
  for (const input of inputs) {
    for (const c of dominantColors(input.raster, 16)) {
      const rgb = parseColor(c.hex);
      if (!rgb) continue;
      const weight = c.share / inputs.length;
      const existing = merged.find((m) => deltaE(m.rgb, rgb) < 0.03);
      if (existing) existing.share += weight;
      else merged.push({ rgb, hex: c.hex, share: weight });
    }
  }
  merged.sort((a, b) => b.share - a.share);
  const top = merged.slice(0, 12);
  const usedNames = new Map<string, number>();
  const palette = top.map((m) => {
    const base = colorName(m.rgb);
    const n = (usedNames.get(base) ?? 0) + 1;
    usedNames.set(base, n);
    const lch = rgbToOklch(m.rgb);
    return {
      name: n === 1 ? base : `${base}-${n}`,
      hex: m.hex,
      alpha: 1,
      oklch: [round(lch.l), round(lch.c), round(lch.h ?? 0, 1)] as [number, number, number],
      chromatic: isChromatic(m.rgb),
      count: 0,
      share: round(m.share),
      usage: { background: 0, text: 0, border: 0, other: round(m.share) },
      merged: 1,
      customProperties: [] as string[],
    };
  });

  const inferences: Analysis['inferences'] = [];
  const bg = palette[0];
  const bgRgb = bg ? parseColor(bg.hex) : null;
  const rationale = (what: string): string =>
    `Visually estimated from screenshot pixels: ${what}. Confirm before relying on it.`;
  if (bg && bgRgb) {
    inferences.push({
      token: 'color.semantic.background',
      value: `{color.palette.${bg.name}}`,
      confidence: SCREENSHOT_CONFIDENCE,
      rationale: rationale('the most common colour'),
      basis: 'heuristic',
    });
    const fg = palette
      .slice(1)
      .map((p) => ({ p, ratio: contrastRatio(parseColor(p.hex) ?? bgRgb, bgRgb) }))
      .filter((x) => x.ratio >= 3)
      .sort((a, b) => b.ratio - a.ratio)[0];
    if (fg) {
      inferences.push({
        token: 'color.semantic.foreground',
        value: `{color.palette.${fg.p.name}}`,
        confidence: SCREENSHOT_CONFIDENCE,
        rationale: rationale(
          `the colour with the strongest contrast against the background (${round(fg.ratio, 1)}:1)`,
        ),
        basis: 'heuristic',
      });
    }
    const accent = palette
      .filter((p) => p.chromatic && p.share >= 0.002)
      .sort((a, b) => b.oklch[1] * Math.sqrt(b.share) - a.oklch[1] * Math.sqrt(a.share))[0];
    if (accent) {
      inferences.push({
        token: 'color.semantic.primary',
        value: `{color.palette.${accent.name}}`,
        confidence: 0.3,
        rationale: rationale('the most saturated colour that covers a visible area'),
        basis: 'heuristic',
      });
    }
  }
  const bgLuminance = bg ? bg.oklch[0] : 1;
  const widths = [...new Set(inputs.map((i) => i.raster.width))].sort((a, b) => a - b);
  const first = inputs[0];
  const viewports = inputs.map((i) => ({
    name: viewportName(i.raster.width),
    width: i.raster.width,
    height: i.raster.height,
    scrollHeight: i.raster.height,
    rootFontSize: 16,
    bodyFontSize: null,
    h1FontSize: null,
    maxContainerWidth: null,
    maxGridColumns: null,
    navigationVisible: false,
    visibleElements: 0,
    horizontalOverflow: false,
  }));
  const primaryWidth = widths.includes(1440) ? 1440 : (widths[widths.length - 1] ?? 0);
  const label = `screenshots (${inputs.map((i) => i.name).join(', ')})`;
  return {
    schemaVersion: SCHEMA_VERSION,
    reference: {
      urls: [label],
      primaryViewport: viewportName(primaryWidth),
      lang: 'und',
    },
    stats: {
      pages: inputs.length,
      captures: inputs.length,
      elementsAnalyzed: 0,
      uniqueStyles: 0,
      stylesheetsAccessible: 0,
      stylesheetsInaccessible: 0,
      stylesheetsRecovered: 0,
    },
    colors: { palette, gradients: [], customProperties: [], themeColorMeta: null },
    typography: {
      rootFontSize: 16,
      families: [],
      styles: [],
      roles: [],
      scale: { sizes: [], ratio: null, ratioConfidence: 0 },
    },
    spacing: {
      baseUnit: null,
      baseCoverage: 0,
      scale: [],
      byProperty: { padding: [], margin: [], gap: [] },
    },
    shapes: { radii: [], borders: [] },
    effects: { shadows: [], textShadows: [], backdropFilters: [], filters: [], opacities: [] },
    motion: {
      durations: [],
      delays: [],
      easings: [],
      properties: [],
      transitions: [],
      animatedElements: 0,
      keyframes: 0,
      reducedMotionSupport: false,
    },
    layout: {
      containerWidths: [],
      display: {},
      gridColumns: [],
      textAlign: {},
      justifyContent: {},
      breakpoints: [],
      density: {
        label: 'comfortable',
        medianPadding: null,
        medianGap: null,
        medianBodyLineHeight: null,
        elementsPerViewport: 0,
      },
    },
    responsive: { viewports, observations: [] },
    components: [],
    accessibility: {
      contrastSamples: 0,
      lowContrast: [],
      medianBodyContrast: null,
      minFontSize: null,
      smallTextShare: 0,
      focusVisibleRules: 0,
      focusRules: 0,
      reducedMotionSupport: false,
      lang: 'und',
    },
    themes: {
      schemes: [
        {
          scheme: bgLuminance < 0.5 ? 'dark' : 'light',
          source: 'rendered',
          background: bg?.hex ?? null,
          foreground:
            palette.find((p) =>
              inferences.some(
                (i) =>
                  i.token === 'color.semantic.foreground' &&
                  i.value === `{color.palette.${p.name}}`,
              ),
            )?.hex ?? null,
          primary:
            palette.find((p) =>
              inferences.some(
                (i) =>
                  i.token === 'color.semantic.primary' && i.value === `{color.palette.${p.name}}`,
              ),
            )?.hex ?? null,
        },
      ],
      darkMode: 'none',
    },
    inferences,
    warnings: [
      `All values are visual estimates from ${inputs.length} screenshot(s)${first ? ` (first: ${first.raster.width}×${first.raster.height})` : ''}; nothing was measured from styles.`,
      'Only colours are estimated. Typography, spacing, radii, shadows, motion, layout and components were not analysed.',
      'Anti-aliasing and images blend into the palette; colours inside photos or gradients can appear as palette entries.',
    ],
  };
}
