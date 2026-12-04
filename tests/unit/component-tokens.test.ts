import { describe, expect, it } from 'vitest';
import { buildAnalysis } from '../../src/analyzers/analyze.ts';
import { variantNames } from '../../src/exporters/component-tokens.ts';
import { buildCss } from '../../src/exporters/css.ts';
import { buildDesignMd } from '../../src/exporters/design-md.ts';
import { buildTokens } from '../../src/exporters/dtcg.ts';
import { buildTailwindTheme } from '../../src/exporters/frameworks.ts';
import type { Analysis } from '../../src/schemas/analysis.ts';
import { flattenTokens, validateTokens } from '../../src/schemas/dtcg.ts';
import { STANDARD_LIMITATIONS } from '../../src/schemas/manifest.ts';
import { fakeCapture, fakeRaw, samplePage, type FakeElement } from '../helpers/capture.ts';

const BUTTON = { 'padding-top': '8px', 'padding-bottom': '8px', 'border-top-left-radius': '6px' };

/** A page with a primary (blue, frequent) and a ghost (white) button with stylesheet states. */
function page(): { elements: FakeElement[]; ghost: number; primary: number[] } {
  const elements: FakeElement[] = samplePage();
  const ghostStyle = {
    ...BUTTON,
    'background-color': 'rgb(255, 255, 255)',
    color: 'rgb(37, 99, 235)',
    'padding-left': '24px',
    'padding-right': '24px',
  };
  const ghost = elements.length;
  elements.push({ k: 'button', t: 'button', tl: 6, h: 40, style: ghostStyle });
  const primary = elements.flatMap((e, i) => (e.k === 'button' && i !== ghost ? [i] : []));
  return { elements, ghost, primary };
}

function analysisWithStates(): Analysis {
  const { elements, ghost, primary } = page();
  const capture = fakeCapture(elements, {
    stateRules: [
      {
        state: 'hover',
        kinds: ['button'],
        elements: primary,
        declarations: { 'background-color': 'rgb(29, 78, 216)' },
      },
      {
        state: 'focus-visible',
        kinds: ['button'],
        elements: [ghost],
        declarations: { 'outline-color': 'rgb(37, 99, 235)', 'outline-width': '2px' },
        source: 'probed',
      },
    ],
  });
  return buildAnalysis(fakeRaw([capture]));
}

const flat = (a: Analysis) =>
  new Map(flattenTokens(buildTokens(a, 'x')).tokens.map((t) => [t.path, t]));

describe('component token sets', () => {
  const analysis = analysisWithStates();
  const tokens = buildTokens(analysis, '2026-01-01T00:00:00.000Z');
  const byPath = flat(analysis);

  it('are valid DTCG and name the primary button after the inferred primary colour', () => {
    expect(validateTokens(tokens)).toEqual([]);
    const button = analysis.components.find((c) => c.kind === 'button')!;
    expect(variantNames(analysis, button)).toContain('primary');
    expect(byPath.get('component.button.primary.background')?.value).toBe(
      '{color.palette.blue-600}',
    );
    expect(byPath.get('component.button.secondary.background')?.value).toBe(
      '{color.palette.white}',
    );
  });

  it('reference radius, spacing, family and weight primitives when values match', () => {
    const p = (k: string) => byPath.get(`component.button.primary.${k}`)?.value;
    expect(p('radius')).toMatch(/^\{radius\.[a-z0-9]+\}$/);
    expect(p('padding-block')).toMatch(/^\{spacing\.[a-z0-9]+\}$/);
    expect(p('font-family')).toMatch(/^\{font\.family\.[a-z0-9-]+\}$/);
    expect(p('font-weight')).toMatch(/^\{font\.weight\.[a-z]+\}$/);
    // Every reference resolves.
    for (const t of byPath.values()) {
      if (typeof t.value === 'string' && t.value.startsWith('{')) {
        expect(byPath.has(t.value.slice(1, -1)), `${t.path} → ${t.value}`).toBe(true);
      }
    }
  });

  it('attach states to the variants whose elements they matched', () => {
    expect(byPath.get('component.button.primary.hover.background')?.value).toEqual(
      expect.objectContaining({ hex: '#1d4ed8' }),
    );
    expect(byPath.has('component.button.secondary.hover.background')).toBe(false);
    const focus = byPath.get('component.button.secondary.focus-visible.outline-width');
    expect(focus?.value).toEqual({ value: 2, unit: 'px' });
    expect(focus?.extension?.sources).toEqual(['probed-state']);
  });

  it('become --<kind>-<variant>-* variables in tokens.css, not Tailwind theme entries', () => {
    const css = buildCss(tokens, '');
    expect(css).toContain('--button-primary-background: var(--color-blue-600);');
    expect(css).toMatch(/--button-primary-hover-background: #1d4ed8;/);
    expect(buildTailwindTheme(tokens, '')).not.toContain('--button-primary');
  });

  it('use the same variant names in DESIGN.md', () => {
    const md = buildDesignMd(analysis, {
      createdAt: '2026-01-01T00:00:00.000Z',
      acquisition: 'playwright',
      viewports: [{ name: 'desktop', width: 1440, height: 900, isMobile: false }],
      limitations: STANDARD_LIMITATIONS,
      warnings: [],
    });
    expect(md).toMatch(/^ {2}button-primary:$/m);
    expect(md).toMatch(/^ {2}button-secondary:$/m);
    expect(md).toContain('- **`button.primary`:**');
    expect(md).toMatch(/^ {2}- `:hover` → `background-color: rgb\(29, 78, 216\)`/m);
    expect(md).toContain('`component.button.<variant>.*` in tokens.json');
  });

  it('leave rejected component tokens out of tokens.css', () => {
    const edited = structuredClone(tokens) as Record<string, any>;
    edited.component.button.primary.background.$extensions['design.mimic'].status = 'rejected';
    expect(buildCss(edited, '')).not.toContain('--button-primary-background:');
  });
});
