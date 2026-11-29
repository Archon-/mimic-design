import { describe, expect, it } from 'vitest';
import { buildAnalysis } from '../../src/analyzers/analyze.ts';
import { extractColors } from '../../src/extractors/colors.ts';
import { styledElements } from '../../src/extractors/context.ts';
import { elevation, parseShadow, shadowCss } from '../../src/extractors/effects.ts';
import { gridColumnCount } from '../../src/extractors/layout.ts';
import { coverage, detectBaseUnit, spacingScale } from '../../src/extractors/spacing.ts';
import {
  estimateScaleRatio,
  extractTypography,
  isMonospace,
  letterSpacingEm,
  lineHeightRatio,
  normalizeStack,
} from '../../src/extractors/typography.ts';
import { fakeCapture, fakeRaw, samplePage } from '../helpers/capture.ts';

describe('colour extraction', () => {
  it('deduplicates near-identical colours but keeps deliberate surfaces', () => {
    const capture = fakeCapture([
      { t: 'body', w: 1000, h: 1000, style: { 'background-color': 'rgb(255, 255, 255)' } },
      {
        p: 0,
        w: 500,
        h: 500,
        bg: 'rgb(255, 255, 255)',
        style: { 'background-color': 'rgb(254, 254, 254)' },
      },
      {
        p: 0,
        w: 400,
        h: 400,
        bg: 'rgb(255, 255, 255)',
        style: { 'background-color': 'rgb(248, 250, 252)' },
      },
      { p: 0, tl: 50, style: { color: 'rgb(37, 99, 235)' } },
      { p: 0, tl: 40, style: { color: 'rgb(38, 99, 235)' } },
    ]);
    const { palette, match } = extractColors(styledElements(capture, 0), [capture]);
    const names = palette.map((p) => p.hex);
    expect(names).toContain('#ffffff');
    expect(names).not.toContain('#fefefe'); // merged into white
    expect(names).toContain('#f8fafc'); // deliberate surface stays
    const blue = palette.find((p) => p.hex === '#2563eb');
    expect(blue?.merged).toBe(2);
    expect(blue?.usage.text).toBe(1);
    expect(match({ r: 38 / 255, g: 99 / 255, b: 235 / 255, a: 1 })?.name).toBe(blue?.name);
  });

  it('treats translucent colours as separate tokens and names them by alpha', () => {
    const capture = fakeCapture([
      { t: 'body', w: 1000, h: 1000, style: { 'background-color': 'rgb(255, 255, 255)' } },
      {
        p: 0,
        style: {
          'border-top-style': 'solid',
          'border-top-width': '1px',
          'border-top-color': 'rgba(0, 0, 0, 0.1)',
        },
      },
      { p: 0, tl: 10, style: { color: 'rgb(0, 0, 0)' } },
    ]);
    const { palette } = extractColors(styledElements(capture, 0), [capture]);
    expect(palette.find((p) => p.name === 'black-a10')?.alpha).toBe(0.1);
    expect(palette.find((p) => p.name === 'black')?.alpha).toBe(1);
  });

  it('does not count transparent borders', () => {
    const capture = fakeCapture([
      { t: 'body', w: 100, h: 100, style: { 'background-color': 'rgb(255, 255, 255)' } },
      {
        p: 0,
        style: {
          'border-top-style': 'solid',
          'border-top-width': '1px',
          'border-top-color': 'rgba(0, 0, 0, 0)',
        },
      },
    ]);
    const { palette } = extractColors(styledElements(capture, 0), [capture]);
    expect(palette.every((p) => p.usage.border === 0)).toBe(true);
  });
});

describe('typography extraction', () => {
  it('normalises values', () => {
    expect(lineHeightRatio('24px', 16)).toBe(1.5);
    expect(lineHeightRatio('normal', 16)).toBeNull();
    expect(letterSpacingEm('-0.96px', 48)).toBe(-0.02);
    expect(letterSpacingEm('normal', 16)).toBe(0);
    expect(normalizeStack('"Helvetica Neue", Arial, sans-serif')).toBe(
      '"Helvetica Neue", Arial, sans-serif',
    );
    expect(isMonospace('"JetBrains Mono", monospace')).toBe(true);
    expect(isMonospace('Menlo, Consolas')).toBe(true);
    expect(isMonospace('Inter, sans-serif')).toBe(false);
  });

  it('estimates a modular scale', () => {
    const { ratio, confidence } = estimateScaleRatio([16, 20, 25, 31.25, 39.06]);
    expect(ratio).toBeCloseTo(1.25, 2);
    expect(confidence).toBeGreaterThan(0.9);
    expect(estimateScaleRatio([16, 18]).ratio).toBeNull();
  });

  it('recovers heading levels and body text', () => {
    const capture = fakeCapture(samplePage());
    const { typography } = extractTypography(styledElements(capture, 0), [capture]);
    const role = (name: string) => {
      const r = typography.roles.find((x) => x.role === name);
      return typography.styles.find((s) => s.id === r?.styleId);
    };
    expect(role('h1')).toMatchObject({
      fontSize: 48,
      fontWeight: 700,
      lineHeight: 1.1,
      letterSpacing: -0.02,
    });
    expect(role('h2')).toMatchObject({ fontSize: 32, fontWeight: 700 });
    expect(role('body')).toMatchObject({ fontSize: 16, fontWeight: 400, lineHeight: 1.5 });
    expect(role('body-sm')?.fontSize).toBe(14);
    expect(role('label')).toMatchObject({ fontSize: 16, fontWeight: 600 });
    expect(typography.families[0]?.family).toBe('Inter');
    expect(typography.roles.find((r) => r.role === 'h1')?.basis).toBe('measured');
    expect(typography.roles.find((r) => r.role === 'body')?.basis).toBe('inferred');
  });
});

describe('spacing extraction', () => {
  it('detects the base unit', () => {
    expect(detectBaseUnit([8, 16, 24, 32, 48, 64, 16, 8]).base).toBe(8);
    expect(detectBaseUnit([4, 8, 12, 16, 20, 24, 12, 4]).base).toBe(4);
    expect(detectBaseUnit([6, 12, 18, 24, 36]).base).toBe(6);
    expect(detectBaseUnit([7, 13, 19, 23, 29]).base).toBeNull();
    expect(coverage([8, 16, 12], 8)).toBeCloseTo(2 / 3);
  });

  it('merges near values and keeps frequent steps', () => {
    const scale = spacingScale([16, 16, 15.5, 16, 24, 24, 23.8, 100, 102, 8, 8]);
    expect(scale.map((s) => s.value)).toEqual([8, 16, 24, 100]);
    expect(scale.find((s) => s.value === 16)?.count).toBe(4);
  });
});

describe('effects', () => {
  it('parses multi-layer and inset shadows', () => {
    const layers = parseShadow(
      'rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgb(37, 99, 235) 0px 0px 0px 2px inset',
    );
    expect(layers).toEqual([
      { offsetX: 0, offsetY: 1, blur: 3, spread: 0, color: 'rgb(0 0 0 / 0.1)', inset: false },
      { offsetX: 0, offsetY: 0, blur: 0, spread: 2, color: '#2563eb', inset: true },
    ]);
    expect(shadowCss(layers!)).toBe(
      '0px 1px 3px 0px rgb(0 0 0 / 0.1), inset 0px 0px 0px 2px #2563eb',
    );
    expect(elevation(layers!)).toBe(4);
    expect(parseShadow('none')).toBeNull();
    expect(parseShadow('var(--x) 0px 1px')).toBeNull();
  });

  it('counts grid columns', () => {
    expect(gridColumnCount('352px 352px 352px')).toBe(3);
    expect(gridColumnCount('[full-start] 1fr [content] 2fr [full-end]')).toBe(2);
    expect(gridColumnCount('none')).toBeNull();
  });
});

describe('buildAnalysis', () => {
  const analysis = buildAnalysis(fakeRaw([fakeCapture(samplePage())]));

  it('infers semantic colours with confidence and rationale', () => {
    const primary = analysis.inferences.find((i) => i.token === 'color.semantic.primary');
    expect(primary?.value).toBe('{color.palette.blue-600}');
    expect(primary?.confidence).toBeGreaterThan(0.5);
    expect(primary?.rationale).toMatch(/button/);
    expect(analysis.inferences.find((i) => i.token === 'color.semantic.background')?.value).toBe(
      '{color.palette.white}',
    );
    expect(
      analysis.inferences.find((i) => i.token === 'color.semantic.primary-foreground')?.value,
    ).toBe('{color.palette.white}');
    for (const i of analysis.inferences) {
      expect(i.rationale.length, i.token).toBeGreaterThan(10);
      expect(i.confidence).toBeLessThanOrEqual(0.95);
    }
  });

  it('detects components, shadows, radii and motion', () => {
    expect(analysis.components.find((c) => c.kind === 'button')?.count).toBe(2);
    expect(analysis.components.find((c) => c.kind === 'card')?.count).toBe(2);
    expect(analysis.effects.shadows[0]?.layers).toHaveLength(2);
    expect(analysis.effects.shadows[0]?.usedBy).toEqual(['card']);
    expect(analysis.shapes.radii.map((r) => r.value)).toEqual(['8px', '12px']);
    expect(analysis.motion.durations).toEqual([{ ms: 200, count: 2 }]);
    expect(analysis.motion.easings[0]?.keyword).toBe('ease-out');
    expect(analysis.spacing.baseUnit).toBe(8);
  });

  it('warns when no buttons exist and lowers primary confidence', () => {
    const page = samplePage().filter((e) => e.k !== 'button');
    const a = buildAnalysis(fakeRaw([fakeCapture(page)]));
    expect(a.warnings.join(' ')).toMatch(/No buttons/);
    const primary = a.inferences.find((i) => i.token === 'color.semantic.primary');
    expect(primary?.confidence).toBeLessThan(0.5);
  });
});
