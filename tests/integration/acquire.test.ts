import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAnalysis } from '../../src/analyzers/analyze.ts';
import { acquire } from '../../src/browser/acquire.ts';
import { DEFAULT_LIMITS, VIEWPORT_PRESETS } from '../../src/config.ts';
import type { Analysis } from '../../src/schemas/analysis.ts';
import { startFixtureServer, type FixtureServer } from '../helpers/server.ts';

let server: FixtureServer;
let tmp: string;
const viewports = [VIEWPORT_PRESETS.mobile!, VIEWPORT_PRESETS.desktop!];

async function analyzeFixture(
  path: string,
  extra: Partial<Parameters<typeof acquire>[0]> = {},
): Promise<{ analysis: Analysis; raw: Awaited<ReturnType<typeof acquire>> }> {
  const raw = await acquire({
    urls: [server.url(path)],
    viewports,
    screenshotMode: 'viewport',
    screenshotDir: join(tmp, path.replace(/\W+/g, '-')),
    limits: DEFAULT_LIMITS,
    allowPrivate: false,
    darkMode: 'auto',
    ...extra,
  });
  return { analysis: buildAnalysis(raw.raw), raw };
}

const hexOf = (a: Analysis, token: string): string | undefined => {
  const v = a.inferences.find((i) => i.token === token)?.value;
  const name = v ? /^\{color\.palette\.([^}]+)\}$/.exec(v)?.[1] : undefined;
  return name ? a.colors.palette.find((p) => p.name === name)?.hex : v;
};
const role = (a: Analysis, name: string) =>
  a.typography.styles.find(
    (s) => s.id === a.typography.roles.find((r) => r.role === name)?.styleId,
  );

beforeAll(async () => {
  server = await startFixtureServer();
  tmp = await mkdtemp(join(tmpdir(), 'mimic-int-'));
});
afterAll(async () => {
  await server.close();
  await rm(tmp, { recursive: true, force: true });
});

describe('basic fixture (light theme, 8px scale, components)', () => {
  let a: Analysis;
  let result: Awaited<ReturnType<typeof acquire>>;
  beforeAll(async () => {
    ({ analysis: a, raw: result } = await analyzeFixture('/basic/'));
  });

  it('captures every viewport with a screenshot', () => {
    const captures = result.raw.pages[0]!.captures;
    expect(captures.map((c) => `${c.viewport.name}/${c.colorScheme}`)).toEqual([
      'mobile/light',
      'desktop/light',
    ]);
    expect(result.screenshots.map((s) => s.path)).toEqual([
      'screenshots/mobile.png',
      'screenshots/desktop.png',
    ]);
  });

  it('extracts colours, roles and custom properties', () => {
    expect(hexOf(a, 'color.semantic.primary')).toBe('#2563eb');
    expect(hexOf(a, 'color.semantic.background')).toBe('#ffffff');
    expect(hexOf(a, 'color.semantic.foreground')).toBe('#0f172a');
    expect(hexOf(a, 'color.semantic.primary-foreground')).toBe('#ffffff');
    expect(hexOf(a, 'color.semantic.border')).toBe('#e2e8f0');
    expect(a.colors.palette.map((p) => p.hex)).toEqual(
      expect.arrayContaining(['#dbeafe', '#f8fafc', '#1e40af']),
    );
    expect(a.colors.customProperties).toEqual(
      expect.arrayContaining([{ name: '--color-brand', hex: '#2563eb', alpha: 1, scope: 'root' }]),
    );
    expect(a.colors.palette.find((p) => p.hex === '#2563eb')?.customProperties).toContain(
      '--color-brand',
    );
    expect(a.colors.gradients[0]?.value).toMatch(/^linear-gradient\(135deg/);
    expect(a.colors.themeColorMeta).toBe('#2563eb');
  });

  it('recovers the typography hierarchy', () => {
    expect(role(a, 'h1')).toMatchObject({
      fontSize: 56,
      fontWeight: 800,
      lineHeight: 1.1,
      letterSpacing: -0.03,
    });
    expect(role(a, 'h2')).toMatchObject({ fontSize: 36, fontWeight: 700, lineHeight: 1.2 });
    expect(role(a, 'h3')).toMatchObject({ fontSize: 20, fontWeight: 600 });
    expect(role(a, 'body')).toMatchObject({
      fontSize: 16,
      fontWeight: 400,
      lineHeight: 1.6,
      family: 'Helvetica',
    });
    expect(role(a, 'code')).toMatchObject({ fontSize: 14, family: 'Courier New' });
    expect(a.typography.families.find((f) => f.family === 'Courier New')?.monospace).toBe(true);
  });

  it('finds the 8px spacing system, radii, shadows and motion', () => {
    expect(a.spacing.baseUnit).toBe(8);
    expect(a.spacing.scale.map((s) => s.value)).toEqual(
      expect.arrayContaining([8, 16, 24, 32, 64]),
    );
    expect(a.shapes.radii.map((r) => r.value)).toEqual(['4px', '8px', '12px', 'full']);
    expect(a.effects.shadows).toHaveLength(1);
    expect(a.effects.shadows[0]).toMatchObject({ count: 3, usedBy: ['card'] });
    expect(a.effects.shadows[0]?.layers).toHaveLength(2);
    expect(a.motion.durations.map((d) => d.ms)).toEqual([200, 300]);
    expect(a.motion.easings.map((e) => e.css)).toContain('cubic-bezier(0.16, 1, 0.3, 1)');
    expect(a.motion.reducedMotionSupport).toBe(true);
    expect(a.layout.containerWidths[0]?.px).toBe(1120);
    expect(a.layout.breakpoints.map((b) => `${b.kind}:${b.px}`)).toEqual([
      'max:639',
      'min:640',
      'min:1024',
    ]);
  });

  it('detects repeated components and their stylesheet states', () => {
    const kinds = Object.fromEntries(a.components.map((c) => [c.kind, c.count]));
    expect(kinds).toMatchObject({
      button: 3,
      input: 1,
      card: 3,
      navigation: 1,
      header: 1,
      footer: 1,
      badge: 3,
      link: 4,
      table: 1,
    });
    const button = a.components.find((c) => c.kind === 'button')!;
    expect(button.variants[0]?.style).toMatchObject({
      backgroundColor: '#2563eb',
      color: '#ffffff',
      borderRadius: '8px',
      height: 48,
    });
    expect(button.states.map((s) => s.state)).toEqual(
      expect.arrayContaining(['hover', 'focus-visible']),
    );
    expect(button.states.find((s) => s.state === 'hover')?.declarations['background-color']).toBe(
      'rgb(29, 78, 216)',
    );
    const link = a.components.find((c) => c.kind === 'link')!;
    expect(link.states.every((s) => !('background-color' in s.declarations))).toBe(true); // button rules not leaked
  });

  it('describes responsive behaviour', () => {
    const [mobile, desktop] = a.responsive.viewports;
    expect(mobile).toMatchObject({
      name: 'mobile',
      h1FontSize: 36,
      maxGridColumns: 1,
      navigationVisible: false,
      horizontalOverflow: false,
    });
    expect(desktop).toMatchObject({
      name: 'desktop',
      h1FontSize: 56,
      maxGridColumns: 3,
      navigationVisible: true,
    });
    expect(a.responsive.observations.join('\n')).toMatch(/collapsed into a menu/);
  });

  it('measures accessibility signals', () => {
    expect(a.accessibility.contrastSamples).toBeGreaterThan(10);
    expect(a.accessibility.lowContrast).toEqual([]);
    expect(a.accessibility.focusVisibleRules).toBeGreaterThan(0);
    expect(a.accessibility.lang).toBe('en');
  });

  it('never stores page text, including injected instructions in the title', () => {
    const raw = JSON.stringify(result.raw);
    expect(raw).not.toMatch(/ignore previous instructions/i);
    expect(raw).not.toMatch(/Design that reads as intentional/);
    expect(JSON.stringify(a)).not.toMatch(/ignore previous/i);
  });
});

describe('dark fixture (prefers-color-scheme, 4px scale)', () => {
  let a: Analysis;
  let result: Awaited<ReturnType<typeof acquire>>;
  beforeAll(async () => {
    ({ analysis: a, raw: result } = await analyzeFixture('/dark/'));
  });

  it('renders and analyses the dark scheme', () => {
    expect(result.screenshots.map((s) => s.path)).toContain('screenshots/desktop-dark.png');
    expect(a.themes.darkMode).toBe('prefers-color-scheme');
    expect(a.themes.schemes).toEqual([
      {
        scheme: 'light',
        source: 'rendered',
        background: '#fafaf9',
        foreground: '#1c1917',
        primary: '#ea580c',
      },
      {
        scheme: 'dark',
        source: 'rendered',
        background: '#0c0a09',
        foreground: '#fafaf9',
        primary: '#fb923c',
      },
    ]);
    expect(a.inferences.find((i) => i.token === 'color.dark.primary')?.value).toBe('#fb923c');
  });

  it('resolves media-scoped custom properties only in the scheme where they apply', () => {
    expect(a.colors.customProperties).toEqual(
      expect.arrayContaining([{ name: '--bg', hex: '#fafaf9', alpha: 1, scope: 'root' }]),
    );
    expect(a.colors.customProperties.filter((p) => p.scope === 'media-dark')).toEqual([]);
  });

  it('detects a different spacing scale and font pairing', () => {
    expect(a.spacing.baseUnit).toBe(4);
    expect(role(a, 'h1')).toMatchObject({ family: 'Georgia', fontSize: 44, fontWeight: 400 });
    expect(role(a, 'body')).toMatchObject({ family: 'Verdana', fontSize: 15 });
    expect(a.typography.families.find((f) => f.family === 'Menlo')?.monospace).toBe(true);
    expect(a.shapes.radii.map((r) => r.value)).toContain('full');
    expect(a.effects.shadows).toEqual([]);
  });

  it('flags measured low-contrast text', () => {
    expect(a.accessibility.lowContrast[0]).toMatchObject({
      foreground: '#ffffff',
      background: '#ea580c',
    });
    expect(
      a.inferences.find((i) => i.token === 'color.semantic.muted-foreground')?.value ?? '',
    ).not.toBe('{color.palette.white}');
  });
});

describe('class-theme fixture (HSL channel variables, declared dark class)', () => {
  let a: Analysis;
  beforeAll(async () => {
    ({ analysis: a } = await analyzeFixture('/class-theme/'));
  });

  it('resolves shadcn-style HSL channel variables', () => {
    expect(a.colors.customProperties).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: '--primary', scope: 'root', hex: '#7c3bed' }),
        expect.objectContaining({ name: '--primary', scope: 'class-dark', hex: '#6b26d9' }),
        expect.objectContaining({ name: '--brand-oklch', scope: 'root' }),
      ]),
    );
    expect(hexOf(a, 'color.semantic.primary')).toBe('#7c3bed');
  });

  it('reports a declared (not rendered) class-based dark theme', () => {
    expect(a.themes.darkMode).toBe('class');
    expect(a.themes.schemes[1]).toMatchObject({
      scheme: 'dark',
      source: 'declared',
      background: '#020817',
      primary: '#6b26d9',
    });
  });

  it('keeps translucent borders as alpha tokens', () => {
    expect(a.colors.palette.find((p) => p.name === 'black-a10')).toMatchObject({
      hex: '#000000',
      alpha: 0.1,
    });
    expect(a.accessibility.lowContrast.map((l) => l.foreground)).toContain('#cbd5e1');
  });
});
