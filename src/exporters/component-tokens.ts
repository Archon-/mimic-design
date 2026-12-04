import type { Analysis, Component, ComponentState, ComponentVariant } from '../schemas/analysis.ts';
import type { MimicExtension } from '../schemas/dtcg.ts';
import { parseColor, toHex } from '../utils/color.ts';
import { round } from '../utils/units.ts';
import { DTCG_EXTENSION_KEY } from '../version.ts';
import { sizeNames, tokenName, weightName } from './names.ts';

/**
 * Per-component token sets (`component.<kind>.<variant>.*` in tokens.json). Each variant is an
 * HTML-free spec: colours, border, radius, padding, type and height as tokens, plus the states
 * measured or declared for it. Values reference primitives when they match one exactly, so
 * editing a primitive (or rejecting it) carries through.
 */

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type Group = Record<string, Json>;

/** Kinds that get token sets. Layout landmarks (header, footer, table, dialog) are left out. */
const TOKEN_KINDS = new Set<Component['kind']>([
  'button',
  'input',
  'card',
  'badge',
  'link',
  'navigation',
]);

function hexOf(css: string | null): string | null {
  if (!css) return null;
  const c = parseColor(css);
  if (!c) return null;
  return c.a < 1
    ? `${toHex(c)}${Math.round(c.a * 255)
        .toString(16)
        .padStart(2, '0')}`
    : toHex(c);
}

/** Hex of a semantic colour inference (palette references resolved). */
export function semanticHex(analysis: Analysis, token: string): string | null {
  const inf = analysis.inferences.find((i) => i.token === token);
  if (!inf) return null;
  const m = /^\{color\.palette\.([^}]+)\}$/.exec(inf.value);
  if (!m) return hexOf(inf.value);
  const p = analysis.colors.palette.find((x) => x.name === m[1]);
  if (!p) return null;
  const c = parseColor(p.hex);
  if (!c) return null;
  return hexOf(
    `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${p.alpha})`,
  );
}

/**
 * Variant names shared by tokens.json, tokens.css and DESIGN.md. Buttons: the variant whose
 * background is the inferred primary colour is `primary`, the next `secondary`; other kinds use
 * `default`. Further variants are `variant-<n>`. Returns names in the component's variant order.
 */
export function variantNames(analysis: Analysis, component: Component): string[] {
  const n = component.variants.length;
  if (component.kind !== 'button') {
    return component.variants.map((_, i) => (i === 0 ? 'default' : `variant-${i + 1}`));
  }
  const primary = semanticHex(analysis, 'color.semantic.primary');
  const order = [...Array(n).keys()];
  const p = order.findIndex((i) => {
    const v = component.variants[i];
    return v !== undefined && primary !== null && hexOf(v.style.backgroundColor) === primary;
  });
  if (p > 0) order.unshift(...order.splice(p, 1));
  const names: string[] = new Array<string>(n);
  order.forEach((variantIndex, rank) => {
    names[variantIndex] = rank === 0 ? 'primary' : rank === 1 ? 'secondary' : `variant-${rank + 1}`;
  });
  return names;
}

/** Variants in naming order (primary first for buttons) with their names. */
export function namedVariants(
  analysis: Analysis,
  component: Component,
): { name: string; variant: ComponentVariant }[] {
  const names = variantNames(analysis, component);
  const rank = (name: string): number =>
    name === 'primary' || name === 'default'
      ? 0
      : name === 'secondary'
        ? 1
        : Number(name.split('-')[1] ?? 9);
  return component.variants
    .map((variant, i) => ({ name: names[i] ?? `variant-${i + 1}`, variant }))
    .sort((a, b) => rank(a.name) - rank(b.name));
}

export interface PrimitiveRefs {
  /** Palette reference or literal DTCG colour for a CSS colour. */
  color: (css: string | null) => Json;
  /** `{font.family.*}` reference for a family name, or `null` when there is no such token. */
  family: (name: string) => string | null;
}

const px = (value: number): Group => ({ value: round(value, 2), unit: 'px' });

function ext(e: MimicExtension): Group {
  const clean = Object.fromEntries(
    Object.entries(e as Record<string, unknown>).filter(([, v]) => v !== undefined),
  ) as Group;
  return { [DTCG_EXTENSION_KEY]: clean };
}

function paddingValues(padding: string | null): [number, number, number, number] | null {
  if (!padding) return null;
  const n = padding.split(/\s+/).map((p) => Number.parseFloat(p));
  if (n.some((v) => !Number.isFinite(v))) return null;
  const [t = 0, r = t, b = t, l = r] = n;
  return [t, r, b, l];
}

const STATE_COLORS: Record<string, string> = {
  'background-color': 'background',
  background: 'background',
  color: 'foreground',
  'border-color': 'border-color',
  'outline-color': 'outline-color',
};
const STATE_DIMENSIONS: Record<string, string> = {
  'outline-width': 'outline-width',
  'outline-offset': 'outline-offset',
};

function stateGroup(state: ComponentState, refs: PrimitiveRefs): Group | null {
  const group: Group = {};
  const meta = ext({
    status: 'normalized',
    confidence: state.source === 'probed' ? 1 : 0.8,
    sources: [state.source === 'probed' ? 'probed-state' : 'stylesheet'],
  });
  for (const [prop, raw] of Object.entries(state.declarations)) {
    const colorName = STATE_COLORS[prop];
    if (colorName && !group[colorName]) {
      const c = parseColor(raw);
      if (!c) continue;
      const value = refs.color(raw);
      if (value !== null) group[colorName] = { $type: 'color', $value: value, $extensions: meta };
      continue;
    }
    const dimName = STATE_DIMENSIONS[prop];
    const m = /^(-?[\d.]+)px$/.exec(raw.trim());
    if (dimName && m) {
      group[dimName] = { $type: 'dimension', $value: px(Number(m[1])), $extensions: meta };
    }
  }
  return Object.keys(group).length > 0 ? group : null;
}

/**
 * `component` token group, or `null` when no component has measurable styles. `refs` resolves
 * colours; dimension references are resolved against the analysis with the same names the
 * primitive groups use.
 */
export function buildComponentTokens(analysis: Analysis, refs: PrimitiveRefs): Group | null {
  const pxRadii = analysis.shapes.radii.filter((r) => r.px !== null);
  const radiusNames = sizeNames(pxRadii.length);
  const radiusRef = new Map<string, string>();
  pxRadii.forEach((r, i) =>
    radiusRef.set(`${r.px ?? 0}px`, `{radius.${radiusNames[i] ?? `r-${i + 1}`}}`),
  );
  if (analysis.shapes.radii.some((r) => r.value === 'full')) radiusRef.set('full', '{radius.full}');

  const spacingNames = sizeNames(analysis.spacing.scale.length);
  const spacingRef = new Map<number, string>();
  analysis.spacing.scale.forEach((s, i) => {
    spacingRef.set(round(s.value, 2), `{spacing.${spacingNames[i] ?? `step-${i + 1}`}}`);
  });

  const shadowNames = sizeNames(analysis.effects.shadows.length);
  const shadowRef = new Map<string, string>();
  analysis.effects.shadows.forEach((s, i) => {
    shadowRef.set(s.css, `{shadow.${shadowNames[i] ?? `level-${i + 1}`}}`);
  });

  const weights = new Set(analysis.typography.styles.map((s) => s.fontWeight));

  const out: Group = {
    $description:
      'Per-component token sets measured from component variants. Values reference primitives when they match exactly.',
  };
  for (const component of analysis.components) {
    if (!TOKEN_KINDS.has(component.kind)) continue;
    const kindGroup: Group = {};
    for (const { name, variant } of namedVariants(analysis, component)) {
      const s = variant.style;
      const meta = ext({
        status: 'normalized',
        confidence: 1,
        count: variant.count,
        sources: ['computed-style'],
      });
      const group: Group = {};
      const color = (key: string, css: string | null): void => {
        const value = refs.color(css);
        if (value !== null) group[key] = { $type: 'color', $value: value, $extensions: meta };
      };
      const dim = (key: string, value: Json | null): void => {
        if (value !== null) group[key] = { $type: 'dimension', $value: value, $extensions: meta };
      };
      const spacing = (value: number): Json => spacingRef.get(round(value, 2)) ?? px(value);

      color('background', s.backgroundColor);
      color('foreground', s.color);
      color('border-color', s.borderColor);
      if (s.borderWidth !== null && s.borderWidth > 0) dim('border-width', px(s.borderWidth));
      if (s.borderRadius) {
        const ref = radiusRef.get(s.borderRadius);
        const m = /^([\d.]+)px$/.exec(s.borderRadius);
        dim('radius', ref ?? (s.borderRadius === 'full' ? px(9999) : m ? px(Number(m[1])) : null));
      }
      const pad = paddingValues(s.padding);
      if (pad && pad.some((v) => v > 0)) {
        const [t, r, b, l] = pad;
        if (t === b) dim('padding-block', spacing(t));
        else {
          dim('padding-top', spacing(t));
          dim('padding-bottom', spacing(b));
        }
        if (r === l) dim('padding-inline', spacing(r));
        else {
          dim('padding-right', spacing(r));
          dim('padding-left', spacing(l));
        }
      }
      const family = s.fontFamily ? refs.family(s.fontFamily) : null;
      if (family) group['font-family'] = { $type: 'fontFamily', $value: family, $extensions: meta };
      if (s.fontSize !== null) dim('font-size', px(s.fontSize));
      if (s.fontWeight !== null) {
        group['font-weight'] = {
          $type: 'fontWeight',
          $value: weights.has(s.fontWeight)
            ? `{font.weight.${weightName(s.fontWeight)}}`
            : s.fontWeight,
          $extensions: meta,
        };
      }
      if (s.height !== null) dim('height', px(s.height));
      if (s.boxShadow) {
        const ref = shadowRef.get(s.boxShadow);
        if (ref) group.shadow = { $type: 'shadow', $value: ref, $extensions: meta };
      }
      for (const state of variant.states ?? []) {
        const sg = stateGroup(state, refs);
        const key = tokenName(state.state);
        if (sg && !(key in group)) group[key] = sg;
      }
      if (Object.keys(group).length > 0) kindGroup[name] = group;
    }
    if (Object.keys(kindGroup).length > 0) out[component.kind] = kindGroup;
  }
  return Object.keys(out).length > 1 ? out : null;
}
