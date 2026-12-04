import type { ColorExtraction } from '../extractors/colors.ts';
import { color, isTransparent, primaryBorder, type StyledElement } from '../extractors/context.ts';
import type { Inference, PaletteColor } from '../schemas/analysis.ts';
import type { StateRule } from '../schemas/raw.ts';
import {
  contrastRatio,
  deltaE,
  isChromatic,
  parseColor,
  rgbToOklch,
  toHex,
  type Rgba,
} from '../utils/color.ts';
import { Counter, share } from '../utils/stats.ts';
import { round } from '../utils/units.ts';

/**
 * Heuristic semantic colour roles. Every result is an inference with a confidence (0–1) and a
 * rationale; the host agent or the user confirms or corrects them.
 */

interface ColorVote {
  hex: string;
  alpha: number;
  rgba: Rgba;
}

function vote(c: Rgba): ColorVote {
  return { hex: toHex(c), alpha: round(c.a, 2), rgba: c };
}

function key(v: ColorVote): string {
  return `${v.hex}/${v.alpha}`;
}

export interface SemanticInput {
  elements: StyledElement[];
  colors: ColorExtraction;
  /** Elements detected as buttons (including button-like links). */
  buttons: StyledElement[];
  links: StyledElement[];
  cards: StyledElement[];
  stateRules: StateRule[];
  scheme: 'light' | 'dark';
  /** Colour measured in the logo area (see `brand.ts`), if any. */
  brand?: BrandColor | null;
}

export interface BrandColor {
  color: Rgba;
  /** `logo-image`: pixels sampled from the screenshot; `logo-text`: computed colour of a wordmark. */
  source: 'logo-image' | 'logo-text';
}

/** Colours this close (ΔE OK) count as the same brand colour. */
const BRAND_MATCH = 0.06;

export function inferSemanticColors(input: SemanticInput): Inference[] {
  const { elements, colors, scheme } = input;
  const prefix = scheme === 'dark' ? 'color.dark' : 'color.semantic';
  const out: Inference[] = [];
  const ref = (c: Rgba): string => {
    if (scheme === 'light') {
      const p: PaletteColor | null = colors.match(c);
      if (p) return `{color.palette.${p.name}}`;
    }
    return c.a < 1
      ? `${toHex(c)}${Math.round(c.a * 255)
          .toString(16)
          .padStart(2, '0')}`
      : toHex(c);
  };
  const push = (token: string, c: Rgba, confidence: number, rationale: string): void => {
    out.push({
      token: `${prefix}.${token}`,
      value: ref(c),
      confidence: round(Math.max(0, Math.min(1, confidence)), 2),
      rationale,
      basis: 'heuristic',
      ...(scheme === 'dark' ? { scheme } : {}),
    });
  };

  const brand = input.brand ?? null;
  if (brand) {
    push(
      'brand',
      brand.color,
      brand.source === 'logo-image' ? 0.45 : 0.4,
      brand.source === 'logo-image'
        ? 'Dominant saturated colour inside the logo area of the screenshot (only the colour is kept).'
        : 'Computed colour of the text wordmark in the logo area.',
    );
  }

  // Background: the effective background of <body> (or the first element).
  const body = elements.find((e) => e.el.t === 'body') ?? elements[0];
  const background = body ? parseColor(body.el.bg) : null;
  if (background) push('background', background, 0.9, 'Effective background colour of <body>.');

  // Foreground: dominant text colour by characters, judged as text/background pairs. Text that
  // sits on the page background decides when there is enough of it, so a large dark hero with
  // white text cannot make white the foreground of a light page.
  const textColors = new Counter<string>();
  const textOnPage = new Counter<string>();
  const textRgba = new Map<string, Rgba>();
  for (const e of elements) {
    if (e.el.tl === 0) continue;
    const c = color(e, 'color');
    if (!c || isTransparent(c)) continue;
    const v = vote(c);
    textColors.add(key(v), e.el.tl);
    textRgba.set(key(v), c);
    const behind = parseColor(e.el.bg);
    if (background && behind && !e.el.bi && deltaE(behind, background) <= 0.02) {
      textOnPage.add(key(v), e.el.tl);
    }
  }
  const readable = (k: string): boolean => {
    const c = textRgba.get(k);
    return !background || (c !== undefined && contrastRatio(c, background) >= 3);
  };
  const usePairs = textOnPage.totalWeight >= textColors.totalWeight * 0.3;
  const counter = usePairs ? textOnPage : textColors;
  const fgEntry = counter.sorted().find((t) => readable(t.key)) ?? counter.sorted()[0];
  const foreground = fgEntry ? textRgba.get(fgEntry.key) : undefined;
  if (fgEntry && foreground) {
    const s = share(fgEntry.weight, counter.totalWeight);
    push(
      'foreground',
      foreground,
      0.5 + s * 0.45,
      usePairs
        ? `Most common text colour on the page background (${Math.round(s * 100)}% of those characters).`
        : `Most common text colour (${Math.round(s * 100)}% of characters).`,
    );
  }

  // Muted foreground: a secondary neutral text colour on the page background, readable
  // (≥ 2:1) but with lower contrast than the main text.
  if (foreground && background) {
    const fgContrast = contrastRatio(foreground, background);
    const onPage = new Counter<string>();
    for (const e of elements) {
      if (e.el.tl === 0 || e.el.bi) continue;
      const behind = parseColor(e.el.bg);
      const c = color(e, 'color');
      if (!behind || !c || isTransparent(c) || deltaE(behind, background) > 0.02) continue;
      onPage.add(key(vote(c)), e.el.tl);
    }
    const muted = onPage.sorted().find((t) => {
      const c = textRgba.get(t.key);
      if (!c || t.key === fgEntry?.key || isChromatic(c)) return false;
      const ratio = contrastRatio(c, background);
      return ratio >= 2 && ratio < fgContrast && share(t.weight, onPage.totalWeight) >= 0.03;
    });
    const mc = muted ? textRgba.get(muted.key) : undefined;
    if (muted && mc) {
      push(
        'muted-foreground',
        mc,
        0.45,
        'Secondary neutral text colour with lower contrast than the main text.',
      );
    }
  }

  // Primary: dominant saturated button background → chromatic link colour → frequent chromatic
  // background on small elements → neutral button background → foreground.
  const isPage = (c: Rgba): boolean => background !== null && deltaE(c, background) < 0.02;
  const buttonBgs = new Counter<string>();
  const buttonRgba = new Map<string, Rgba>();
  for (const e of input.buttons) {
    const c = color(e, 'background-color');
    if (!c || isTransparent(c) || isPage(c)) continue;
    const v = vote(c);
    buttonBgs.add(key(v), 1);
    buttonRgba.set(key(v), c);
  }
  const chromaticButtons = buttonBgs.sorted('count').filter((t) => {
    const c = buttonRgba.get(t.key);
    return c !== undefined && isChromatic(c);
  });
  const linkColors = new Counter<string>();
  const linkRgba = new Map<string, Rgba>();
  for (const e of input.links) {
    const c = color(e, 'color');
    if (!c || isTransparent(c)) continue;
    linkColors.add(key(vote(c)), e.el.tl || 1);
    linkRgba.set(key(vote(c)), c);
  }
  const chromaticLink = linkColors.sorted().find((t) => {
    const c = linkRgba.get(t.key);
    return c !== undefined && isChromatic(c);
  });

  let primary: Rgba | undefined;
  const topChromaticButton = chromaticButtons[0];
  if (topChromaticButton) {
    primary = buttonRgba.get(topChromaticButton.key);
    const s = share(topChromaticButton.count, buttonBgs.totalCount);
    if (primary) {
      const matchesBrand = brand !== null && deltaE(primary, brand.color) <= BRAND_MATCH;
      push(
        'primary',
        primary,
        0.5 + 0.35 * s + (matchesBrand ? 0.1 : 0),
        `Most frequent saturated button background (${topChromaticButton.count} of ${buttonBgs.totalCount} filled buttons).${matchesBrand ? ' Matches the logo colour.' : ''}`,
      );
    }
  } else if (chromaticLink) {
    primary = linkRgba.get(chromaticLink.key);
    if (primary)
      push(
        'primary',
        primary,
        0.45,
        'No saturated buttons found; most common saturated link colour.',
      );
  } else {
    const chromaticPalette = colors.palette.find((p) => p.chromatic && p.alpha === 1);
    const neutralButton = buttonBgs.sorted('count')[0];
    if (brand && isChromatic(brand.color)) {
      primary = brand.color;
      push(
        'primary',
        primary,
        0.4,
        'No saturated buttons or links found; saturated colour of the logo area.',
      );
    } else if (chromaticPalette) {
      primary = parseColor(chromaticPalette.hex) ?? undefined;
      if (primary)
        push('primary', primary, 0.35, 'Most prominent saturated colour in the palette.');
    } else if (neutralButton) {
      primary = buttonRgba.get(neutralButton.key);
      if (primary)
        push('primary', primary, 0.4, 'Monochrome design: most frequent filled button background.');
    } else if (foreground) {
      primary = foreground;
      push(
        'primary',
        foreground,
        0.2,
        'No accent colour found; the text colour is the strongest candidate.',
      );
    }
  }

  // Primary foreground: text colour on primary buttons.
  if (primary) {
    const onPrimary = new Counter<string>();
    const onRgba = new Map<string, Rgba>();
    for (const e of input.buttons) {
      const bg = color(e, 'background-color');
      const fg = color(e, 'color');
      if (!bg || !fg || deltaE(bg, primary) > 0.02) continue;
      onPrimary.add(key(vote(fg)));
      onRgba.set(key(vote(fg)), fg);
    }
    const top = onPrimary.sorted('count')[0];
    const c = top ? onRgba.get(top.key) : undefined;
    if (top && c) push('primary-foreground', c, 0.6, 'Text colour used on primary buttons.');
  }

  // Accent: a second saturated hue at least 30° away from primary.
  if (primary) {
    const ph = rgbToOklch(primary).h;
    const accent = colors.palette.find((p) => {
      if (!p.chromatic || p.alpha < 1 || p.count < 2) return false;
      const h = p.oklch[2];
      const d = ph === null ? 180 : Math.min(Math.abs(h - ph), 360 - Math.abs(h - ph));
      return d >= 30;
    });
    const ac = accent ? parseColor(accent.hex) : null;
    if (ac) push('accent', ac, 0.3, 'Second saturated hue in the palette, distinct from primary.');
  }

  // Surface: most common card background that differs from the page background.
  const surfaces = new Counter<string>();
  const surfaceRgba = new Map<string, Rgba>();
  for (const e of input.cards) {
    const c = color(e, 'background-color');
    if (!c || isTransparent(c) || isPage(c)) continue;
    surfaces.add(key(vote(c)));
    surfaceRgba.set(key(vote(c)), c);
  }
  const topSurface = surfaces.sorted('count')[0];
  const sc = topSurface ? surfaceRgba.get(topSurface.key) : undefined;
  if (topSurface && sc) push('surface', sc, 0.5, 'Most common background of card-like containers.');

  // Surface foreground: dominant readable text colour on the surface (text/background pair).
  if (sc) {
    const onSurface = new Counter<string>();
    for (const e of elements) {
      if (e.el.tl === 0 || e.el.bi) continue;
      const behind = parseColor(e.el.bg);
      const c = color(e, 'color');
      if (!behind || !c || isTransparent(c) || deltaE(behind, sc) > 0.02) continue;
      if (contrastRatio(c, sc) < 3) continue;
      onSurface.add(key(vote(c)), e.el.tl);
      textRgba.set(key(vote(c)), c);
    }
    const top = onSurface.sorted()[0];
    const c = top ? textRgba.get(top.key) : undefined;
    if (top && c) {
      push(
        'surface-foreground',
        c,
        0.45,
        'Most common readable text colour on the surface colour.',
      );
    }
  }

  // Border: dominant border colour.
  const borders = new Counter<string>();
  const borderRgba = new Map<string, Rgba>();
  for (const e of elements) {
    const b = primaryBorder(e);
    const c = b ? parseColor(b.color) : null;
    if (!c || isTransparent(c)) continue;
    borders.add(key(vote(c)), 1);
    borderRgba.set(key(vote(c)), c);
  }
  const topBorder = borders.sorted('count')[0];
  const bc = topBorder ? borderRgba.get(topBorder.key) : undefined;
  if (topBorder && bc) push('border', bc, 0.6, 'Most frequent border colour.');

  // Link: dominant link colour (measured on <a href>).
  const topLink = linkColors.sorted()[0];
  const lc = topLink ? linkRgba.get(topLink.key) : undefined;
  if (topLink && lc) push('link', lc, 0.7, 'Most common text colour of links.');

  // Focus ring: colour from :focus-visible / :focus rules.
  for (const state of ['focus-visible', 'focus'] as const) {
    const rule = input.stateRules.find(
      (r) => r.state === state && (r.declarations['outline-color'] ?? r.declarations.outline),
    );
    const raw = rule?.declarations['outline-color'] ?? rule?.declarations.outline;
    const match = raw
      ? /(#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\))/i.exec(raw)
      : null;
    const fc = match ? parseColor(match[1] ?? '') : null;
    if (fc) {
      push('ring', fc, 0.5, `Outline colour of :${state} rules.`);
      break;
    }
  }

  return out;
}

/**
 * Role a text colour is read on: `foreground` and `muted-foreground` sit on `background`,
 * `<role>-foreground` on `<role>`. `null` for roles that are not text colours.
 */
export function pairedBase(token: string): string | null {
  const m = /^(.*)\.([a-z-]+)-foreground$|^(.*)\.foreground$/.exec(token);
  if (!m) return null;
  if (m[3] !== undefined) return `${m[3]}.background`;
  const [, prefix = '', role = ''] = m;
  return role === 'muted' ? `${prefix}.background` : `${prefix}.${role}`;
}

/**
 * Combine per-page inferences: for every token the value with the highest summed confidence
 * wins. Confidence is the winners' mean, scaled by how many of the pages that proposed the token
 * agree (all agree: +0.05; one of three: ×0.8).
 *
 * Text colours are voted only among pages whose base role (see `pairedBase`) chose the winning
 * value, so the result never pairs, say, one page's background with another page's text. When no
 * such page proposes the text colour, it is left out and exporters derive it.
 */
export function voteInferences(perPage: Inference[][]): Inference[] {
  const order: string[] = [];
  const byToken = new Map<string, { page: number; inf: Inference }[]>();
  perPage.forEach((list, page) => {
    for (const inf of list) {
      const votes = byToken.get(inf.token);
      if (votes) votes.push({ page, inf });
      else {
        order.push(inf.token);
        byToken.set(inf.token, [{ page, inf }]);
      }
    }
  });
  const winners = new Map<string, { value: string; pages: Set<number> }>();
  const decide = (token: string): Inference | null => {
    let votes = byToken.get(token) ?? [];
    const base = pairedBase(token);
    const baseWinner = base ? winners.get(base) : undefined;
    if (baseWinner) votes = votes.filter((v) => baseWinner.pages.has(v.page));
    const tally = new Map<string, { weight: number; list: { page: number; inf: Inference }[] }>();
    for (const v of votes) {
      const t = tally.get(v.inf.value) ?? { weight: 0, list: [] };
      t.weight += v.inf.confidence;
      t.list.push(v);
      tally.set(v.inf.value, t);
    }
    let winner: { weight: number; list: { page: number; inf: Inference }[] } | undefined;
    for (const t of tally.values()) if (!winner || t.weight > winner.weight) winner = t;
    const first = winner?.list[0]?.inf;
    if (!winner || !first) return null;
    winners.set(token, { value: first.value, pages: new Set(winner.list.map((v) => v.page)) });
    const agree = winner.list.length;
    const mean = winner.list.reduce((sum, v) => sum + v.inf.confidence, 0) / agree;
    const confidence =
      mean * (0.7 + (0.3 * agree) / votes.length) + (agree === votes.length ? 0.05 : 0);
    const scope =
      base && baseWinner
        ? ` that chose the same ${base.split('.').pop() ?? 'base'}`
        : ' with a candidate';
    return {
      ...first,
      confidence: round(Math.max(0, Math.min(1, confidence)), 2),
      rationale: `${first.rationale} Chosen on ${agree} of ${votes.length} page(s)${scope}.`,
    };
  };
  // Base roles first, so text colours can be restricted to the pages that agree with them.
  const decided = new Map<string, Inference>();
  for (const token of order) {
    if (pairedBase(token) !== null) continue;
    const inf = decide(token);
    if (inf) decided.set(token, inf);
  }
  for (const token of order) {
    if (pairedBase(token) === null) continue;
    const inf = decide(token);
    if (inf) decided.set(token, inf);
  }
  return order.flatMap((token) => {
    const inf = decided.get(token);
    return inf ? [inf] : [];
  });
}
