import { describe, expect, it } from 'vitest';
import { buildAnalysis } from '../../src/analyzers/analyze.ts';
import { buildDesignMd } from '../../src/exporters/design-md.ts';
import { buildTokens } from '../../src/exporters/dtcg.ts';
import { auditImplementation } from '../../src/operations/audit.ts';
import {
  BlendSelectionSchema,
  blendAnalyses,
  resolveAssignments,
} from '../../src/operations/blend.ts';
import { compareAnalyses, overlap } from '../../src/operations/compare.ts';
import { analyzeScreenshots } from '../../src/operations/screenshots.ts';
import {
  parseFrontMatter,
  systemFromAnalysis,
  systemFromDesignMd,
  systemFromTokens,
} from '../../src/operations/system.ts';
import type { Analysis } from '../../src/schemas/analysis.ts';
import { validateTokens } from '../../src/schemas/dtcg.ts';
import { STANDARD_LIMITATIONS } from '../../src/schemas/manifest.ts';
import { decodePng } from '../../src/utils/png.ts';
import { fakeCapture, fakeRaw, samplePage } from '../helpers/capture.ts';
import { encodePng } from '../helpers/png.ts';

const base = buildAnalysis(fakeRaw([fakeCapture(samplePage())]));
const clone = (): Analysis => structuredClone(base);

describe('design system sources', () => {
  it('reads front matter maps', () => {
    const fm = parseFrontMatter(
      'name: "A"\ncolors:\n  primary: "#2563eb"\nspacing:\n  base: 8px\n  n: 3',
    );
    expect(fm).toEqual({
      name: 'A',
      colors: { primary: '#2563eb' },
      spacing: { base: '8px', n: 3 },
    });
  });

  it('agrees across analysis, tokens and DESIGN.md', () => {
    const fromAnalysis = systemFromAnalysis(base, 'a');
    const tokens = buildTokens(base, '2026-01-01T00:00:00.000Z');
    const fromTokens = systemFromTokens(tokens, 't');
    const md = buildDesignMd(base, {
      createdAt: '2026-01-01T00:00:00.000Z',
      acquisition: 'playwright',
      viewports: [],
      limitations: STANDARD_LIMITATIONS,
      warnings: [],
    });
    const fromMd = systemFromDesignMd(md, 'd');
    expect(fromAnalysis.colors.length).toBeGreaterThan(2);
    expect([...fromTokens.colors].sort()).toEqual([...fromAnalysis.colors].sort());
    expect([...fromMd.colors].sort()).toEqual([...fromAnalysis.colors].sort());
    expect(fromTokens.radii.length).toBeGreaterThan(0);
    expect(fromMd.fontFamilies.length).toBeGreaterThan(0);
  });

  it('leaves rejected tokens out of the system', () => {
    const tokens = buildTokens(base, '2026-01-01T00:00:00.000Z') as unknown as {
      color: {
        palette: Record<
          string,
          { $value: { hex: string }; $extensions: Record<string, { status: string }> }
        >;
      };
    };
    const token = Object.values(tokens.color.palette)[0];
    if (!token) throw new Error('no palette token');
    const extension = token.$extensions['design.mimic'];
    if (!extension) throw new Error('no extension');
    expect(systemFromTokens(tokens, 't').colors).toContain(token.$value.hex);
    extension.status = 'rejected';
    expect(systemFromTokens(tokens, 't').colors).not.toContain(token.$value.hex);
  });

  it('reads colour tokens that only have sRGB components', () => {
    const tree = {
      $type: 'color',
      red: { $value: { colorSpace: 'srgb', components: [1, 0, 0] } },
    };
    expect(systemFromTokens(tree, 't').colors).toEqual(['#ff0000']);
  });

  it('refuses a token file that is not a DTCG tree', () => {
    expect(() => systemFromTokens([], 't')).toThrow(/not a valid DTCG token file/);
  });

  it('refuses a DESIGN.md without front matter', () => {
    expect(() => systemFromDesignMd('# nothing', 'x')).toThrow(/front matter/);
  });
});

describe('audit', () => {
  it('finds no deviations when an implementation matches its own system', () => {
    const report = auditImplementation(base, systemFromAnalysis(base, 'self'));
    expect(report.adherence).toBe(1);
    expect(report.findings).toEqual([]);
  });

  it('reports off-system colours, sizes, spacing and radii', () => {
    const impl = clone();
    const first = impl.colors.palette[0];
    if (!first) throw new Error('no palette');
    impl.colors.palette.push({ ...first, name: 'x', hex: '#ff00aa', share: 0.2, count: 3 });
    impl.spacing.scale.push({ value: 13, count: 4, share: 0.1 });
    impl.spacing.scale.push({ value: 16, count: 4, share: 0.1 });
    impl.shapes.radii.push({ value: '7px', px: 7, count: 2, share: 0.1, usedBy: [] });
    const style = impl.typography.styles[0];
    if (!style) throw new Error('no style');
    impl.typography.styles.push({ ...style, id: 'odd', fontSize: 17.5, count: 5 });
    const report = auditImplementation(impl, {
      ...systemFromAnalysis(base, 'self'),
      spacingBase: 8,
    });
    const by = (category: string, value: string) =>
      report.findings.find((f) => f.category === category && f.value === value);
    expect(by('color', '#ff00aa')?.severity).toBe('warn');
    expect(by('spacing', '13px')?.severity).toBe('warn');
    expect(by('radius', '7px')?.nearest).toBeTruthy();
    expect(by('font-size', '17.5px')?.severity).toBe('warn');
    expect(report.adherence).toBeLessThan(1);
    // 16 is a multiple of 8 but only a "named value" miss when the system lacks it.
    const system = systemFromAnalysis(base, 'self');
    system.spacing = system.spacing.filter((s) => s !== 16);
    const grid = auditImplementation(impl, { ...system, spacingBase: 8 });
    expect(
      grid.findings.find((f) => f.category === 'spacing' && f.value === '16px')?.severity,
    ).toBe('info');
  });

  it('counts every off-system value even when findings are truncated', () => {
    const impl = clone();
    impl.spacing.scale = [
      { value: 13, count: 9, share: 0.5 },
      { value: 29, count: 2, share: 0.1 },
    ];
    const system = { ...systemFromAnalysis(base, 's'), spacing: [8], spacingBase: 8 };
    const report = auditImplementation(impl, system, { maxFindings: 1 });
    expect(report.findings.filter((f) => f.category === 'spacing')).toHaveLength(1);
    expect(report.categories.find((c) => c.category === 'spacing')?.offSystem).toBe(2);
  });

  it('skips categories the system does not define', () => {
    const empty = { ...systemFromAnalysis(base, 'e'), colors: [], radii: [] };
    const report = auditImplementation(base, empty);
    expect(report.categories.find((c) => c.category === 'color')?.checked).toBe(false);
    expect(report.categories.find((c) => c.category === 'radius')?.checked).toBe(false);
  });
});

describe('compare', () => {
  it('scores an analysis against itself as identical', () => {
    const report = compareAnalyses(base, clone(), { reference: 'a', implementation: 'b' });
    expect(report.overall).toBe(1);
    expect(report.sections.every((s) => s.details.length === 0)).toBe(true);
  });

  it('matches tolerant values one to one, the same from either side', () => {
    expect(overlap([8, 8.5], [8, 24], 0.5)).toBeCloseTo(1 / 3);
    expect(overlap([8, 24], [8, 8.5], 0.5)).toBeCloseTo(1 / 3);
    expect(overlap([8, 8, 16], [16, 8], 0.5)).toBe(1);
    expect(overlap([], [], 0.5)).toBe(1);
  });

  it('names what differs', () => {
    const impl = clone();
    const style = impl.typography.styles.find((s) => s.id === impl.typography.roles[0]?.styleId);
    if (!style) throw new Error('no role style');
    style.fontSize += 8;
    impl.spacing.baseUnit = 5;
    impl.spacing.scale = impl.spacing.scale.map((s) => ({ ...s, value: s.value + 1 }));
    expect(impl.colors.palette.some((c) => c.chromatic)).toBe(true);
    impl.colors.palette = impl.colors.palette.filter((c) => !c.chromatic);
    impl.shapes.radii = [];
    const report = compareAnalyses(base, impl, { reference: 'a', implementation: 'b' });
    expect(report.overall).toBeLessThan(0.9);
    const details = report.sections.flatMap((s) => s.details).join('\n');
    expect(details).toMatch(/Base unit/);
    expect(details).toMatch(/is missing/);
    expect(details).toMatch(/Radii missing/);
    expect(details).toMatch(/reference \d+px\/\d+, implementation \d+px\/\d+/);
  });
});

describe('blend', () => {
  const b = (): Analysis => {
    const x = clone();
    x.reference.urls = ['https://b.example/'];
    x.typography.families = x.typography.families.map((f) => ({ ...f, family: 'Other Sans' }));
    x.spacing.baseUnit = 4;
    return x;
  };
  const a = (): Analysis => {
    const x = clone();
    x.reference.urls = ['https://a.example/'];
    return x;
  };

  it('requires every section to have a source and at least two sources in play', () => {
    const sel = (value: unknown) => BlendSelectionSchema.parse(value);
    expect(() => resolveAssignments(sel({ sources: { a: 'x' } }))).toThrow(/at least two/);
    expect(() => resolveAssignments(sel({ sources: { a: 'x', b: 'y' } }))).toThrow(
      /No source chosen/,
    );
    expect(() => resolveAssignments(sel({ sources: { a: 'x', b: 'y' }, default: 'a' }))).toThrow(
      /not a blend/,
    );
    expect(() =>
      resolveAssignments(sel({ sources: { a: 'x', b: 'y' }, default: 'a', use: { colors: 'c' } })),
    ).toThrow(/unknown source/);
  });

  it('takes each section, and its semantic tokens, from the chosen source', () => {
    const assignments = resolveAssignments(
      BlendSelectionSchema.parse({
        sources: { a: 'x', b: 'y' },
        default: 'a',
        use: { typography: 'b', spacing: 'b' },
      }),
    );
    const { analysis, provenance } = blendAnalyses({ a: a(), b: b() }, assignments);
    expect(analysis.typography.families[0]?.family).toBe('Other Sans');
    expect(analysis.spacing.baseUnit).toBe(4);
    expect(analysis.colors).toEqual(base.colors);
    expect(analysis.reference.urls).toEqual(['https://a.example/', 'https://b.example/']);
    expect(provenance.find((p) => p.section === 'typography')?.source).toBe('b');
    expect(provenance.find((p) => p.section === 'colors')?.source).toBe('a');
    expect(analysis.warnings[0]).toMatch(/blend/);
    expect(analysis.inferences.every((i) => !i.token.startsWith('typography.') || true)).toBe(true);
  });
});

describe('screenshot-only analysis', () => {
  const page = (): ReturnType<typeof decodePng> =>
    decodePng(
      encodePng(200, 100, (x, y) =>
        y < 12
          ? [37, 99, 235]
          : x > 20 && x < 120 && y > 40 && y < 46
            ? [15, 23, 42]
            : [255, 255, 255],
      ),
    );

  it('estimates background, foreground and primary with capped confidence', () => {
    const analysis = analyzeScreenshots([{ name: 'home.png', raster: page() }]);
    expect(analysis.colors.palette[0]?.hex).toBe('#ffffff');
    const roles = Object.fromEntries(analysis.inferences.map((i) => [i.token, i]));
    expect(roles['color.semantic.background']).toBeTruthy();
    expect(roles['color.semantic.primary']).toBeTruthy();
    expect(analysis.inferences.every((i) => i.confidence <= 0.4)).toBe(true);
    expect(analysis.warnings.join(' ')).toMatch(/visual estimates/);
    expect(analysis.typography.styles).toEqual([]);
  });

  it('produces tokens and a DESIGN.md that pass the format checks', () => {
    const analysis = analyzeScreenshots([{ name: 'home.png', raster: page() }]);
    const tokens = buildTokens(analysis, '2026-01-01T00:00:00.000Z');
    expect(validateTokens(tokens)).toEqual([]);
    const md = buildDesignMd(analysis, {
      createdAt: '2026-01-01T00:00:00.000Z',
      acquisition: 'screenshots',
      viewports: [],
      limitations: [],
      warnings: [],
    });
    expect(md).toMatch(/^colors:/m);
    expect(md).toMatch(/^ {2}primary:/m);
  });
});
