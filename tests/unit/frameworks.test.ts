import { compile } from 'tailwindcss';
import { describe, expect, it } from 'vitest';
import { buildAnalysis } from '../../src/analyzers/analyze.ts';
import {
  buildShadcnTheme,
  buildTailwindTheme,
  buildTokensStudio,
} from '../../src/exporters/frameworks.ts';
import { buildTokens } from '../../src/exporters/dtcg.ts';
import { fakeCapture, fakeRaw, samplePage } from '../helpers/capture.ts';

const analysis = buildAnalysis(fakeRaw([fakeCapture(samplePage())]));
const tokens = buildTokens(analysis, '2026-01-01T00:00:00.000Z') as Record<string, any>;

describe('Tailwind v4 theme', () => {
  const css = buildTailwindTheme(tokens, 'test');

  it('keeps only Tailwind namespaces inside @theme', () => {
    expect(css).toMatch(/@theme \{/);
    expect(css).toMatch(/--color-primary: var\(--color-/);
    expect(css).not.toMatch(/--border-|--duration-|--size-/);
  });

  it('compiles with Tailwind 4 and generates utilities for the tokens', async () => {
    const compiler = await compile(`${css}\n@tailwind utilities;`);
    const build = (c: string[]): string => compiler.build(c);
    const out = build(['bg-primary', 'text-foreground', 'rounded-md', 'p-md']);
    expect(out).toMatch(/\.bg-primary/);
    expect(out).toMatch(/background-color: var\(--color-primary\)/);
    expect(out).toMatch(/\.text-foreground/);
    expect(out).toMatch(/--color-primary: /);
  });

  it('leaves rejected tokens out', () => {
    const edited = structuredClone(tokens);
    edited.color.semantic.primary.$extensions['design.mimic'].status = 'rejected';
    expect(buildTailwindTheme(edited, 'test')).not.toMatch(/--color-primary:/);
  });
});

describe('shadcn/ui theme', () => {
  const css = buildShadcnTheme(tokens, 'test');

  it('writes the shadcn variables in OKLCH and maps them with @theme inline', () => {
    expect(css).toMatch(/:root \{/);
    for (const v of [
      'background',
      'foreground',
      'primary',
      'border',
      'ring',
      'muted',
      'destructive',
    ])
      expect(css).toMatch(new RegExp(`--${v}: oklch\\(`));
    expect(css).toMatch(/@theme inline \{/);
    expect(css).toMatch(/--color-primary: var\(--primary\);/);
    expect(css).toMatch(/@custom-variant dark/);
  });

  it('labels roles that were not measured', () => {
    expect(css).toMatch(/--destructive: .*shadcn default, not measured/);
    expect(css).toMatch(/--popover: .*derived/);
    expect(css).not.toMatch(/--primary: .*derived/);
  });

  it('compiles with Tailwind 4', async () => {
    const compiler = await compile(`${css}\n@tailwind utilities;`);
    const build = (c: string[]): string => compiler.build(c);
    expect(build(['bg-background', 'text-primary', 'border-border'])).toMatch(
      /background-color: var\(--background\)/,
    );
  });

  it('emits a .dark block only when the analysis measured dark colours', () => {
    const noDark = structuredClone(tokens);
    delete noDark.color.dark;
    expect(buildShadcnTheme(noDark, 'test')).not.toMatch(/\.dark \{/);
  });

  it('always pairs primary with a foreground, derived when none was measured', () => {
    const edited = structuredClone(tokens);
    delete edited.color.semantic['primary-foreground'];
    const out = buildShadcnTheme(edited, 'test');
    expect(out).toMatch(/--primary-foreground: oklch\(1 0 0\); \/\* derived \*\//);
    expect(out).toContain('--color-primary-foreground: var(--primary-foreground);');
  });

  it('writes the body font stack itself, not a variable only tokens.css defines', () => {
    const font = /--font-sans: ([^;]+);/.exec(css)?.[1];
    expect(font).toBeDefined();
    expect(font).not.toMatch(/var\(/);
    expect(font).toMatch(/sans-serif|Inter|system-ui/);
  });

  it('refuses to invent a theme without background and foreground', () => {
    const bare = structuredClone(tokens);
    delete bare.color.semantic.background;
    expect(buildShadcnTheme(bare, 'test')).toMatch(/no theme was generated/);
  });
});

describe('Tokens Studio tokens', () => {
  const out = JSON.parse(buildTokensStudio(tokens)) as Record<string, any>;

  it('uses plain strings for colours and dimensions and keeps references', () => {
    expect(out.color.palette['blue-600'].$value).toBe('#2563eb');
    expect(out.color.semantic.primary.$value).toBe('{color.palette.blue-600}');
    expect(out.spacing.md.$value).toMatch(/^\d+(\.\d+)?px$/);
    expect(out.typography.h1.$value.fontSize).toMatch(/px$/);
  });

  it('drops Mimic metadata and rejected tokens', () => {
    expect(JSON.stringify(out)).not.toMatch(/design\.mimic/);
    const edited = structuredClone(tokens);
    edited.color.semantic.primary.$extensions['design.mimic'].status = 'rejected';
    expect(JSON.parse(buildTokensStudio(edited)).color.semantic.primary).toBeUndefined();
  });

  it('leaves out aliases, also nested ones, whose target is not exported', () => {
    const edited = structuredClone(tokens);
    edited.color.palette['blue-600'].$extensions['design.mimic'].status = 'rejected';
    const studio = JSON.parse(buildTokensStudio(edited)) as Record<string, any>;
    expect(studio.color.semantic.primary).toBeUndefined();
    const refs = [...JSON.stringify(studio).matchAll(/"\{([^{}"]+)\}"/g)].map((m) => m[1]!);
    expect(refs.length).toBeGreaterThan(0);
    const has = (path: string): boolean => {
      let node: unknown = studio;
      for (const k of path.split('.')) {
        node =
          typeof node === 'object' && node !== null
            ? (node as Record<string, unknown>)[k]
            : undefined;
      }
      return typeof node === 'object' && node !== null && '$value' in node;
    };
    for (const ref of refs) expect(has(ref), ref).toBe(true);
  });
});
