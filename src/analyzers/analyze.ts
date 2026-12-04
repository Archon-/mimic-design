import { extractColors } from '../extractors/colors.ts';
import { classifyComponents, extractComponents } from '../extractors/components.ts';
import {
  color,
  isTransparent,
  px,
  styledElements,
  type StyledElement,
} from '../extractors/context.ts';
import { extractEffects } from '../extractors/effects.ts';
import { extractLayout, responsiveObservations, summarizeViewport } from '../extractors/layout.ts';
import { extractMotion } from '../extractors/motion.ts';
import { extractShapes } from '../extractors/shapes.ts';
import { extractSpacing } from '../extractors/spacing.ts';
import { extractTypography } from '../extractors/typography.ts';
import { AnalysisSchema, type Analysis, type Inference } from '../schemas/analysis.ts';
import type { Capture, RawCapture, StateRule } from '../schemas/raw.ts';
import { contrastRatio, parseColor, toCss, toHex } from '../utils/color.ts';
import { Counter, median } from '../utils/stats.ts';
import { round } from '../utils/units.ts';
import { SCHEMA_VERSION } from '../version.ts';
import { brandFromText, findLogo } from './brand.ts';
import { inferSemanticColors, voteInferences, type BrandColor } from './semantics.ts';

export interface AnalyzeOptions {
  /** Viewport used for token extraction. Defaults to `desktop`, else the widest. */
  primaryViewport?: string;
  /**
   * Brand colour sampled from the logo area of a screenshot (`brandFromRaster`). When absent, a
   * coloured text wordmark is used if there is one.
   */
  brand?: BrandColor | null;
}

export function choosePrimaryViewport(raw: RawCapture, preferred?: string): string {
  const captures = raw.pages.flatMap((p) => p.captures);
  if (preferred && captures.some((c) => c.viewport.name === preferred)) return preferred;
  if (captures.some((c) => c.viewport.name === 'desktop')) return 'desktop';
  const widest = [...captures].sort((a, b) => b.viewport.width - a.viewport.width)[0];
  return widest?.viewport.name ?? 'desktop';
}

function elementsFor(
  raw: RawCapture,
  filter: (c: Capture) => boolean,
): { elements: StyledElement[]; captures: Capture[] } {
  const elements: StyledElement[] = [];
  const captures: Capture[] = [];
  raw.pages.forEach((page, pageIndex) => {
    for (const capture of page.captures) {
      if (!filter(capture)) continue;
      captures.push(capture);
      elements.push(...styledElements(capture, pageIndex));
    }
  });
  return { elements, captures };
}

/** Resolve `{color.palette.x}` references (or literal hex) to hex. */
function resolveHex(value: string | undefined, analysis: Pick<Analysis, 'colors'>): string | null {
  if (!value) return null;
  const m = /^\{color\.palette\.([^}]+)\}$/.exec(value);
  if (m) return analysis.colors.palette.find((p) => p.name === m[1])?.hex ?? null;
  return /^#[0-9a-f]{6}/.test(value) ? value.slice(0, 7) : null;
}

function accessibility(
  elements: StyledElement[],
  captures: Capture[],
  bodyStyleSize: number | null,
): Analysis['accessibility'] {
  const low = new Map<string, Analysis['accessibility']['lowContrast'][number]>();
  const ratios: number[] = [];
  const bodyRatios: number[] = [];
  let samples = 0;
  let minSize: number | null = null;
  let small = 0;
  let totalText = 0;
  for (const e of elements) {
    if (e.el.tl === 0) continue;
    const size = px(e, 'font-size');
    if (size !== null) {
      minSize = minSize === null ? size : Math.min(minSize, size);
      totalText += e.el.tl;
      if (size < 12) small += e.el.tl;
    }
    if (e.el.bi) continue; // text over images/gradients: contrast cannot be measured reliably
    const fg = color(e, 'color');
    const bg = parseColor(e.el.bg);
    if (!fg || !bg || isTransparent(fg)) continue;
    samples++;
    const ratio = round(contrastRatio(fg, bg), 2);
    ratios.push(ratio);
    if (
      bodyStyleSize !== null &&
      size === bodyStyleSize &&
      ['text', 'list-item'].includes(e.el.k)
    ) {
      bodyRatios.push(ratio);
    }
    const weight = Number(e.style['font-weight'] ?? 400);
    const large = size !== null && (size >= 24 || (size >= 18.66 && weight >= 700));
    if (ratio < (large ? 3 : 4.5)) {
      const key = `${toCss(fg)}|${toCss(bg)}|${large}`;
      const entry = low.get(key) ?? {
        foreground: toCss(fg),
        background: toCss(bg),
        ratio,
        count: 0,
        largeText: large,
      };
      entry.count++;
      low.set(key, entry);
    }
  }
  const rules = captures.flatMap((c) => c.data.stateRules);
  return {
    contrastSamples: samples,
    lowContrast: [...low.values()].sort((a, b) => b.count - a.count).slice(0, 6),
    medianBodyContrast: median(bodyRatios.length > 0 ? bodyRatios : ratios),
    minFontSize: minSize,
    smallTextShare: totalText > 0 ? round(small / totalText, 3) : 0,
    focusVisibleRules: rules.filter((r) => r.state === 'focus-visible').length,
    focusRules: rules.filter((r) => r.state === 'focus').length,
    reducedMotionSupport: captures.some((c) => c.data.stylesheets.prefersReducedMotion),
    lang: captures[0]?.data.document.lang ?? '',
  };
}

function declaredDarkTheme(captures: Capture[]): Analysis['themes']['schemes'][number] | null {
  const props = captures
    .flatMap((c) => c.data.customProperties)
    .filter((p) => p.scope === 'class-dark' && p.color);
  if (props.length === 0) return null;
  const find = (re: RegExp): string | null => {
    const p = props.find((x) => re.test(x.name));
    const c = p?.color ? parseColor(p.color) : null;
    return c ? toHex(c) : null;
  };
  return {
    scheme: 'dark',
    source: 'declared',
    background: find(/(^|-)(background|bg|surface|base)(-|$)/),
    foreground: find(/(^|-)(foreground|fg|text|content)(-|$)/),
    primary: find(/(^|-)(primary|brand|accent)(-|$)/),
  };
}

/** Layer 2: turn raw captures into the structured, deterministic analysis. */
export function buildAnalysis(raw: RawCapture, options: AnalyzeOptions = {}): Analysis {
  const primary = choosePrimaryViewport(raw, options.primaryViewport);
  const { elements, captures } = elementsFor(
    raw,
    (c) => c.viewport.name === primary && c.colorScheme === 'light',
  );
  const dark = elementsFor(raw, (c) => c.viewport.name === primary && c.colorScheme === 'dark');

  const colors = extractColors(elements, captures);
  const { typography } = extractTypography(elements, captures);
  const spacing = extractSpacing(elements);
  const groups = classifyComponents(elements);
  const componentOf = new Map<StyledElement, string>();
  for (const [kind, members] of groups) for (const m of members) componentOf.set(m, kind);
  const labelOf = (e: StyledElement): string => componentOf.get(e) ?? e.el.k;
  const shapes = extractShapes(elements, labelOf);
  const effects = extractEffects(elements, labelOf);
  const motion = extractMotion(elements, captures);
  const bodyRole = typography.roles.find((r) => r.role === 'body');
  const bodyStyle = typography.styles.find((s) => s.id === bodyRole?.styleId);
  const layout = extractLayout(elements, captures, bodyStyle?.lineHeight ?? null);

  const firstPage = raw.pages[0];
  const viewportSummaries = (firstPage?.captures ?? [])
    .filter((c) => c.colorScheme === 'light')
    .map(summarizeViewport);

  const components = extractComponents(groups, captures);
  const stateRules = captures.flatMap((c) => c.data.stateRules);

  const brand = options.brand ?? brandFromText(findLogo(raw, primary));
  const lightInput = (only: (e: StyledElement) => boolean, rules: StateRule[]) => ({
    elements: elements.filter(only),
    colors,
    buttons: (groups.get('button') ?? []).filter(only),
    links: (groups.get('link') ?? []).filter(only),
    cards: (groups.get('card') ?? []).filter(only),
    stateRules: rules,
    scheme: 'light' as const,
    brand,
  });
  // Several pages: infer roles per page and vote, so one page cannot decide alone.
  const pageIds = [...new Set(elements.map((e) => e.page))];
  const inferences: Inference[] =
    pageIds.length > 1
      ? voteInferences(
          pageIds.map((page) =>
            inferSemanticColors(
              lightInput(
                (e) => e.page === page,
                captures
                  .filter((c) => raw.pages[page]?.captures.includes(c))
                  .flatMap((c) => c.data.stateRules),
              ),
            ),
          ),
        )
      : inferSemanticColors(lightInput(() => true, stateRules));

  const partial = { colors: { palette: colors.palette } } as Pick<Analysis, 'colors'>;
  const lightValue = (token: string, list: Inference[] = inferences): string | null =>
    resolveHex(list.find((i) => i.token === token)?.value, partial);
  const schemes: Analysis['themes']['schemes'] = [
    {
      scheme: 'light',
      source: 'rendered',
      background: lightValue('color.semantic.background'),
      foreground: lightValue('color.semantic.foreground'),
      primary: lightValue('color.semantic.primary'),
    },
  ];
  let darkMode: Analysis['themes']['darkMode'] = 'none';
  if (dark.elements.length > 0) {
    const darkGroups = classifyComponents(dark.elements);
    const darkInferences = inferSemanticColors({
      elements: dark.elements,
      colors,
      buttons: darkGroups.get('button') ?? [],
      links: darkGroups.get('link') ?? [],
      cards: darkGroups.get('card') ?? [],
      stateRules: dark.captures.flatMap((c) => c.data.stateRules),
      scheme: 'dark',
    });
    const darkBg = lightValue('color.dark.background', darkInferences);
    const darkFg = lightValue('color.dark.foreground', darkInferences);
    const darkPrimary = lightValue('color.dark.primary', darkInferences);
    const light = schemes[0];
    const changed =
      (darkBg !== null && darkBg !== light?.background) ||
      (darkFg !== null && darkFg !== light?.foreground) ||
      (darkPrimary !== null && darkPrimary !== light?.primary);
    if (darkBg && changed) {
      inferences.push(...darkInferences);
      darkMode = raw.pages.some((pg) =>
        pg.captures.some((c) => c.colorScheme === 'dark' && c.themeTrigger === 'class'),
      )
        ? 'class'
        : 'prefers-color-scheme';
      schemes.push({
        scheme: 'dark',
        source: 'rendered',
        background: darkBg,
        foreground: lightValue('color.dark.foreground', darkInferences),
        primary: lightValue('color.dark.primary', darkInferences),
      });
    }
  }
  if (darkMode === 'none') {
    const declared = declaredDarkTheme(captures);
    if (declared) {
      darkMode = 'class';
      schemes.push(declared);
    }
  }

  const warnings = [...raw.warnings];
  if (elements.length === 0) warnings.push('No visible elements were captured.');
  if (!groups.get('button')?.length)
    warnings.push('No buttons were detected; primary colour confidence is reduced.');

  const analysis: Analysis = {
    schemaVersion: SCHEMA_VERSION,
    reference: {
      urls: raw.pages.map((p) => p.finalUrl),
      primaryViewport: primary,
      lang: captures[0]?.data.document.lang ?? '',
    },
    stats: {
      pages: raw.pages.length,
      captures: raw.pages.reduce((s, p) => s + p.captures.length, 0),
      elementsAnalyzed: elements.length,
      uniqueStyles: captures.reduce((s, c) => s + c.data.styles.length, 0),
      stylesheetsAccessible: Math.max(0, ...captures.map((c) => c.data.stylesheets.accessible)),
      stylesheetsInaccessible: Math.max(0, ...captures.map((c) => c.data.stylesheets.inaccessible)),
      stylesheetsRecovered: Math.max(0, ...captures.map((c) => c.data.stylesheets.recovered)),
    },
    colors: {
      palette: colors.palette,
      gradients: colors.gradients,
      customProperties: colors.customProperties,
      themeColorMeta: colors.themeColorMeta,
    },
    typography,
    spacing,
    shapes,
    effects,
    motion,
    layout,
    responsive: {
      viewports: viewportSummaries,
      observations: responsiveObservations(viewportSummaries, layout.breakpoints),
    },
    components,
    accessibility: accessibility(elements, captures, bodyStyle?.fontSize ?? null),
    themes: { schemes, darkMode },
    inferences,
    warnings: dedupe(warnings),
  };
  return AnalysisSchema.parse(analysis);
}

function dedupe(list: string[]): string[] {
  const c = new Counter<string>();
  for (const w of list) c.add(w);
  return c.sorted('count').map((t) => t.key);
}
