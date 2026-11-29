import type { Analysis } from '../schemas/analysis.ts';
import type { Capture } from '../schemas/raw.ts';
import { Counter, median } from '../utils/stats.ts';
import { parsePx, round, splitTopLevel } from '../utils/units.ts';
import { get, px, styledElements, type StyledElement } from './context.ts';

/** Number of column tracks in a computed `grid-template-columns` value. */
export function gridColumnCount(value: string): number | null {
  if (value === 'none' || value.trim() === '') return null;
  const tracks = splitTopLevel(value, ' ').filter((t) => !t.startsWith('['));
  return tracks.length > 0 ? tracks.length : null;
}

/** Centred blocks with a pixel `max-width` are treated as layout containers. */
export function containerWidth(e: StyledElement): number | null {
  const max = parsePx(get(e, 'max-width'));
  if (max === null || max < 320) return null;
  const vw = e.capture.viewport.width;
  const center = e.el.x + e.el.w / 2;
  if (Math.abs(center - vw / 2) > 4) return null;
  return max;
}

function record(counter: Counter<string>): Record<string, number> {
  return Object.fromEntries(
    counter
      .sorted('weight')
      .slice(0, 8)
      .map((t) => [t.key, round(t.weight, 0)]),
  );
}

export function densityLabel(
  medianPadding: number | null,
  medianGap: number | null,
  lineHeight: number | null,
): Analysis['layout']['density']['label'] {
  const p = medianPadding ?? 12;
  const g = medianGap ?? 16;
  const lh = lineHeight ?? 1.5;
  if (p <= 8 && g <= 12 && lh <= 1.45) return 'compact';
  if (p >= 20 || g >= 28 || lh >= 1.7) return 'spacious';
  return 'comfortable';
}

export function extractLayout(
  elements: StyledElement[],
  captures: Capture[],
  bodyLineHeight: number | null,
): Analysis['layout'] {
  const containers = new Counter<number>();
  const display = new Counter<string>();
  const columns = new Counter<number>();
  const textAlign = new Counter<string>();
  const justify = new Counter<string>();
  const paddings: number[] = [];
  const gaps: number[] = [];

  for (const e of elements) {
    const cw = containerWidth(e);
    if (cw !== null) containers.add(cw);
    const d = get(e, 'display');
    display.add(d);
    if (d.includes('grid')) {
      const n = gridColumnCount(get(e, 'grid-template-columns'));
      if (n !== null) columns.add(n);
    }
    if (d.includes('flex')) justify.add(get(e, 'justify-content'));
    if (e.el.tl > 0) textAlign.add(get(e, 'text-align'), e.el.tl);
    if (['button', 'input', 'container', 'section', 'list-item'].includes(e.el.k)) {
      const p = Math.max(px(e, 'padding-left') ?? 0, px(e, 'padding-top') ?? 0);
      if (p > 0) paddings.push(p);
    }
    if (/flex|grid/.test(d)) {
      const g = Math.max(px(e, 'row-gap') ?? 0, px(e, 'column-gap') ?? 0);
      if (g > 0) gaps.push(g);
    }
  }

  // Breakpoints come from stylesheets; take the highest count seen in any capture.
  const bp = new Map<string, { px: number; kind: 'min' | 'max'; count: number }>();
  for (const c of captures) {
    for (const b of c.data.breakpoints) {
      const key = `${b.kind}:${b.px}`;
      const prev = bp.get(key);
      if (!prev || prev.count < b.count) bp.set(key, { ...b });
    }
  }
  const breakpoints = [...bp.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 10)
    .sort((a, b) => a.px - b.px);

  const visible = captures.reduce((s, c) => s + c.data.totals.visible, 0);
  const screens = captures.reduce(
    (s, c) => s + Math.max(1, c.data.document.scrollHeight / Math.max(1, c.data.viewport.height)),
    0,
  );
  const medianPadding = median(paddings);
  const medianGap = median(gaps);

  return {
    containerWidths: containers
      .top(5, 'count')
      .map((t) => ({ px: t.key, count: t.count }))
      .sort((a, b) => a.px - b.px),
    display: record(display),
    gridColumns: columns
      .top(5, 'count')
      .map((t) => ({ columns: t.key, count: t.count }))
      .sort((a, b) => a.columns - b.columns),
    textAlign: record(textAlign),
    justifyContent: record(justify),
    breakpoints,
    density: {
      label: densityLabel(medianPadding, medianGap, bodyLineHeight),
      medianPadding,
      medianGap,
      medianBodyLineHeight: bodyLineHeight,
      elementsPerViewport: screens > 0 ? round(visible / screens, 1) : 0,
    },
  };
}

/** Measurements of one viewport, used to describe responsive behaviour. */
export function summarizeViewport(capture: Capture): Analysis['responsive']['viewports'][number] {
  const elements = styledElements(capture, 0);
  const sizeOf = (filter: (e: StyledElement) => boolean): number | null => {
    const c = new Counter<number>();
    for (const e of elements) {
      if (e.el.tl > 0 && filter(e)) {
        const s = px(e, 'font-size');
        if (s !== null) c.add(s, e.el.tl);
      }
    }
    return c.top(1)[0]?.key ?? null;
  };
  const navIds = new Set(elements.filter((e) => e.el.k === 'nav').map((e) => e.index));
  const insideNav = (e: StyledElement): boolean => {
    let p = e.el.p;
    let guard = 0;
    while (p >= 0 && guard++ < 50) {
      if (navIds.has(p)) return true;
      p = capture.data.elements[p]?.p ?? -1;
    }
    return false;
  };
  const navLinks = elements.filter((e) => e.el.k === 'link' && insideNav(e)).length;
  let maxColumns: number | null = null;
  let maxContainer: number | null = null;
  for (const e of elements) {
    const d = get(e, 'display');
    if (d.includes('grid')) {
      const n = gridColumnCount(get(e, 'grid-template-columns'));
      if (n !== null) maxColumns = Math.max(maxColumns ?? 0, n);
    }
    const cw = containerWidth(e);
    if (cw !== null) maxContainer = Math.max(maxContainer ?? 0, Math.min(cw, e.el.w));
  }
  return {
    name: capture.viewport.name,
    width: capture.viewport.width,
    height: capture.viewport.height,
    scrollHeight: Math.round(capture.data.document.scrollHeight),
    rootFontSize: capture.data.document.rootFontSize,
    bodyFontSize: sizeOf((e) => ['text', 'list-item'].includes(e.el.k) && e.el.tl >= 20),
    h1FontSize: sizeOf((e) => e.el.k === 'heading' && e.el.l === 1),
    maxContainerWidth: maxContainer,
    maxGridColumns: maxColumns,
    navigationVisible: navLinks > 0,
    visibleElements: capture.data.totals.visible,
    horizontalOverflow: capture.data.document.scrollWidth > capture.viewport.width + 1,
  };
}

export function responsiveObservations(
  viewports: Analysis['responsive']['viewports'],
  breakpoints: Analysis['layout']['breakpoints'],
): string[] {
  const out: string[] = [];
  const sorted = [...viewports].sort((a, b) => a.width - b.width);
  if (sorted.length < 2) return out;
  const series = (
    key: 'h1FontSize' | 'bodyFontSize' | 'maxGridColumns' | 'maxContainerWidth',
    label: string,
    unit: string,
  ): void => {
    const values = sorted.map((v) => v[key]);
    if (values.every((v) => v === null)) return;
    const distinct = new Set(values.filter((v) => v !== null));
    if (distinct.size <= 1) {
      const v = values.find((x) => x !== null);
      out.push(`${label} stays ${v ?? '?'}${unit} across viewports.`);
      return;
    }
    out.push(
      `${label}: ${sorted.map((v, i) => `${values[i] ?? '–'}${values[i] === null ? '' : unit} (${v.name})`).join(' → ')}.`,
    );
  };
  series('h1FontSize', 'h1 font size', 'px');
  series('bodyFontSize', 'Body font size', 'px');
  series('maxGridColumns', 'Max grid columns', '');
  series('maxContainerWidth', 'Content container width', 'px');
  const navStates = sorted.map((v) => v.navigationVisible);
  if (navStates.some((s) => s) && navStates.some((s) => !s)) {
    out.push(
      `Navigation links are visible on ${sorted
        .filter((v) => v.navigationVisible)
        .map((v) => v.name)
        .join(', ')} but not on ${sorted
        .filter((v) => !v.navigationVisible)
        .map((v) => v.name)
        .join(', ')} (likely collapsed into a menu).`,
    );
  }
  for (const v of sorted.filter((x) => x.horizontalOverflow)) {
    out.push(
      `Horizontal overflow at ${v.name} (${v.width}px): content is wider than the viewport.`,
    );
  }
  if (breakpoints.length > 0) {
    out.push(
      `Stylesheet breakpoints: ${breakpoints.map((b) => `${b.kind}-width ${b.px}px`).join(', ')}.`,
    );
  }
  return out;
}
