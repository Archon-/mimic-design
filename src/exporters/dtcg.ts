import type { Analysis } from '../schemas/analysis.ts';
import type { MimicExtension } from '../schemas/dtcg.ts';
import { parseColor, type Rgba } from '../utils/color.ts';
import { slugify } from '../utils/sanitize.ts';
import { round } from '../utils/units.ts';
import { DTCG_EXTENSION_KEY, SCHEMA_VERSION, TOOL_NAME, TOOL_VERSION } from '../version.ts';
import { buildComponentTokens } from './component-tokens.ts';
import { breakpointNames, durationNames, sizeNames, tokenName, weightName } from './names.ts';

/**
 * Layer 4: `Analysis` → DTCG 2025.10 token tree (`tokens.json`).
 *
 * Primitives are `normalized` (clustered, frequency-ranked observations). Semantic aliases are
 * `inferred`. Users promote tokens to `approved` (or `rejected`) by editing the file.
 */

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type Group = Record<string, Json>;

function ext(e: MimicExtension): Group {
  const clean = Object.fromEntries(
    Object.entries(e as Record<string, unknown>).filter(([, v]) => v !== undefined),
  ) as Group;
  return { [DTCG_EXTENSION_KEY]: clean };
}

export function colorValue(c: Rgba): Group {
  const components = [c.r, c.g, c.b].map((v) => round(Math.min(1, Math.max(0, v)), 4));
  const hex = `#${[c.r, c.g, c.b]
    .map((v) =>
      Math.round(Math.min(1, Math.max(0, v)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
  const value: Group = { colorSpace: 'srgb', components, hex };
  if (c.a < 1) value.alpha = round(c.a, 3);
  return value;
}

const px = (value: number): Group => ({ value: round(value, 2), unit: 'px' });

/** Font family slug used for `font.family.<slug>` tokens. */
export function familyToken(family: string): string {
  return tokenName(slugify(family, 32));
}

function stackArray(stack: string): string[] {
  return stack
    .split(',')
    .map((f) => f.trim().replace(/^"|"$/g, ''))
    .filter((f) => f !== '');
}

/** Map a hex colour to a palette reference when it matches, otherwise a literal value. */
function colorRef(analysis: Analysis, css: string | null): Json {
  if (!css) return null;
  const c = parseColor(css);
  if (!c) return null;
  const hex = colorValue(c).hex;
  const alpha = round(c.a, 2);
  const p = analysis.colors.palette.find((x) => x.hex === hex && x.alpha === alpha);
  return p ? `{color.palette.${p.name}}` : colorValue(c);
}

export function buildTokens(analysis: Analysis, generatedAt: string): Group {
  const tokens: Group = {
    $schema: 'https://www.designtokens.org/schemas/2025.10/format.json',
    $description: `Design tokens extracted by Mimic Design from ${analysis.reference.urls.join(', ')}. Primitives are normalized observations; semantic tokens are heuristic inferences until approved.`,
    $extensions: {
      [DTCG_EXTENSION_KEY]: {
        schemaVersion: SCHEMA_VERSION,
        tool: `${TOOL_NAME}@${TOOL_VERSION}`,
        generatedAt,
        references: analysis.reference.urls,
      },
    },
  };

  // Colours -------------------------------------------------------------------------------------
  const palette: Group = {};
  for (const p of analysis.colors.palette) {
    const c = parseColor(p.hex);
    if (!c) continue;
    c.a = p.alpha;
    palette[p.name] = {
      $value: colorValue(c),
      $extensions: ext({
        status: 'normalized',
        confidence: 1,
        count: p.count,
        share: p.share,
        sources: ['computed-style', ...(p.customProperties.length > 0 ? ['custom-property'] : [])],
        notes:
          p.customProperties.length > 0
            ? [`custom properties: ${p.customProperties.join(', ')}`]
            : undefined,
      }),
    };
  }
  const semantic: Group = {};
  const dark: Group = {};
  for (const inf of analysis.inferences) {
    const [, group, name] = inf.token.split('.');
    if (!name) continue;
    let value: Json = inf.value;
    if (!inf.value.startsWith('{')) {
      const c = parseColor(inf.value);
      if (!c) continue;
      value = colorValue(c);
    }
    const token = {
      $value: value,
      $description: inf.rationale,
      $extensions: ext({
        status: 'inferred',
        confidence: inf.confidence,
        rationale: inf.rationale,
      }),
    };
    if (group === 'semantic') semantic[name] = token;
    else if (group === 'dark') dark[name] = token;
  }
  const color: Group = { $type: 'color', palette };
  if (Object.keys(semantic).length > 0) color.semantic = semantic;
  if (Object.keys(dark).length > 0) {
    color.dark = {
      $description: 'Semantic colours rendered with prefers-color-scheme: dark.',
      ...dark,
    };
  }
  tokens.color = color;

  // Fonts and typography ------------------------------------------------------------------------
  const { typography } = analysis;
  const families: Group = { $type: 'fontFamily' };
  for (const f of typography.families) {
    families[familyToken(f.family)] = {
      $value: stackArray(f.stack),
      $extensions: ext({
        status: 'normalized',
        confidence: 1,
        share: f.share,
        sources: ['computed-style'],
        notes: [
          `used for: ${f.usedFor.join(', ') || 'text'}`,
          f.webfont ? 'web font (not downloaded)' : 'system or unloaded font',
        ],
      }),
    };
  }
  const weights: Group = { $type: 'fontWeight' };
  for (const w of [...new Set(typography.styles.map((s) => s.fontWeight))].sort((a, b) => a - b)) {
    weights[weightName(w)] = { $value: w };
  }
  tokens.font = { family: families, weight: weights };

  const typeTokens: Group = { $type: 'typography' };
  for (const role of typography.roles) {
    const s = typography.styles.find((x) => x.id === role.styleId);
    if (!s) continue;
    const familyKey = familyToken(s.family);
    const notes: string[] = [];
    if (s.lineHeight === null)
      notes.push('line-height is "normal"; 1.2 is used as an approximation');
    if (s.textTransform !== 'none') notes.push(`text-transform: ${s.textTransform}`);
    typeTokens[tokenName(role.role)] = {
      $value: {
        fontFamily: families[familyKey] ? `{font.family.${familyKey}}` : stackArray(s.stack),
        fontSize: px(s.fontSize),
        fontWeight: s.fontWeight,
        letterSpacing: px(round(s.letterSpacing * s.fontSize, 2)),
        lineHeight: s.lineHeight ?? 1.2,
      },
      $description: role.rationale,
      $extensions: ext({
        status: role.basis === 'measured' ? 'normalized' : 'inferred',
        confidence: role.confidence,
        count: s.count,
        share: s.share,
        sources: ['computed-style'],
        notes: notes.length > 0 ? notes : undefined,
      }),
    };
  }
  tokens.typography = typeTokens;

  // Spacing, radius, borders, shadows -----------------------------------------------------------
  const spacing: Group = { $type: 'dimension' };
  const spacingNames = sizeNames(analysis.spacing.scale.length);
  analysis.spacing.scale.forEach((step, i) => {
    spacing[spacingNames[i] ?? `step-${i + 1}`] = {
      $value: px(step.value),
      $extensions: ext({
        status: 'normalized',
        confidence: 1,
        count: step.count,
        share: step.share,
        sources: ['computed-style'],
      }),
    };
  });
  if (analysis.spacing.baseUnit !== null) {
    spacing.base = {
      $value: px(analysis.spacing.baseUnit),
      $description: `Detected base unit (${Math.round(analysis.spacing.baseCoverage * 100)}% of spacing values are multiples).`,
      $extensions: ext({ status: 'inferred', confidence: analysis.spacing.baseCoverage }),
    };
  }
  tokens.spacing = spacing;

  const radius: Group = { $type: 'dimension' };
  const pxRadii = analysis.shapes.radii.filter((r) => r.px !== null);
  const radiusNames = sizeNames(pxRadii.length);
  pxRadii.forEach((r, i) => {
    radius[radiusNames[i] ?? `r-${i + 1}`] = {
      $value: px(r.px ?? 0),
      $extensions: ext({
        status: 'normalized',
        confidence: 1,
        count: r.count,
        share: r.share,
        notes: [`used by: ${r.usedBy.join(', ')}`],
      }),
    };
  });
  const full = analysis.shapes.radii.find((r) => r.value === 'full');
  if (full) {
    radius.full = {
      $value: px(9999),
      $description: 'Pill / circle radius.',
      $extensions: ext({
        status: 'normalized',
        confidence: 1,
        count: full.count,
        share: full.share,
      }),
    };
  }
  tokens.radius = radius;

  const border: Group = { $type: 'border' };
  analysis.shapes.borders.slice(0, 4).forEach((b, i) => {
    border[i === 0 ? 'default' : `variant-${i + 1}`] = {
      $value: {
        color: colorRef(analysis, b.color) ?? b.color,
        width: px(b.width),
        style: [
          'solid',
          'dashed',
          'dotted',
          'double',
          'groove',
          'ridge',
          'outset',
          'inset',
        ].includes(b.style)
          ? b.style
          : 'solid',
      },
      $extensions: ext({ status: 'normalized', confidence: 1, count: b.count, share: b.share }),
    };
  });
  if (Object.keys(border).length > 1) tokens.border = border;

  const shadow: Group = { $type: 'shadow' };
  const shadowNames = sizeNames(analysis.effects.shadows.length);
  analysis.effects.shadows.forEach((s, i) => {
    shadow[shadowNames[i] ?? `level-${i + 1}`] = {
      $value: s.layers.map((l) => {
        const c = parseColor(l.color) ?? { r: 0, g: 0, b: 0, a: 1 };
        const layer: Group = {
          color: colorValue(c),
          offsetX: px(l.offsetX),
          offsetY: px(l.offsetY),
          blur: px(l.blur),
          spread: px(l.spread),
        };
        if (l.inset) layer.inset = true;
        return layer;
      }),
      $extensions: ext({
        status: 'normalized',
        confidence: 1,
        count: s.count,
        share: s.share,
        notes: [`used by: ${s.usedBy.join(', ')}`],
      }),
    };
  });
  if (Object.keys(shadow).length > 1) tokens.shadow = shadow;

  // Components ----------------------------------------------------------------------------------
  const component = buildComponentTokens(analysis, {
    color: (css) => colorRef(analysis, css),
    family: (name) => {
      const key = familyToken(name);
      return families[key] ? `{font.family.${key}}` : null;
    },
  });
  if (component) tokens.component = component;

  // Motion --------------------------------------------------------------------------------------
  const durations = analysis.motion.durations.slice(0, 7);
  if (durations.length > 0) {
    const names = durationNames(durations.length);
    const duration: Group = { $type: 'duration' };
    durations.forEach((d, i) => {
      duration[names[i] ?? `d-${i + 1}`] = {
        $value: { value: d.ms, unit: 'ms' },
        $extensions: ext({ status: 'normalized', confidence: 1, count: d.count }),
      };
    });
    tokens.duration = duration;
  }
  const curves = analysis.motion.easings.filter((e) => e.cubicBezier !== null);
  if (curves.length > 0) {
    // Keyword names follow Tailwind's --ease-* convention: ease-out → out, ease → default.
    const KEYWORD_NAMES: Record<string, string> = {
      ease: 'default',
      'ease-in': 'in',
      'ease-out': 'out',
      'ease-in-out': 'in-out',
      linear: 'linear',
    };
    const easing: Group = { $type: 'cubicBezier' };
    let custom = 0;
    for (const e of curves) {
      const name = (e.keyword ? KEYWORD_NAMES[e.keyword] : undefined) ?? `curve-${++custom}`;
      if (easing[name]) continue;
      easing[name] = {
        $value: e.cubicBezier ?? [0, 0, 1, 1],
        $extensions: ext({ status: 'normalized', confidence: 1, count: e.count }),
      };
    }
    tokens.easing = easing;
  }

  // Layout --------------------------------------------------------------------------------------
  const widths = [...new Set(analysis.layout.breakpoints.map((b) => b.px))].sort((a, b) => a - b);
  if (widths.length > 0) {
    const names = breakpointNames(widths);
    const breakpoint: Group = { $type: 'dimension' };
    widths.forEach((w, i) => {
      const kinds = analysis.layout.breakpoints
        .filter((b) => b.px === w)
        .map((b) => `${b.kind}-width`);
      breakpoint[names[i] ?? `bp-${w}`] = {
        $value: px(w),
        $extensions: ext({
          status: 'normalized',
          confidence: 1,
          sources: ['stylesheet'],
          notes: [`used as ${kinds.join(' and ')}`],
        }),
      };
    });
    tokens.breakpoint = breakpoint;
  }
  const containers = [...analysis.layout.containerWidths].sort((a, b) => b.count - a.count);
  if (containers.length > 0) {
    const size: Group = { $type: 'dimension' };
    containers.forEach((c, i) => {
      size[i === 0 ? 'container' : `container-${Math.round(c.px)}`] = {
        $value: px(c.px),
        $description:
          i === 0
            ? 'Most common centred content container max-width.'
            : 'Additional container max-width.',
        $extensions: ext({ status: 'normalized', confidence: 1, count: c.count }),
      };
    });
    tokens.size = size;
  }

  return tokens;
}
