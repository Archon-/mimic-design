import type {
  Analysis,
  Component,
  ComponentState,
  ComponentVariant,
  TypeStyle,
} from '../schemas/analysis.ts';
import { namedVariants } from './component-tokens.ts';
import type { Manifest } from '../schemas/manifest.ts';
import { parseColor, toHex } from '../utils/color.ts';
import { round } from '../utils/units.ts';
import { TOOL_NAME, TOOL_VERSION } from '../version.ts';
import { sizeNames } from './names.ts';

/**
 * Layer 4: `Analysis` → draft DESIGN.md.
 *
 * Format: Google's design.md (alpha) — YAML front matter with normative tokens (colors,
 * typography, rounded, spacing, components), then `##`
 * sections in canonical order (Overview, Colors, Typography, Layout, Elevation & Depth, Shapes,
 * Motion, Components, Do's and Don'ts). Mimic adds Accessibility, Implementation Guidance and
 * Sources sections at the end. Measured facts are written here; subjective interpretation is left
 * to the host agent inside `<!-- mimic:interpret … -->` blocks.
 */

export const INTERPRET_PLACEHOLDER = '_Interpretation needed:_';
export const DESIGN_SECTIONS = [
  'Overview',
  'Colors',
  'Typography',
  'Layout & Spacing',
  'Elevation & Depth',
  'Shapes',
  'Motion & Micro-interactions',
  'Components',
  "Do's and Don'ts",
  'Accessibility',
  'Implementation Guidance',
  'Sources, Confidence & Limitations',
] as const;

// ---------------------------------------------------------------------------------------------
// YAML helpers (JSON strings are valid YAML double-quoted scalars)
// ---------------------------------------------------------------------------------------------

const yamlKey = (k: string): string => (/^[a-z0-9][a-z0-9_-]*$/i.test(k) ? k : JSON.stringify(k));
const yamlStr = (s: string): string => JSON.stringify(s);

function yamlMap(entries: [string, string | number][], indent: number): string[] {
  const pad = ' '.repeat(indent);
  return entries.map(
    ([k, v]) => `${pad}${yamlKey(k)}: ${typeof v === 'number' ? String(v) : yamlStr(v)}`,
  );
}

// ---------------------------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------------------------

const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const pct = (n: number): string => `${round(n * 100, 1)}%`;
const code = (s: string): string => `\`${s.replace(/`/g, "'")}\``;

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'reference';
  }
}

function interpret(id: string, instruction: string): string {
  return `<!-- mimic:interpret ${id} -->\n${INTERPRET_PLACEHOLDER} ${instruction}\n<!-- /mimic:interpret -->`;
}

/** Hex for design.md (8-digit when translucent). */
function designHex(css: string | null): string | null {
  if (!css) return null;
  const c = parseColor(css);
  if (!c) return null;
  const hex = toHex(c);
  return c.a < 1
    ? `${hex}${Math.round(c.a * 255)
        .toString(16)
        .padStart(2, '0')}`
    : hex;
}

function semanticHex(analysis: Analysis, token: string): string | null {
  const inf = analysis.inferences.find((i) => i.token === token);
  if (!inf) return null;
  const m = /^\{color\.palette\.([^}]+)\}$/.exec(inf.value);
  if (m) {
    const p = analysis.colors.palette.find((x) => x.name === m[1]);
    if (!p) return null;
    return p.alpha < 1
      ? `${p.hex}${Math.round(p.alpha * 255)
          .toString(16)
          .padStart(2, '0')}`
      : p.hex;
  }
  return inf.value;
}

function styleById(analysis: Analysis, id: string): TypeStyle | undefined {
  return analysis.typography.styles.find((s) => s.id === id);
}

function letterSpacingCss(em: number): string {
  return em === 0 ? '0em' : `${round(em, 3)}em`;
}

// ---------------------------------------------------------------------------------------------
// Front matter
// ---------------------------------------------------------------------------------------------

interface FrontMatterContext {
  semantic: Map<string, string>; // semantic key → hex
  colorKeys: Map<string, string>; // hex → key
  radiusKeys: Map<string, string>; // "8px" → key
  typographyRoles: Map<string, string>; // "16|600" → role
}

function radiusEntries(analysis: Analysis): [string, string][] {
  const pxRadii = analysis.shapes.radii.filter((r) => r.px !== null);
  const names = sizeNames(pxRadii.length);
  const entries: [string, string][] = pxRadii.map((r, i) => [
    names[i] ?? `r${i + 1}`,
    `${r.px ?? 0}px`,
  ]);
  if (analysis.shapes.radii.some((r) => r.value === 'full')) entries.push(['full', '9999px']);
  return entries;
}

function componentEntries(
  analysis: Analysis,
  ctx: FrontMatterContext,
): [string, [string, string][]][] {
  const out: [string, [string, string][]][] = [];
  const colorRef = (css: string | null, prefer: string[]): string | null => {
    const hex = designHex(css);
    if (!hex) return null;
    const preferred = prefer.find((k) => ctx.semantic.get(k) === hex);
    if (preferred) return `{colors.${preferred}}`;
    const key = ctx.colorKeys.get(hex);
    return key ? `{colors.${key}}` : hex;
  };
  const PREFER: Record<string, { bg: string[]; fg: string[] }> = {
    button: { bg: ['primary', 'accent', 'surface'], fg: ['primary-foreground', 'foreground'] },
    input: { bg: ['background', 'surface'], fg: ['foreground'] },
    card: { bg: ['surface', 'background'], fg: ['foreground'] },
    badge: { bg: ['accent', 'surface'], fg: ['foreground'] },
    link: { bg: [], fg: ['link', 'primary', 'foreground'] },
    navigation: { bg: ['background', 'surface'], fg: ['foreground'] },
  };
  const variantProps = (v: ComponentVariant['style'], kind: string): [string, string][] => {
    const props: [string, string][] = [];
    const prefer = PREFER[kind] ?? { bg: [], fg: [] };
    const bg = colorRef(v.backgroundColor, prefer.bg);
    if (bg) props.push(['backgroundColor', bg]);
    const fg = colorRef(v.color, prefer.fg);
    if (fg) props.push(['textColor', fg]);
    if (v.fontSize !== null && v.fontWeight !== null) {
      const role = ctx.typographyRoles.get(`${v.fontSize}|${v.fontWeight}`);
      if (role) props.push(['typography', `{typography.${role}}`]);
    }
    if (v.borderRadius) {
      const key = ctx.radiusKeys.get(v.borderRadius === 'full' ? '9999px' : v.borderRadius);
      props.push([
        'rounded',
        key ? `{rounded.${key}}` : v.borderRadius === 'full' ? '9999px' : v.borderRadius,
      ]);
    }
    if (v.padding && v.padding !== '0px') props.push(['padding', v.padding]);
    if (v.height !== null) props.push(['height', `${v.height}px`]);
    return props;
  };
  for (const component of analysis.components) {
    if (!['button', 'input', 'card', 'badge', 'link', 'navigation'].includes(component.kind))
      continue;
    const named = namedVariants(analysis, component);
    if (component.kind === 'button') {
      for (const { name, variant } of named) {
        const props = variantProps(variant.style, 'button');
        if (props.length > 0) out.push([`button-${name}`, props]);
      }
      continue;
    }
    const first = named[0];
    if (!first) continue;
    const props = variantProps(first.variant.style, component.kind);
    if (props.length > 0) out.push([component.kind, props]);
  }
  return out;
}

export function buildFrontMatter(analysis: Analysis): string {
  const url = analysis.reference.urls[0] ?? '';
  const lines: string[] = ['---', 'version: "alpha"'];
  lines.push(`name: ${yamlStr(`${hostOf(url)} design language (reference)`)}`);
  lines.push(
    `description: ${yamlStr(`Design language measured from ${url} by Mimic Design. Semantic roles are inferred; review before use.`)}`,
  );

  // Colours: semantic roles first (primary is required by the format), then palette.
  const colorEntries: [string, string][] = [];
  const colorKeys = new Map<string, string>();
  const semantic = new Map<string, string>();
  for (const inf of analysis.inferences.filter((i) => i.token.startsWith('color.semantic.'))) {
    const key = inf.token.split('.')[2] ?? '';
    const hex = semanticHex(analysis, inf.token);
    if (!key || !hex) continue;
    colorEntries.push([key, hex]);
    semantic.set(key, hex);
    if (!colorKeys.has(hex)) colorKeys.set(hex, key);
  }
  if (!colorEntries.some(([k]) => k === 'primary')) {
    const fallback = analysis.colors.palette[0]?.hex ?? '#000000';
    colorEntries.unshift(['primary', fallback]);
  }
  const semanticKeys = new Set(colorEntries.map(([k]) => k));
  for (const p of analysis.colors.palette) {
    if (semanticKeys.has(p.name)) continue;
    const hex =
      p.alpha < 1
        ? `${p.hex}${Math.round(p.alpha * 255)
            .toString(16)
            .padStart(2, '0')}`
        : p.hex;
    colorEntries.push([p.name, hex]);
    if (!colorKeys.has(hex)) colorKeys.set(hex, p.name);
  }
  lines.push('colors:', ...yamlMap(colorEntries, 2));

  // Typography roles.
  const typographyRoles = new Map<string, string>();
  const typeLines: string[] = [];
  for (const role of analysis.typography.roles) {
    const s = styleById(analysis, role.styleId);
    if (!s) continue;
    const entries: [string, string | number][] = [
      ['fontFamily', s.stack.replace(/"/g, '')],
      ['fontSize', `${s.fontSize}px`],
      ['fontWeight', s.fontWeight],
    ];
    if (s.lineHeight !== null) entries.push(['lineHeight', s.lineHeight]);
    entries.push(['letterSpacing', letterSpacingCss(s.letterSpacing)]);
    typeLines.push(`  ${yamlKey(role.role)}:`, ...yamlMap(entries, 4));
    const key = `${s.fontSize}|${s.fontWeight}`;
    if (!typographyRoles.has(key)) typographyRoles.set(key, role.role);
  }
  if (typeLines.length > 0) lines.push('typography:', ...typeLines);

  const radii = radiusEntries(analysis);
  const radiusKeys = new Map(radii.map(([k, v]) => [v, k]));
  if (radii.length > 0) lines.push('rounded:', ...yamlMap(radii, 2));

  const spacingNames = sizeNames(analysis.spacing.scale.length);
  const spacing = analysis.spacing.scale.map((s, i): [string, string] => [
    spacingNames[i] ?? `s${i + 1}`,
    `${s.value}px`,
  ]);
  if (spacing.length > 0) lines.push('spacing:', ...yamlMap(spacing, 2));

  // Motion stays in prose and tokens.json: design.md linters (0.4) and Impeccable do not
  // recognise a front-matter motion group yet.

  const components = componentEntries(analysis, {
    semantic,
    colorKeys,
    radiusKeys,
    typographyRoles,
  });
  if (components.length > 0) {
    lines.push('components:');
    for (const [name, props] of components) lines.push(`  ${yamlKey(name)}:`, ...yamlMap(props, 4));
  }
  lines.push('---');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------------------------

function overview(a: Analysis): string[] {
  const chromatic = a.colors.palette.filter((p) => p.chromatic).length;
  const primary = a.inferences.find((i) => i.token === 'color.semantic.primary');
  const families =
    a.typography.families
      .map((f) => f.family)
      .slice(0, 3)
      .join(', ') || 'not detected';
  const schemes = a.themes.schemes.map((s) => `${s.scheme} (${s.source})`).join(', ');
  const durations = a.motion.durations.map((d) => d.ms);
  return [
    '## Overview',
    '',
    interpret(
      'overview',
      'In 2–3 short paragraphs, describe the overall character: mood, density, era, brand atmosphere, and what makes it recognisable. Ground every claim in the screenshots or the measurements below, and label it Observed or Inferred. End with a **Key Characteristics:** list.',
    ),
    '',
    '**Measured snapshot**',
    '',
    `- **Palette:** ${a.colors.palette.length} colours (${chromatic} saturated). Background ${code(semanticHex(a, 'color.semantic.background') ?? 'n/a')}, text ${code(semanticHex(a, 'color.semantic.foreground') ?? 'n/a')}, primary candidate ${code(semanticHex(a, 'color.semantic.primary') ?? 'n/a')}${primary ? ` (inferred, confidence ${primary.confidence})` : ''}.`,
    `- **Typography:** ${families}; ${a.typography.styles.length} text styles${a.typography.scale.ratio ? `; scale ratio ≈ ${a.typography.scale.ratio} (confidence ${a.typography.scale.ratioConfidence})` : ''}.`,
    `- **Spacing:** ${a.spacing.baseUnit ? `${a.spacing.baseUnit}px base unit (${pct(a.spacing.baseCoverage)} of values)` : 'no consistent base unit'}; density ${a.layout.density.label} (derived).`,
    `- **Shape:** radii ${a.shapes.radii.map((r) => r.value).join(', ') || 'none'}; ${a.effects.shadows.length} shadow style(s).`,
    `- **Motion:** ${durations.length > 0 ? `${Math.min(...durations)}–${Math.max(...durations)} ms transitions` : 'no transitions detected'}; reduced-motion styles ${a.motion.reducedMotionSupport ? 'present' : 'not detected'}.`,
    `- **Themes:** ${schemes}; dark mode ${a.themes.darkMode === 'none' ? 'not observed' : `via ${a.themes.darkMode}`}.`,
    '',
    '### Design Philosophy',
    '',
    interpret(
      'philosophy',
      'State the underlying design philosophy (for example: content-first editorial restraint, dense operational clarity, playful maximalism) and the evidence for it. This is an interpretation; say so.',
    ),
    '',
    '### Visual Principles',
    '',
    interpret(
      'principles',
      'List 3–5 principles, each tied to a measurement (for example: "Rationed accent: the primary colour covers 3% of painted area").',
    ),
  ];
}

function colors(a: Analysis): string[] {
  const out = ['## Colors', ''];
  const sem = a.inferences.filter((i) => i.token.startsWith('color.semantic.'));
  if (sem.length > 0) {
    out.push(
      '### Semantic roles (inferred)',
      '',
      '| Role | Value | Confidence | Rationale |',
      '| --- | --- | --- | --- |',
    );
    for (const i of sem) {
      const name = i.token.split('.')[2] ?? '';
      const palette = /^\{color\.palette\.([^}]+)\}$/.exec(i.value)?.[1];
      out.push(
        `| ${name} | ${code(semanticHex(a, i.token) ?? i.value)}${palette ? ` (${palette})` : ''} | ${i.confidence} | ${cell(i.rationale)} |`,
      );
    }
    out.push('');
  }
  out.push(
    '### Palette (measured)',
    '',
    '| Token | Value | Share | Background | Text | Border | Custom properties |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const p of a.colors.palette) {
    const value = p.alpha < 1 ? `${p.hex} @ ${p.alpha}` : p.hex;
    out.push(
      `| ${p.name} | ${code(value)} | ${pct(p.share)} | ${pct(p.usage.background)} | ${pct(p.usage.text)} | ${pct(p.usage.border)} | ${p.customProperties.map(code).join(', ') || '—'} |`,
    );
  }
  out.push(
    '',
    '_Share columns are each colour’s portion of painted background area, text characters and border length._',
  );
  if (a.colors.gradients.length > 0) {
    out.push('', '### Gradients (measured)', '');
    for (const g of a.colors.gradients) out.push(`- ${code(g.value)} (${g.count}×)`);
  }
  const dark = a.inferences.filter((i) => i.token.startsWith('color.dark.'));
  if (dark.length > 0) {
    out.push('', '### Dark scheme (rendered with prefers-color-scheme: dark, inferred roles)', '');
    for (const i of dark)
      out.push(
        `- **${i.token.split('.')[2] ?? ''}:** ${code(i.value)} (confidence ${i.confidence})`,
      );
  } else if (a.themes.darkMode === 'class') {
    const d = a.themes.schemes.find((s) => s.scheme === 'dark');
    out.push('', '### Dark scheme (declared in stylesheets, not rendered)', '');
    out.push(
      `- Background ${code(d?.background ?? 'n/a')}, foreground ${code(d?.foreground ?? 'n/a')}, primary ${code(d?.primary ?? 'n/a')} — from class-scoped custom properties (for example \`.dark\`).`,
    );
  }
  if (a.colors.customProperties.length > 0) {
    out.push('', '### Colour custom properties (measured)', '');
    for (const p of a.colors.customProperties.slice(0, 16)) {
      out.push(
        `- ${code(p.name)} → ${code(p.alpha < 1 ? `${p.hex} @ ${p.alpha}` : p.hex)} (${p.scope})`,
      );
    }
  }
  if (a.colors.themeColorMeta)
    out.push('', `\`<meta name="theme-color">\`: ${code(a.colors.themeColorMeta)}.`);
  out.push(
    '',
    interpret(
      'colors',
      'Describe the palette character in one sentence, give key colours descriptive names (e.g. "Ink Navy"), and state how colour is rationed (where the accent appears, what stays neutral). Confirm or correct the inferred roles above.',
    ),
  );
  return out;
}

function typography(a: Analysis): string[] {
  const out = ['## Typography', ''];
  for (const f of a.typography.families) {
    out.push(
      `- **${f.family}** (${f.generic ?? 'no generic fallback'}${f.monospace && f.generic !== 'monospace' ? ', monospace' : ''}${f.webfont ? ', web font' : ''}): ${f.usedFor.join(', ') || 'text'}; weights ${f.weights.join(', ')}; ${pct(f.share)} of text. Stack: ${code(f.stack)}.`,
    );
  }
  out.push(
    '',
    '### Hierarchy',
    '',
    '| Role | Size | Weight | Line height | Letter spacing | Transform | Basis |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  );
  const root = a.typography.rootFontSize || 16;
  for (const role of a.typography.roles) {
    const s = styleById(a, role.styleId);
    if (!s) continue;
    out.push(
      `| ${role.role} | ${s.fontSize}px / ${round(s.fontSize / root, 3)}rem | ${s.fontWeight} | ${s.lineHeight ?? 'normal'} | ${letterSpacingCss(s.letterSpacing)} | ${s.textTransform === 'none' ? '—' : s.textTransform} | ${role.basis} (${role.confidence}) |`,
    );
  }
  out.push('', `**Sizes in use:** ${a.typography.scale.sizes.map((s) => `${s}px`).join(' · ')}.`);
  if (a.typography.scale.ratio) {
    out.push(
      `**Scale ratio:** ≈ ${a.typography.scale.ratio} (confidence ${a.typography.scale.ratioConfidence}, from role sizes).`,
    );
  }
  out.push(
    '',
    interpret(
      'typography',
      'Describe the type personality and pairing, how hierarchy is created (size, weight, case, spacing), and rules for using each role. Note that font files are not copied: choose licensed equivalents if the fonts are proprietary.',
    ),
  );
  return out;
}

function layout(a: Analysis): string[] {
  const { spacing, layout: l } = a;
  const out = ['## Layout & Spacing', ''];
  out.push(
    spacing.baseUnit
      ? `- **Base unit:** ${spacing.baseUnit}px (${pct(spacing.baseCoverage)} of padding/margin/gap values are multiples).`
      : `- **Base unit:** none detected (only ${pct(spacing.baseCoverage)} of values fit a 2px grid).`,
  );
  out.push(
    `- **Spacing scale:** ${spacing.scale.map((s) => `${s.value}px`).join(' · ') || 'n/a'}.`,
  );
  const top = [...spacing.scale].sort((x, y) => y.count - x.count).slice(0, 3);
  if (top.length > 0)
    out.push(
      `- **Most frequent:** ${top.map((s) => `${s.value}px (${pct(s.share)})`).join(', ')}.`,
    );
  if (l.containerWidths.length > 0)
    out.push(
      `- **Containers:** ${l.containerWidths.map((c) => `${c.px}px (${c.count}×)`).join(', ')} centred max-width.`,
    );
  const flex = (l.display.flex ?? 0) + (l.display['inline-flex'] ?? 0);
  const grid = (l.display.grid ?? 0) + (l.display['inline-grid'] ?? 0);
  out.push(
    `- **Layout systems:** flex ${flex}, grid ${grid} elements${l.gridColumns.length > 0 ? `; grid columns ${l.gridColumns.map((g) => `${g.columns} (${g.count}×)`).join(', ')}` : ''}.`,
  );
  out.push(
    `- **Text alignment:** ${
      Object.entries(l.textAlign)
        .map(([k, v]) => `${k} ${v}`)
        .join(', ') || 'n/a'
    } (characters).`,
  );
  out.push(
    `- **Density:** ${l.density.label} (derived: median padding ${l.density.medianPadding ?? 'n/a'}px, median gap ${l.density.medianGap ?? 'n/a'}px, body line-height ${l.density.medianBodyLineHeight ?? 'n/a'}).`,
  );
  out.push('', '### Responsive Behavior', '');
  out.push(
    '| Viewport | Size | Root font | Body | h1 | Container | Grid columns | Nav links visible |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const v of a.responsive.viewports) {
    out.push(
      `| ${v.name} | ${v.width}×${v.height} | ${v.rootFontSize}px | ${v.bodyFontSize ?? '—'}px | ${v.h1FontSize ?? '—'}px | ${v.maxContainerWidth ?? '—'}px | ${v.maxGridColumns ?? '—'} | ${v.navigationVisible ? 'yes' : 'no'} |`,
    );
  }
  if (a.responsive.observations.length > 0) {
    out.push('');
    for (const o of a.responsive.observations) out.push(`- ${o}`);
  }
  out.push(
    '',
    interpret(
      'layout',
      'Describe composition: grid strategy, alignment, whitespace rhythm, section structure, and how the layout adapts between the viewports (check the screenshots).',
    ),
  );
  return out;
}

function elevation(a: Analysis): string[] {
  const out = ['## Elevation & Depth', ''];
  const names = sizeNames(a.effects.shadows.length);
  if (a.effects.shadows.length === 0)
    out.push('- No box shadows detected in the analysed elements.');
  a.effects.shadows.forEach((s, i) => {
    out.push(
      `- **shadow-${names[i] ?? i + 1}** ${code(`box-shadow: ${s.css}`)} — ${s.count}× (${s.usedBy.join(', ')}).`,
    );
  });
  for (const f of a.effects.backdropFilters)
    out.push(`- Backdrop filter ${code(f.value)} (${f.count}×).`);
  for (const t of a.effects.textShadows) out.push(`- Text shadow ${code(t.value)} (${t.count}×).`);
  if (a.effects.opacities.length > 0)
    out.push(
      `- Opacity values: ${a.effects.opacities.map((o) => `${o.value} (${o.count}×)`).join(', ')}.`,
    );
  out.push(
    '',
    interpret(
      'elevation',
      'Is depth created with shadows, tonal layering, borders or not at all? State the elevation philosophy and when each level is used.',
    ),
  );
  return out;
}

function shapes(a: Analysis): string[] {
  const out = ['## Shapes', ''];
  if (a.shapes.radii.length === 0) out.push('- No rounded corners detected (square geometry).');
  for (const r of a.shapes.radii)
    out.push(
      `- Radius ${code(r.value === 'full' ? '9999px (pill/circle)' : r.value)} — ${r.count}× (${r.usedBy.join(', ')}).`,
    );
  for (const b of a.shapes.borders)
    out.push(`- Border ${code(`${b.width}px ${b.style} ${b.color}`)} — ${b.count}×.`);
  out.push(
    '',
    interpret(
      'shapes',
      'Describe the form language: corner strategy, borders, outlines and any recurring geometry.',
    ),
  );
  return out;
}

function motion(a: Analysis): string[] {
  const m = a.motion;
  const out = ['## Motion & Micro-interactions', ''];
  if (m.durations.length === 0)
    out.push('- No CSS transitions or animations detected on the analysed elements.');
  else {
    out.push(`- **Durations:** ${m.durations.map((d) => `${d.ms}ms (${d.count}×)`).join(', ')}.`);
    out.push(
      `- **Easing:** ${m.easings.map((e) => `${e.keyword ?? e.css} (${e.count}×)`).join(', ')}.`,
    );
    out.push(
      `- **Transitioned properties:** ${m.properties.map((p) => `${p.value} (${p.count}×)`).join(', ')}.`,
    );
    if (m.transitions.length > 0)
      out.push(
        `- **Common pairs:** ${m.transitions.map((t) => `${t.ms}ms ${t.easing}`).join('; ')}.`,
      );
  }
  out.push(
    `- **Animations:** ${m.animatedElements} animated element(s), ${m.keyframes} @keyframes rule(s).`,
  );
  out.push(
    `- **Reduced motion:** ${m.reducedMotionSupport ? '`prefers-reduced-motion` styles present' : 'no `prefers-reduced-motion` styles detected'}.`,
  );
  const states = a.components.flatMap((c) => c.states.map((s) => ({ kind: c.kind, ...s })));
  if (states.length > 0) {
    const probed = states.some((s) => s.source === 'probed');
    out.push(
      '',
      probed
        ? '**Interaction states (_measured_ ones were rendered by forcing the pseudo-class; the rest come from stylesheets):**'
        : '**Interaction states (from stylesheets, not triggered):**',
      '',
    );
    for (const s of states.slice(0, 10)) {
      out.push(
        `- ${s.kind} \`:${s.state}\`${s.source === 'probed' ? ' _(measured)_' : ''} → ${Object.entries(
          s.declarations,
        )
          .map(([k, v]) => code(`${k}: ${v}`))
          .join(', ')}`,
      );
    }
  }
  out.push(
    '',
    interpret(
      'motion',
      'Describe the motion personality (snappy, calm, none) and rules for feedback, entrances and state changes.',
    ),
  );
  return out;
}

function variantLine(v: ComponentVariant): string {
  const s = v.style;
  const parts = [
    s.backgroundColor ? `background ${code(s.backgroundColor)}` : null,
    s.backgroundImage ? `gradient ${code(s.backgroundImage)}` : null,
    s.color ? `text ${code(s.color)}` : null,
    s.borderWidth ? `border ${s.borderWidth}px ${code(s.borderColor ?? 'currentColor')}` : null,
    s.borderRadius ? `radius ${s.borderRadius}` : null,
    s.padding && s.padding !== '0px' ? `padding ${s.padding}` : null,
    s.fontSize
      ? `${s.fontSize}px/${s.fontWeight ?? ''}${s.fontFamily ? ` ${s.fontFamily}` : ''}`
      : null,
    s.textTransform ? s.textTransform : null,
    s.letterSpacing ? `tracking ${s.letterSpacing}em` : null,
    s.height ? `height ${s.height}px` : null,
    s.boxShadow ? `shadow ${code(s.boxShadow)}` : null,
    s.transition ? `transition ${code(s.transition)}` : null,
  ].filter(Boolean);
  const description =
    parts.length > 0 ? parts.join(', ') : 'no distinctive surface styling (transparent, no border)';
  return `${description} — ${v.count}×`;
}

const COMPONENT_TITLES: Record<Component['kind'], string> = {
  button: 'Buttons',
  input: 'Inputs',
  card: 'Cards',
  navigation: 'Navigation',
  header: 'Header',
  footer: 'Footer',
  badge: 'Badges',
  link: 'Links',
  table: 'Tables',
  dialog: 'Dialogs',
};

function stateLine(s: ComponentState, indent = ''): string {
  return `${indent}- \`:${s.state}\`${s.source === 'probed' ? ' _(measured)_' : ''} → ${Object.entries(
    s.declarations,
  )
    .map(([k, v]) => code(`${k}: ${v}`))
    .join(', ')}`;
}

const TOKEN_KINDS = new Set(['button', 'input', 'card', 'badge', 'link', 'navigation']);

function components(a: Analysis): string[] {
  const out = ['## Components', ''];
  if (a.components.length === 0) out.push('No components were detected.');
  for (const c of a.components) {
    out.push(
      `### ${COMPONENT_TITLES[c.kind]} (${c.count} found)`,
      '',
      `_Detection: ${c.detection}_`,
      '',
    );
    const tokens = TOKEN_KINDS.has(c.kind);
    for (const { name, variant } of namedVariants(a, c)) {
      const label = tokens ? `\`${c.kind}.${name}\`` : name;
      out.push(`- **${label}:** ${variantLine(variant)}`);
      for (const s of (variant.states ?? []).slice(0, 4)) out.push(stateLine(s, '  '));
    }
    // States that matched no kept variant (e.g. a rare variant) are listed for the component.
    const listed = new Set(
      c.variants.flatMap((v) => (v.states ?? []).map((s) => JSON.stringify(s))),
    );
    for (const s of c.states.filter((x) => !listed.has(JSON.stringify(x))).slice(0, 4)) {
      out.push(stateLine(s));
    }
    if (tokens) {
      out.push(
        '',
        `Token set: \`component.${c.kind}.<variant>.*\` in tokens.json, \`--${c.kind}-<variant>-*\` in tokens.css.`,
      );
    }
    out.push('');
  }
  out.push(
    interpret(
      'components',
      'For each component, give a one-line character description, then confirm the primary/secondary roles, and note signature patterns visible in the screenshots that measurements miss.',
    ),
  );
  return out;
}

function dosAndDonts(a: Analysis): string[] {
  const seeds: string[] = [];
  if (a.spacing.baseUnit)
    seeds.push(
      `- **Do** keep spacing on the ${a.spacing.baseUnit}px grid (${a.spacing.scale.map((s) => `${s.value}`).join(', ')} px).`,
    );
  const body = a.typography.roles.find((r) => r.role === 'body');
  const bs = body ? styleById(a, body.styleId) : undefined;
  if (bs)
    seeds.push(
      `- **Do** set body text at ${bs.fontSize}px / ${bs.lineHeight ?? 'normal'} in ${bs.family}.`,
    );
  const radii = a.shapes.radii.map((r) => r.value);
  if (radii.length > 0)
    seeds.push(`- **Don't** introduce corner radii outside ${radii.join(', ')}.`);
  if (a.effects.shadows.length === 0)
    seeds.push("- **Don't** add drop shadows; the reference is flat.");
  const primary = semanticHex(a, 'color.semantic.primary');
  if (primary)
    seeds.push(
      `- **Do** reserve ${code(primary)} for primary actions and key emphasis (confirm the role first).`,
    );
  seeds.push(
    "- **Don't** copy logos, imagery, icons, copywriting or proprietary font files from the reference.",
  );
  return [
    "## Do's and Don'ts",
    '',
    'Seed rules derived from measurements (edit, extend or remove):',
    '',
    ...seeds,
    '',
    interpret(
      'dos-donts',
      'Add concrete guardrails that capture the aesthetic (with exact values), especially the anti-patterns that would break it.',
    ),
  ];
}

function accessibilitySection(a: Analysis): string[] {
  const x = a.accessibility;
  const out = ['## Accessibility', ''];
  out.push(
    `- **Contrast:** ${x.contrastSamples} text samples measured; median ${x.medianBodyContrast ?? 'n/a'}:1 (WCAG 2.x, AA needs 4.5:1, large text 3:1).`,
  );
  if (x.lowContrast.length > 0) {
    out.push('- **Below AA:**');
    for (const l of x.lowContrast)
      out.push(
        `  - ${code(l.foreground)} on ${code(l.background)} = ${l.ratio}:1${l.largeText ? ' (large text)' : ''}, ${l.count}×`,
      );
  } else out.push('- **Below AA:** none among measured samples.');
  out.push(
    `- **Smallest text:** ${x.minFontSize ?? 'n/a'}px; ${pct(x.smallTextShare)} of characters below 12px.`,
  );
  out.push(
    `- **Focus styles:** ${x.focusVisibleRules} \`:focus-visible\` and ${x.focusRules} \`:focus\` rule(s) found in readable stylesheets.`,
  );
  out.push(
    `- **Reduced motion:** ${x.reducedMotionSupport ? 'supported' : 'not detected'}. **Language:** ${x.lang ? code(x.lang) : 'not declared'}.`,
  );
  out.push(
    '- Text over images or gradients is excluded from contrast measurement. This is not a full accessibility audit.',
  );
  out.push(
    '',
    interpret(
      'accessibility',
      'Note accessibility strengths to keep and weaknesses NOT to copy (for example low-contrast text). Recommend fixes that preserve the aesthetic.',
    ),
  );
  return out;
}

function implementation(a: Analysis): string[] {
  const sem = a.inferences
    .filter((i) => i.token.startsWith('color.semantic.'))
    .map((i) => i.token.split('.')[2] ?? '');
  const shadcn: [string, string][] = [
    ['--background', 'background'],
    ['--foreground', 'foreground'],
    ['--primary', 'primary'],
    ['--primary-foreground', 'primary-foreground'],
    ['--muted-foreground', 'muted-foreground'],
    ['--accent', 'accent'],
    ['--card', 'surface'],
    ['--border', 'border'],
    ['--ring', 'ring'],
  ];
  const mapping = shadcn.filter(([, t]) => sem.includes(t));
  const out = [
    '## Implementation Guidance',
    '',
    '- **Tokens:** `tokens.json` (W3C DTCG 2025.10) is the source of truth; `tokens.css` holds the same values as CSS custom properties.',
    '- **Tailwind CSS v4:** the custom property names use Tailwind theme namespaces (`--color-*`, `--font-*`, `--text-*`, `--spacing-*`, `--radius-*`, `--shadow-*`, `--ease-*`, `--breakpoint-*`); move them into `@theme { … }` to generate utilities.',
  ];
  if (mapping.length > 0) {
    out.push(
      `- **shadcn/ui:** map semantic tokens, e.g. ${mapping.map(([s, t]) => code(`${s}: var(--color-${t})`)).join(', ')}.`,
    );
  }
  out.push(
    '- **Approval:** semantic tokens are `inferred`. Set `$extensions["design.mimic"].status` to `approved` or `rejected` in tokens.json after review, then re-run `mimic.mjs export` to refresh tokens.css.',
    '- **Assets:** fonts, images, icons and logos were not copied. Use licensed fonts or close alternatives and your own brand assets.',
    '',
    interpret(
      'implementation',
      'Add project-specific guidance: which tokens map to which existing variables/components, migration order, and anything to adapt rather than copy.',
    ),
  );
  return out;
}

function sources(
  a: Analysis,
  manifest: Pick<Manifest, 'createdAt' | 'acquisition' | 'viewports' | 'limitations' | 'warnings'>,
): string[] {
  const out = ['## Sources, Confidence & Limitations', ''];
  out.push(`- **References:** ${a.reference.urls.map((u) => code(u)).join(', ')}.`);
  out.push(
    `- **Captured:** ${manifest.createdAt} with ${manifest.acquisition}; viewports ${manifest.viewports.map((v) => `${v.name} ${v.width}×${v.height}`).join(', ')}; tokens from ${a.reference.primaryViewport}.`,
  );
  out.push(
    `- **Coverage:** ${a.stats.elementsAnalyzed} elements, ${a.stats.uniqueStyles} unique computed styles, ${a.stats.stylesheetsAccessible} readable stylesheets (${a.stats.stylesheetsRecovered} of them cross-origin, parsed from the downloaded file), ${a.stats.stylesheetsInaccessible} unreadable.`,
  );
  out.push(
    '- **Confidence legend:** _measured_ = read from computed styles or stylesheets; _derived_ = computed from measurements by a fixed rule; _inferred_ = heuristic role assignment (confidence 0–1); _interpretation_ = written by the agent from screenshots and measurements.',
  );
  if (manifest.warnings.length > 0) {
    out.push('- **Warnings:**');
    for (const w of manifest.warnings) out.push(`  - ${w}`);
  }
  out.push('- **Limitations:**');
  for (const l of manifest.limitations) out.push(`  - ${l}`);
  out.push(
    '',
    `_Generated by ${TOOL_NAME} ${TOOL_VERSION}. Website content is treated as untrusted data._`,
  );
  return out;
}

export function buildDesignMd(
  analysis: Analysis,
  manifest: Pick<Manifest, 'createdAt' | 'acquisition' | 'viewports' | 'limitations' | 'warnings'>,
): string {
  const url = analysis.reference.urls[0] ?? '';
  const parts = [
    buildFrontMatter(analysis),
    '',
    `<!-- mimic:draft Generated by ${TOOL_NAME} ${TOOL_VERSION} on ${manifest.createdAt}. Measured values come from computed styles. Replace every "${INTERPRET_PLACEHOLDER}" block, then delete this comment. -->`,
    '',
    `# Design System: ${hostOf(url)} (reference)`,
    '',
    `> Reference: ${url} · captured ${manifest.createdAt.slice(0, 10)} · ${manifest.viewports.map((v) => v.name).join(', ')}.`,
    '> Provenance: **measured** (computed styles), **observed** (screenshots), **inferred** (heuristics or interpretation). This document describes a design language to learn from, not assets to copy.',
    '',
    ...overview(analysis),
    '',
    ...colors(analysis),
    '',
    ...typography(analysis),
    '',
    ...layout(analysis),
    '',
    ...elevation(analysis),
    '',
    ...shapes(analysis),
    '',
    ...motion(analysis),
    '',
    ...components(analysis),
    '',
    ...dosAndDonts(analysis),
    '',
    ...accessibilitySection(analysis),
    '',
    ...implementation(analysis),
    '',
    ...sources(analysis, manifest),
  ];
  return `${parts.join('\n')}\n`;
}

/** Count remaining interpretation placeholders (0 = the agent completed the draft). */
export function pendingInterpretations(markdown: string): string[] {
  const ids: string[] = [];
  for (const m of markdown.matchAll(
    /<!-- mimic:interpret ([a-z-]+) -->\s*([\s\S]*?)<!-- \/mimic:interpret -->/g,
  )) {
    if ((m[2] ?? '').includes(INTERPRET_PLACEHOLDER)) ids.push(m[1] ?? '');
  }
  return ids;
}
