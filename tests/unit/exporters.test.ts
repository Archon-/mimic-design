import { lint } from '@google/design.md/linter';
import { describe, expect, it } from 'vitest';
import { buildAnalysis } from '../../src/analyzers/analyze.ts';
import { buildCss, cssVarName } from '../../src/exporters/css.ts';
import {
  buildDesignMd,
  DESIGN_SECTIONS,
  INTERPRET_PLACEHOLDER,
  pendingInterpretations,
} from '../../src/exporters/design-md.ts';
import { buildTokens } from '../../src/exporters/dtcg.ts';
import { breakpointNames, durationNames, sizeNames, tokenName } from '../../src/exporters/names.ts';
import { STANDARD_LIMITATIONS } from '../../src/schemas/manifest.ts';
import { flattenTokens, validateTokens } from '../../src/schemas/dtcg.ts';
import { checkDesignMd, type ValidationReport } from '../../src/validate.ts';
import { fakeCapture, fakeRaw, samplePage } from '../helpers/capture.ts';

const analysis = buildAnalysis(fakeRaw([fakeCapture(samplePage())]));
const tokens = buildTokens(analysis, '2026-01-01T00:00:00.000Z');
const manifest = {
  createdAt: '2026-01-01T00:00:00.000Z',
  acquisition: 'playwright' as const,
  viewports: [{ name: 'desktop', width: 1440, height: 900, isMobile: false }],
  limitations: STANDARD_LIMITATIONS,
  warnings: [],
};

describe('scale names', () => {
  it('centres size names on md', () => {
    expect(sizeNames(1)).toEqual(['md']);
    expect(sizeNames(3)).toEqual(['sm', 'md', 'lg']);
    expect(sizeNames(5)).toEqual(['xs', 'sm', 'md', 'lg', 'xl']);
    expect(sizeNames(12)).toHaveLength(12);
    expect(durationNames(3)).toEqual(['fast', 'normal', 'slow']);
    expect(breakpointNames([640, 1024])).toEqual(['sm', 'md']);
    expect(breakpointNames([1, 2, 3, 4, 5, 6])[0]).toBe('bp-1');
    expect(tokenName('a.b{c}$d')).toBe('a-b-c--d');
  });
});

describe('DTCG tokens', () => {
  it('produce a valid DTCG 2025.10 tree', () => {
    expect(validateTokens(tokens)).toEqual([]);
  });

  it('separate normalized primitives from inferred semantics', () => {
    const flat = flattenTokens(tokens).tokens;
    const primary = flat.find((t) => t.path === 'color.semantic.primary');
    expect(primary?.value).toBe('{color.palette.blue-600}');
    expect(primary?.extension?.status).toBe('inferred');
    const blue = flat.find((t) => t.path === 'color.palette.blue-600');
    expect(blue?.value).toEqual({
      colorSpace: 'srgb',
      components: [0.1451, 0.3882, 0.9216],
      hex: '#2563eb',
    });
    expect(blue?.extension?.status).toBe('normalized');
    expect(flat.find((t) => t.path === 'typography.h1')?.value).toMatchObject({
      fontFamily: '{font.family.inter}',
      fontSize: { value: 48, unit: 'px' },
      fontWeight: 700,
      lineHeight: 1.1,
    });
    expect(flat.find((t) => t.path === 'shadow.md')?.type).toBe('shadow');
    expect(flat.find((t) => t.path === 'duration.normal')?.value).toEqual({
      value: 200,
      unit: 'ms',
    });
    expect(flat.find((t) => t.path === 'easing.out')?.value).toEqual([0, 0, 0.58, 1]);
  });

  it('stays small: no CSS dump', () => {
    expect(flattenTokens(tokens).tokens.length).toBeLessThan(80);
  });

  it('flags invalid trees', () => {
    const bad = {
      color: {
        $type: 'color',
        'a.b': { $value: { colorSpace: 'srgb', components: [0, 0, 0] } },
        ref: { $value: '{color.missing}' },
        wrong: { $value: '#fff' },
        mixed: { $value: { colorSpace: 'srgb', components: [0, 0, 0] }, child: {} },
      },
      untyped: { x: { $value: 1 } },
      spacing: { $type: 'dimension', s: { $value: { value: 4, unit: 'em' } } },
    };
    const messages = validateTokens(bad)
      .map((i) => `${i.path}: ${i.message}`)
      .join('\n');
    expect(messages).toMatch(/color\.a\.b: invalid token or group name/);
    expect(messages).toMatch(/unresolved reference \{color\.missing\}/);
    expect(messages).toMatch(/color\.wrong: invalid color value/);
    expect(messages).toMatch(/must not contain child tokens/);
    expect(messages).toMatch(/untyped\.x: missing \$type/);
    expect(messages).toMatch(/spacing\.s: invalid dimension value/);
  });
});

describe('CSS export', () => {
  const css = buildCss(tokens, 'test');

  it('uses Tailwind-compatible names and var() references', () => {
    expect(cssVarName('color.palette.blue-600')).toBe('--color-blue-600');
    expect(cssVarName('color.semantic.primary')).toBe('--color-primary');
    expect(cssVarName('font.family.inter')).toBe('--font-inter');
    expect(cssVarName('typography.h1')).toBe('--text-h1');
    expect(css).toContain('--color-blue-600: #2563eb;');
    expect(css).toMatch(
      /--color-primary: var\(--color-blue-600\); \/\* inferred, confidence [\d.]+ \*\//,
    );
    expect(css).toContain('--text-h1: 48px;');
    expect(css).toContain('--text-h1--line-height: 1.1;');
    expect(css).toContain('--text-h1--letter-spacing: -0.96px;');
    expect(css).toContain('--font-inter: Inter, sans-serif;');
    expect(css).toContain(
      '--shadow-md: 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px 0 rgb(0 0 0 / 0.06);',
    );
    expect(css).toContain('--ease-out: cubic-bezier(0, 0, 0.58, 1);');
    expect(css).toContain('--spacing-');
  });

  it('respects rejected and approved statuses', () => {
    const edited = structuredClone(tokens) as Record<string, any>;
    edited.color.semantic.primary.$extensions['design.mimic'].status = 'rejected';
    edited.color.semantic.background.$extensions['design.mimic'].status = 'approved';
    const out = buildCss(edited, 'test');
    expect(out).not.toContain('--color-primary:');
    expect(out).toMatch(/--color-background: var\(--color-white\); \/\* approved \*\//);
  });

  it('emits a dark block for color.dark tokens', () => {
    const withDark = structuredClone(tokens) as Record<string, any>;
    withDark.color.dark = {
      background: { $value: { colorSpace: 'srgb', components: [0, 0, 0], hex: '#000000' } },
    };
    const out = buildCss(withDark, 'test');
    expect(out).toMatch(
      /@media \(prefers-color-scheme: dark\) \{\n {2}:root \{\n {4}--color-background: #000000;/,
    );
  });
});

describe('DESIGN.md export', () => {
  const md = buildDesignMd(analysis, manifest);

  it('has design.md front matter with a primary colour and token references', () => {
    expect(md.startsWith('---\nversion: "alpha"\n')).toBe(true);
    expect(md).toMatch(/\ncolors:\n {2}background: "#ffffff"\n/);
    expect(md).toContain('  primary: "#2563eb"');
    expect(md).toContain(
      '  button-primary:\n    backgroundColor: "{colors.primary}"\n    textColor: "{colors.primary-foreground}"',
    );
    expect(md).toContain('rounded: "{rounded.');
  });

  it('contains every section in order, with interpretation blocks', () => {
    const headings = [...md.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(headings).toEqual([...DESIGN_SECTIONS]);
    expect(pendingInterpretations(md).length).toBeGreaterThanOrEqual(10);
    expect(md).toContain('### Design Philosophy');
    expect(md).toContain('### Responsive Behavior');
  });

  it('passes the official design.md linter without errors', () => {
    const report = lint(md);
    const errors = report.findings.filter((f) => f.severity === 'error');
    expect(errors).toEqual([]);
  });

  it('is recognised as complete once interpretations are filled in', () => {
    const filled = md.replaceAll(INTERPRET_PLACEHOLDER, 'Observed:');
    expect(pendingInterpretations(filled)).toEqual([]);
  });

  it('validation catches structural problems', () => {
    const report: ValidationReport = { errors: [], warnings: [], checked: [] };
    checkDesignMd('# Title\n\n## Colors\n\n## Colors\n', report);
    expect(report.errors.join('\n')).toMatch(/missing YAML front matter/);
    expect(report.errors.join('\n')).toMatch(/duplicate section/);
    const report2: ValidationReport = { errors: [], warnings: [], checked: [] };
    checkDesignMd('---\nname: "x"\ncolors:\n  surface: "#fff"\n---\n', report2);
    expect(report2.errors.join('\n')).toMatch(/must define "primary"/);
  });
});
