import { describe, expect, it } from 'vitest';
import { buildAnalysis } from '../../src/analyzers/analyze.ts';
import { brandFromRaster, brandFromText, findLogo } from '../../src/analyzers/brand.ts';
import { voteInferences } from '../../src/analyzers/semantics.ts';
import { buildShadcnTheme } from '../../src/exporters/frameworks.ts';
import { buildTokens } from '../../src/exporters/dtcg.ts';
import type { Analysis, Inference } from '../../src/schemas/analysis.ts';
import type { RawCapture } from '../../src/schemas/raw.ts';
import { parseColor } from '../../src/utils/color.ts';
import type { Raster } from '../../src/utils/png.ts';
import { fakeCapture, fakeRaw, type FakeElement } from '../helpers/capture.ts';

const WHITE = 'rgb(255, 255, 255)';
const INK = 'rgb(17, 24, 39)';
const HERO = 'rgb(15, 23, 42)';

const hexOf = (a: Analysis, token: string): string | undefined => {
  const v = a.inferences.find((i) => i.token === token)?.value;
  const name = v ? /^\{color\.palette\.([^}]+)\}$/.exec(v)?.[1] : undefined;
  return name ? a.colors.palette.find((p) => p.name === name)?.hex : v;
};
const inference = (a: Analysis, token: string): Inference | undefined =>
  a.inferences.find((i) => i.token === token);

function button(bg: string): FakeElement {
  return {
    k: 'button',
    t: 'button',
    tl: 8,
    h: 40,
    style: {
      'background-color': bg,
      color: WHITE,
      'padding-left': '16px',
      'padding-right': '16px',
    },
  };
}

function multiPage(pages: FakeElement[][]): RawCapture {
  const raw = fakeRaw([fakeCapture(pages[0] ?? [])]);
  raw.pages = pages.map((elements, i) => ({
    requestedUrl: `http://127.0.0.1:1/p${i}`,
    finalUrl: `http://127.0.0.1:1/p${i}`,
    status: 200,
    captures: [fakeCapture(elements)],
  }));
  return raw;
}

describe('text/background pairs', () => {
  it('takes the foreground from text on the page background, not from a dark hero', () => {
    const a = buildAnalysis(
      fakeRaw([
        fakeCapture([
          { t: 'body', w: 1440, h: 3000, bg: WHITE, style: { 'background-color': WHITE } },
          { k: 'section', w: 1440, h: 800, bg: HERO, style: { 'background-color': HERO } },
          { k: 'heading', t: 'h1', l: 1, p: 1, tl: 300, bg: HERO, style: { color: WHITE } },
          { k: 'text', t: 'p', p: 1, tl: 600, bg: HERO, style: { color: WHITE } },
          { k: 'text', t: 'p', p: 0, tl: 500, bg: WHITE, style: { color: INK } },
        ]),
      ]),
    );
    expect(hexOf(a, 'color.semantic.foreground')).toBe('#111827');
    expect(inference(a, 'color.semantic.foreground')?.rationale).toMatch(/on the page background/);
  });

  it('pairs a readable text colour with the surface, and shadcn cards use the pair', () => {
    const surface = 'rgb(226, 232, 240)';
    const cardText = 'rgb(51, 65, 85)';
    const card = (): FakeElement[] => [
      {
        k: 'container',
        w: 300,
        h: 200,
        c: 2,
        bg: surface,
        style: { 'background-color': surface, 'border-top-left-radius': '8px' },
      },
    ];
    const elements: FakeElement[] = [
      { t: 'body', w: 1440, h: 2000, bg: WHITE, style: { 'background-color': WHITE } },
      ...card(),
      { k: 'text', t: 'p', p: 1, tl: 120, bg: surface, style: { color: cardText } },
      ...card(),
      { k: 'text', t: 'p', p: 3, tl: 120, bg: surface, style: { color: cardText } },
      { k: 'text', t: 'p', p: 0, tl: 400, bg: WHITE, style: { color: INK } },
    ];
    const a = buildAnalysis(fakeRaw([fakeCapture(elements)]));
    expect(hexOf(a, 'color.semantic.surface')).toBe('#e2e8f0');
    expect(hexOf(a, 'color.semantic.surface-foreground')).toBe('#334155');
    const shadcn = buildShadcnTheme(buildTokens(a, 'x'), '');
    expect(shadcn).toMatch(/--card: oklch\([^;]+;(?! \/\* derived)/);
  });
});

describe('role voting across pages', () => {
  it('lets the majority of pages decide and reports the agreement', () => {
    const page = (bg: string): FakeElement[] => [
      { t: 'body', w: 1440, h: 2000, bg: WHITE, style: { 'background-color': WHITE } },
      { k: 'text', t: 'p', tl: 400, style: { color: INK } },
      button(bg),
      button(bg),
    ];
    const blue = 'rgb(37, 99, 235)';
    const green = 'rgb(22, 163, 74)';
    // The green page has more buttons, so pooled counting would pick green.
    const greenPage = [...page(green), button(green), button(green), button(green)];
    const a = buildAnalysis(multiPage([page(blue), page(blue), greenPage]));
    expect(hexOf(a, 'color.semantic.primary')).toBe('#2563eb');
    expect(inference(a, 'color.semantic.primary')?.rationale).toMatch(/Chosen on 2 of 3 page\(s\)/);
  });

  it('votes text colours only among pages that agree on the background', () => {
    const inf = (token: string, value: string, confidence: number): Inference => ({
      token: `color.semantic.${token}`,
      value,
      confidence,
      rationale: 'r.',
      basis: 'heuristic',
    });
    const light = [inf('background', '#ffffff', 0.9), inf('foreground', '#111827', 0.5)];
    const dark = [inf('background', '#000000', 0.9), inf('foreground', '#ffffff', 0.9)];
    // White wins the background (1.0 vs 0.9); the dark page's text is more confident but sits on black.
    const out = voteInferences([light, dark, [inf('background', '#ffffff', 0.1)]]);
    expect(out.find((i) => i.token === 'color.semantic.background')?.value).toBe('#ffffff');
    const fg = out.find((i) => i.token === 'color.semantic.foreground');
    expect(fg?.value).toBe('#111827');
    expect(fg?.rationale).toMatch(/that chose the same background/);
    // A text colour from no compatible page is left out instead of mismatched.
    const none = voteInferences([
      [inf('primary', '#2563eb', 0.8)],
      [inf('primary-foreground', '#000000', 0.6)],
    ]);
    expect(none.map((i) => i.token)).toEqual(['color.semantic.primary']);
  });

  it('scales confidence by agreement', () => {
    const inf = (value: string, confidence: number): Inference => ({
      token: 'color.semantic.primary',
      value,
      confidence,
      rationale: 'r.',
      basis: 'heuristic',
    });
    const [all] = voteInferences([[inf('a', 0.8)], [inf('a', 0.8)]]);
    expect(all?.confidence).toBe(0.85);
    const [some] = voteInferences([[inf('a', 0.8)], [inf('a', 0.8)], [inf('b', 0.9)]]);
    expect(some?.value).toBe('a');
    expect(some?.confidence).toBe(0.72);
  });
});

describe('brand colour from the logo area', () => {
  const header: FakeElement = { k: 'header', t: 'header', w: 1440, h: 80, bg: WHITE };
  const page = (logo: FakeElement, extra: FakeElement[] = []): FakeElement[] => [
    { t: 'body', w: 1440, h: 2000, bg: WHITE, style: { 'background-color': WHITE } },
    header,
    logo,
    { k: 'text', t: 'p', tl: 400, style: { color: INK } },
    ...extra,
  ];

  it('locates an image logo in the header by its box only', () => {
    const raw = fakeRaw([
      fakeCapture(page({ k: 'media', t: 'svg', p: 1, x: 24, y: 20, w: 120, h: 32 })),
    ]);
    expect(findLogo(raw, 'desktop')).toEqual({
      kind: 'image',
      box: { x: 24, y: 20, w: 120, h: 32 },
      behind: WHITE,
    });
  });

  it('samples the dominant saturated colour inside the box, ignoring the background', () => {
    const width = 200;
    const height = 60;
    const data = new Uint8Array(width * height * 4).fill(255);
    // Logo box 24..144 × 20..52: orange mark on the left half, white elsewhere.
    for (let y = 20; y < 52; y++) {
      for (let x = 24; x < 84; x++) {
        const i = (y * width + x) * 4;
        data.set([234, 88, 12, 255], i);
      }
    }
    const raster: Raster = { width, height, data };
    const brand = brandFromRaster(raster, {
      kind: 'image',
      box: { x: 24, y: 20, w: 120, h: 32 },
      behind: WHITE,
    });
    expect(brand?.source).toBe('logo-image');
    expect(brand?.color).toEqual(parseColor('#ea580c'));
    // Outside the box nothing is sampled.
    expect(
      brandFromRaster(raster, {
        kind: 'image',
        box: { x: 150, y: 0, w: 40, h: 60 },
        behind: WHITE,
      }),
    ).toBeNull();
  });

  it('uses a coloured text wordmark and makes it primary when nothing else is saturated', () => {
    const raw = fakeRaw([
      fakeCapture(
        page({
          k: 'link',
          t: 'a',
          p: 1,
          x: 24,
          y: 24,
          tl: 6,
          style: { color: 'rgb(124, 58, 237)', 'font-size': '22px' },
        }),
      ),
    ]);
    expect(brandFromText(findLogo(raw, 'desktop'))?.source).toBe('logo-text');
    const a = buildAnalysis(raw);
    expect(hexOf(a, 'color.semantic.brand')).toBe('#7c3aed');
  });

  it('raises primary confidence when the logo colour matches the primary button', () => {
    const orange = 'rgb(234, 88, 12)';
    const elements = page({ k: 'media', t: 'svg', p: 1, x: 24, y: 20, w: 120, h: 32 }, [
      button(orange),
      button(orange),
    ]);
    const plain = buildAnalysis(fakeRaw([fakeCapture(elements)]));
    const withBrand = buildAnalysis(fakeRaw([fakeCapture(elements)]), {
      brand: { color: parseColor(orange)!, source: 'logo-image' },
    });
    const before = inference(plain, 'color.semantic.primary')!;
    const after = inference(withBrand, 'color.semantic.primary')!;
    expect(after.value).toBe(before.value);
    expect(after.confidence).toBeCloseTo(Math.min(1, before.confidence + 0.1), 2);
    expect(after.rationale).toMatch(/Matches the logo colour/);
    expect(inference(withBrand, 'color.semantic.brand')?.rationale).toMatch(/only the colour/);
  });
});
