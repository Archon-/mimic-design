import type {
  Component,
  ComponentKind,
  ComponentState,
  ComponentVariant,
} from '../schemas/analysis.ts';
import type { Capture } from '../schemas/raw.ts';
import { deltaE, parseColor, toCss } from '../utils/color.ts';
import { sanitizeCssValue } from '../utils/sanitize.ts';
import { round, splitTopLevel } from '../utils/units.ts';
import {
  color,
  fontWeight,
  get,
  hasUniformBorder,
  isTransparent,
  padding,
  paddingShorthand,
  primaryBorder,
  primaryFamily,
  px,
  type StyledElement,
} from './context.ts';
import { parseShadow, shadowCss } from './effects.ts';
import { radiusValue } from './shapes.ts';

const MAX_VARIANTS = 3;

function parentOf(e: StyledElement, all: Map<string, StyledElement>): StyledElement | undefined {
  return e.el.p >= 0 ? all.get(`${e.page}:${e.capture.viewport.name}:${e.el.p}`) : undefined;
}

/** True when the element paints a background that differs from what is behind it. */
function paintsSurface(e: StyledElement, all: Map<string, StyledElement>): boolean {
  const bg = color(e, 'background-color');
  if (isTransparent(bg) || !bg) return false;
  const parent = parentOf(e, all);
  const behind = parent ? parseColor(parent.el.bg) : null;
  return !behind || deltaE(behind, bg) > 0.01;
}

function isButtonLike(e: StyledElement, all: Map<string, StyledElement>): boolean {
  if (e.el.k !== 'link') return false;
  const [, pr, , pl] = padding(e);
  const surfaced = paintsSurface(e, all) || hasUniformBorder(e);
  // Vertical padding is often 0 when the height is fixed, so only horizontal padding is required.
  return (
    surfaced &&
    Math.min(pr, pl) >= 8 &&
    e.el.h >= 24 &&
    e.el.h <= 80 &&
    e.el.tl > 0 &&
    e.el.tl <= 40
  );
}

function isCard(e: StyledElement, all: Map<string, StyledElement>): boolean {
  if (!['container', 'section', 'list-item', 'link'].includes(e.el.k)) return false;
  const vw = e.capture.viewport.width;
  if (e.el.w < 120 || e.el.h < 80 || e.el.w > vw * 0.9 || e.el.c < 2) return false;
  const shadow = get(e, 'box-shadow') !== 'none';
  const surface = paintsSurface(e, all) || hasUniformBorder(e) || shadow;
  const r = radiusValue(e);
  return surface && (r !== null || shadow);
}

function isBadge(e: StyledElement, all: Map<string, StyledElement>): boolean {
  if (!['text', 'container', 'list-item', 'label', 'link'].includes(e.el.k)) return false;
  if (e.el.tl < 1 || e.el.tl > 24 || e.el.h > 32 || e.el.w > 200 || e.el.c > 2) return false;
  const size = px(e, 'font-size') ?? 16;
  if (size > 14) return false;
  const surfaced = paintsSurface(e, all) || hasUniformBorder(e);
  return surfaced && radiusValue(e) !== null && !/^block$/.test(get(e, 'display'));
}

function cssColor(e: StyledElement, prop: string): string | null {
  const c = color(e, prop);
  return c && !isTransparent(c) ? toCss(c) : null;
}

function transitionSummary(e: StyledElement): string | null {
  const duration = e.style['transition-duration'];
  if (!duration) return null;
  const props = splitTopLevel(get(e, 'transition-property'));
  const durations = splitTopLevel(duration);
  const eases = splitTopLevel(get(e, 'transition-timing-function'));
  return sanitizeCssValue(
    props
      .slice(0, 4)
      .map((p, i) =>
        `${p} ${durations[i % durations.length] ?? ''} ${eases[i % eases.length] ?? ''}`.trim(),
      )
      .join(', '),
    200,
  );
}

export function variantStyle(e: StyledElement, kind: ComponentKind): ComponentVariant['style'] {
  const border = primaryBorder(e);
  const borderColor = border ? parseColor(border.color) : null;
  const shadow = parseShadow(get(e, 'box-shadow'));
  const image = get(e, 'background-image');
  const r = radiusValue(e);
  const withText = e.el.tl > 0 || kind === 'input';
  const sized = ['button', 'input', 'badge'].includes(kind);
  return {
    backgroundColor: cssColor(e, 'background-color'),
    color: withText ? cssColor(e, 'color') : null,
    borderColor: borderColor && !isTransparent(borderColor) ? toCss(borderColor) : null,
    borderWidth: border ? round(border.width, 2) : null,
    borderRadius: r ? r.value : null,
    padding: paddingShorthand(padding(e)),
    fontFamily: withText ? primaryFamily(get(e, 'font-family')).slice(0, 64) : null,
    fontSize: withText ? px(e, 'font-size') : null,
    fontWeight: withText ? fontWeight(e) : null,
    textTransform:
      withText && get(e, 'text-transform') !== 'none' ? get(e, 'text-transform') : null,
    letterSpacing: withText ? letterSpacing(e) : null,
    height: sized ? Math.round(e.el.h / 2) * 2 : null,
    boxShadow: shadow ? shadowCss(shadow) : null,
    backgroundImage: image.includes('gradient(') ? sanitizeCssValue(image, 160) : null,
    transition: transitionSummary(e),
  };
}

function letterSpacing(e: StyledElement): number | null {
  const ls = px(e, 'letter-spacing');
  const size = px(e, 'font-size');
  if (ls === null || size === null || size === 0 || ls === 0) return null;
  return round(ls / size, 3);
}

const DETECTION: Record<ComponentKind, string> = {
  button: '<button>, button inputs, role=button, and links styled as buttons (surface + padding).',
  input: 'Text-like <input>, <textarea>, <select> and textbox roles.',
  card: 'Repeated containers ≥120×80 px with a surface (background, border or shadow) and rounded corners or shadow.',
  navigation: '<nav> and role=navigation.',
  header: '<header> and role=banner.',
  footer: '<footer> and role=contentinfo.',
  badge: 'Short (≤24 chars) small-text elements ≤32 px tall with a surface and rounded corners.',
  link: 'Text links (<a href>) not styled as buttons.',
  table: '<table> and role=table/grid.',
  dialog: 'Open <dialog> and role=dialog.',
};

/** Kinds whose variants are meaningful even when used once (a single secondary button). */
const SINGLE_USE_VARIANTS = new Set<ComponentKind>(['button', 'input', 'link', 'badge']);

const memberKey = (e: StyledElement): string =>
  `${e.page}:${e.capture.viewport.name}:${e.capture.colorScheme}:${e.index}`;

/** Assign elements to component kinds (an element belongs to at most one kind). */
export function classifyComponents(elements: StyledElement[]): Map<ComponentKind, StyledElement[]> {
  const all = new Map<string, StyledElement>();
  for (const e of elements) all.set(`${e.page}:${e.capture.viewport.name}:${e.index}`, e);

  const groups = new Map<ComponentKind, StyledElement[]>();
  const add = (kind: ComponentKind, e: StyledElement): void => {
    const list = groups.get(kind) ?? [];
    list.push(e);
    groups.set(kind, list);
  };

  for (const e of elements) {
    switch (e.el.k) {
      case 'button':
        add('button', e);
        break;
      case 'input':
        add('input', e);
        break;
      case 'nav':
        add('navigation', e);
        break;
      case 'header':
        add('header', e);
        break;
      case 'footer':
        add('footer', e);
        break;
      case 'table':
        add('table', e);
        break;
      case 'dialog':
        add('dialog', e);
        break;
      case 'link':
        if (isButtonLike(e, all)) add('button', e);
        else if (isCard(e, all)) add('card', e);
        else if (isBadge(e, all)) add('badge', e);
        else if (e.el.tl > 0) add('link', e);
        break;
      default:
        if (isCard(e, all)) add('card', e);
        else if (isBadge(e, all)) add('badge', e);
    }
  }
  return groups;
}

/** Measured states supersede stylesheet rules for the same pseudo-class; measured first. */
function preferProbed(states: ComponentState[]): ComponentState[] {
  const probed = new Set(states.filter((s) => s.source === 'probed').map((s) => s.state));
  return states
    .filter((s) => s.source === 'probed' || !probed.has(s.state))
    .sort((a, b) => (a.source === 'probed' ? 0 : 1) - (b.source === 'probed' ? 0 : 1));
}

/** Group elements by kind and style into components with up to three variants. */
export function extractComponents(
  groups: Map<ComponentKind, StyledElement[]>,
  captures: Capture[],
): Component[] {
  const components: Component[] = [];
  for (const [kind, members] of groups) {
    const variants = new Map<
      string,
      { style: ComponentVariant['style']; count: number; states: Map<string, ComponentState> }
    >();
    const variantOf = new Map<string, string>();
    for (const e of members) {
      const style = variantStyle(e, kind);
      const key = JSON.stringify(style);
      const v = variants.get(key) ?? { style, count: 0, states: new Map() };
      v.count++;
      variants.set(key, v);
      variantOf.set(memberKey(e), key);
    }
    const ranked = [...variants.values()].sort((a, b) => b.count - a.count);
    // Cards must repeat to count as a pattern.
    if (kind === 'card' && (ranked[0]?.count ?? 0) < 2) continue;
    const kept = ranked
      .filter((v, i) => i === 0 || v.count >= 2 || SINGLE_USE_VARIANTS.has(kind))
      .slice(0, MAX_VARIANTS);

    // A state rule belongs to this component when its selector matched one of the members, and
    // to the variants of the members it matched.
    const states = new Map<string, ComponentState>();
    captures.forEach((c) => {
      const page = members.find((m) => m.capture === c)?.page;
      if (page === undefined) return;
      for (const rule of c.data.stateRules) {
        const matched = rule.elements
          .map((idx) => variantOf.get(`${page}:${c.viewport.name}:${c.colorScheme}:${idx}`))
          .filter((k): k is string => k !== undefined);
        if (matched.length === 0) continue;
        const declarations = Object.fromEntries(
          Object.entries(rule.declarations).map(([k, v]) => [k, sanitizeCssValue(v, 160)]),
        );
        const source = rule.source ?? 'stylesheet';
        const key = `${source}|${rule.state}|${JSON.stringify(declarations)}`;
        const state: ComponentState = { state: rule.state, declarations, source };
        if (!states.has(key)) states.set(key, state);
        for (const variantKey of new Set(matched)) {
          const v = variants.get(variantKey);
          if (v && !v.states.has(key)) v.states.set(key, state);
        }
      }
    });

    components.push({
      kind,
      count: members.length,
      detection: DETECTION[kind],
      variants: kept.map((v) => {
        const variant: ComponentVariant = { count: v.count, style: v.style };
        const own = preferProbed([...v.states.values()]).slice(0, 4);
        if (own.length > 0) variant.states = own;
        return variant;
      }),
      states: preferProbed([...states.values()]).slice(0, 6),
    });
  }
  const order = Object.keys(DETECTION) as ComponentKind[];
  return components.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}
