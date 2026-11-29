import type { Capture, ElementRecord, StyleRecord } from '../schemas/raw.ts';
import { parseColor, type Rgba } from '../utils/color.ts';
import { parsePx } from '../utils/units.ts';

/**
 * Defaults the collector omits from style records. Keep in sync with `PROPS` in
 * src/browser/collector.ts (the collector cannot import shared code).
 */
export const STYLE_DEFAULTS: Record<string, string> = {
  'background-color': 'rgba(0, 0, 0, 0)',
  'background-image': 'none',
  'border-top-left-radius': '0px',
  'border-top-right-radius': '0px',
  'border-bottom-right-radius': '0px',
  'border-bottom-left-radius': '0px',
  'box-shadow': 'none',
  'text-shadow': 'none',
  opacity: '1',
  'backdrop-filter': 'none',
  filter: 'none',
  'font-weight': '400',
  'line-height': 'normal',
  'letter-spacing': 'normal',
  'text-transform': 'none',
  'font-style': 'normal',
  'text-decoration-line': 'none',
  'text-align': 'start',
  'padding-top': '0px',
  'padding-right': '0px',
  'padding-bottom': '0px',
  'padding-left': '0px',
  'margin-top': '0px',
  'margin-right': '0px',
  'margin-bottom': '0px',
  'margin-left': '0px',
  'row-gap': 'normal',
  'column-gap': 'normal',
  position: 'static',
  'flex-direction': 'row',
  'flex-wrap': 'nowrap',
  'justify-content': 'normal',
  'align-items': 'normal',
  'grid-template-columns': 'none',
  'max-width': 'none',
  cursor: 'auto',
  'border-top-style': 'none',
  'border-right-style': 'none',
  'border-bottom-style': 'none',
  'border-left-style': 'none',
  'border-top-width': '0px',
  'border-right-width': '0px',
  'border-bottom-width': '0px',
  'border-left-width': '0px',
  'transition-duration': '0s',
  'transition-delay': '0s',
  'transition-property': 'all',
  'transition-timing-function': 'ease',
  'animation-name': 'none',
  'animation-duration': '0s',
  'animation-timing-function': 'ease',
};

export interface StyledElement {
  index: number;
  el: ElementRecord;
  style: StyleRecord;
  capture: Capture;
  /** Index of the page the capture belongs to. */
  page: number;
}

export function get(e: StyledElement, prop: string): string {
  return e.style[prop] ?? STYLE_DEFAULTS[prop] ?? '';
}

export function px(e: StyledElement, prop: string): number | null {
  return parsePx(get(e, prop));
}

export function color(e: StyledElement, prop: string): Rgba | null {
  return parseColor(get(e, prop));
}

export function styledElements(capture: Capture, page: number): StyledElement[] {
  return capture.data.elements.map((el, index) => ({
    index,
    el,
    style: capture.data.styles[el.s] ?? {},
    capture,
    page,
  }));
}

export function isTransparent(c: Rgba | null): boolean {
  return c === null || c.a < 0.01;
}

export interface Border {
  width: number;
  style: string;
  color: string;
}

/** Uniform border when all four sides match, otherwise the most prominent side, or null. */
export function primaryBorder(e: StyledElement): Border | null {
  const sides = ['top', 'right', 'bottom', 'left'].map((side) => ({
    width: parsePx(get(e, `border-${side}-width`)) ?? 0,
    style: get(e, `border-${side}-style`),
    color: get(e, `border-${side}-color`),
  }));
  const visible = sides.filter((s) => {
    if (s.width <= 0 || s.style === 'none' || s.style === 'hidden') return false;
    const c = parseColor(s.color);
    return c === null || c.a > 0.01;
  });
  if (visible.length === 0) return null;
  return [...visible].sort((a, b) => b.width - a.width)[0] ?? null;
}

export function hasUniformBorder(e: StyledElement): boolean {
  const sides = ['top', 'right', 'bottom', 'left'].map(
    (side) =>
      `${get(e, `border-${side}-width`)}|${get(e, `border-${side}-style`)}|${get(e, `border-${side}-color`)}`,
  );
  return sides.every((s) => s === sides[0]) && primaryBorder(e) !== null;
}

/** Largest corner radius in px, or `null` when radii use percentages. */
export function maxRadius(e: StyledElement): { value: string; px: number | null } {
  const corners = [
    'border-top-left-radius',
    'border-top-right-radius',
    'border-bottom-right-radius',
    'border-bottom-left-radius',
  ].map((p) => get(e, p));
  const pxValues = corners.map((c) => parsePx(c.split(' ')[0]));
  if (pxValues.every((v) => v !== null)) {
    const max = Math.max(...pxValues);
    return { value: `${max}px`, px: max };
  }
  const pct = corners.find((c) => c.includes('%'));
  return { value: pct ?? corners[0] ?? '0px', px: null };
}

export function padding(e: StyledElement): [number, number, number, number] {
  return ['top', 'right', 'bottom', 'left'].map((s) => px(e, `padding-${s}`) ?? 0) as [
    number,
    number,
    number,
    number,
  ];
}

/** CSS shorthand for four padding values. */
export function paddingShorthand([t, r, b, l]: [number, number, number, number]): string {
  if (t === b && r === l) return t === r ? `${t}px` : `${t}px ${r}px`;
  return `${t}px ${r}px ${b}px ${l}px`;
}

export function primaryFamily(stack: string): string {
  const first = stack.split(',')[0] ?? '';
  return first.trim().replace(/^["']|["']$/g, '');
}

export function fontWeight(e: StyledElement): number {
  const w = get(e, 'font-weight');
  if (w === 'bold') return 700;
  if (w === 'normal') return 400;
  const n = Number(w);
  return Number.isFinite(n) ? n : 400;
}
