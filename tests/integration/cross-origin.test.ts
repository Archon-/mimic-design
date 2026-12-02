import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAnalysis } from '../../src/analyzers/analyze.ts';
import { acquire, type AcquireResult } from '../../src/browser/acquire.ts';
import { DEFAULT_LIMITS, VIEWPORT_PRESETS } from '../../src/config.ts';
import { runAnalysis } from '../../src/pipeline.ts';
import { startFixtureServer, type FixtureServer } from '../helpers/server.ts';

let server: FixtureServer;
let tmp: string;
let result: AcquireResult;

beforeAll(async () => {
  server = await startFixtureServer();
  tmp = await mkdtemp(join(tmpdir(), 'mimic-xo-'));
  result = await acquire({
    urls: [server.url('/cross-origin/')],
    viewports: [VIEWPORT_PRESETS.desktop!],
    screenshotMode: 'none',
    screenshotDir: null,
    limits: DEFAULT_LIMITS,
    allowPrivate: false,
    darkMode: 'auto',
  });
});
afterAll(async () => {
  await server.close();
  await rm(tmp, { recursive: true, force: true });
});

describe('cross-origin stylesheets', () => {
  it('parses the downloaded sheet instead of reporting it unreadable', () => {
    const data = result.raw.pages[0]!.captures[0]!.data;
    expect(data.stylesheets.recovered).toBe(1);
    expect(data.stylesheets.inaccessible).toBe(0);
    expect(result.raw.warnings.join('\n')).not.toMatch(/could not be read/);
  });

  it('recovers custom properties, breakpoints and state rules from it', () => {
    const data = result.raw.pages[0]!.captures[0]!.data;
    const primary = data.customProperties.find(
      (p) => p.name === '--xo-primary' && p.scope === 'root',
    );
    expect(primary?.color).toBe('rgb(194, 65, 12)');
    expect(data.customProperties.some((p) => p.scope === 'media-dark')).toBe(true);
    expect(data.breakpoints).toContainEqual({ px: 900, kind: 'min', count: 1 });
    const hover = data.stateRules.find((r) => r.state === 'hover' && r.kinds.includes('button'));
    expect(hover?.declarations['background-color']).toBe('rgb(154, 52, 18)');
  });

  it('renders the dark scheme the recovered sheet declares', () => {
    expect(result.raw.pages[0]!.captures.map((c) => c.colorScheme)).toEqual(['light', 'dark']);
  });

  it('keeps stylesheet URLs and text out of the capture', () => {
    const serialized = JSON.stringify(result.raw);
    expect(serialized).not.toContain('theme.css');
    expect(serialized).not.toContain('localhost');
    expect(serialized).not.toContain('Served from a different origin');
  });

  it('reports the recovered sheet in the analysis stats', () => {
    const analysis = buildAnalysis(result.raw);
    expect(analysis.stats.stylesheetsRecovered).toBe(1);
    expect(analysis.stats.stylesheetsInaccessible).toBe(0);
  });
});

describe('--probe-states', () => {
  let probed: AcquireResult;
  beforeAll(async () => {
    probed = await acquire({
      urls: [server.url('/cross-origin/')],
      viewports: [VIEWPORT_PRESETS.mobile!, VIEWPORT_PRESETS.desktop!],
      screenshotMode: 'none',
      screenshotDir: null,
      limits: DEFAULT_LIMITS,
      allowPrivate: false,
      darkMode: 'auto',
      probeStates: true,
    });
  });

  const rules = () =>
    probed.raw.pages[0]!.captures.find(
      (c) => c.viewport.name === 'desktop' && c.colorScheme === 'light',
    )!.data.stateRules.filter((r) => r.source === 'probed');

  it('measures hover, focus-visible and active styles as rendered', () => {
    const buttonHover = rules().filter((r) => r.state === 'hover' && r.kinds[0] === 'button');
    expect(buttonHover.map((r) => r.declarations['background-color']).sort()).toEqual([
      'rgb(154, 52, 18)',
      'rgb(255, 237, 213)',
    ]);
    const focus = rules().find((r) => r.state === 'focus-visible' && r.kinds[0] === 'button');
    expect(focus?.declarations).toMatchObject({
      'outline-style': 'solid',
      'outline-color': 'rgb(253, 186, 116)',
      'outline-width': '3px',
      'outline-offset': '2px',
    });
    const link = rules().find((r) => r.state === 'hover' && r.kinds[0] === 'link');
    expect(link?.declarations).toBeDefined();
    const input = rules().find((r) => r.state === 'focus-visible' && r.kinds[0] === 'input');
    expect(input?.declarations['border-color']).toBe('rgb(194, 65, 12)');
  });

  it('probes the primary viewport only', () => {
    const mobile = probed.raw.pages[0]!.captures.find((c) => c.viewport.name === 'mobile')!;
    expect(mobile.data.stateRules.some((r) => r.source === 'probed')).toBe(false);
  });

  it('dispatches no interaction events to the page', () => {
    // The tripwire would set the background to red before the dark capture.
    const dark = probed.raw.pages[0]!.captures.find((c) => c.colorScheme === 'dark')!;
    const body = dark.data.elements.find((e) => e.t === 'body') ?? dark.data.elements[0]!;
    expect(dark.data.styles[body.s]?.['background-color'] ?? body.bg).toBe('rgb(28, 25, 23)');
  });

  it('feeds probed states into the component analysis', () => {
    const analysis = buildAnalysis(probed.raw);
    const button = analysis.components.find((c) => c.kind === 'button');
    expect(button?.states.some((s) => s.state === 'hover')).toBe(true);
    expect(button?.states.some((s) => s.state === 'focus-visible')).toBe(true);
  });

  it('is off by default', () => {
    expect(
      result.raw.pages[0]!.captures.every((c) =>
        c.data.stateRules.every((r) => r.source !== 'probed'),
      ),
    ).toBe(true);
  });
});

describe('brand colour from the logo area', () => {
  it('samples the logo colour from the screenshot and keeps nothing else of the logo', async () => {
    const outDir = join(tmp, 'brand');
    const { analysis } = await runAnalysis({
      urls: [server.url('/cross-origin/')],
      outDir,
      viewports: [VIEWPORT_PRESETS.desktop!],
      screenshotMode: 'viewport',
      darkMode: 'never',
      limits: DEFAULT_LIMITS,
      allowPrivate: false,
      force: false,
    });
    const brand = analysis.inferences.find((i) => i.token === 'color.semantic.brand');
    expect(brand?.rationale).toMatch(/logo area of the screenshot/);
    const hex = /^\{color\.palette\.([^}]+)\}$/.exec(brand?.value ?? '')?.[1];
    expect(hex ? analysis.colors.palette.find((p) => p.name === hex)?.hex : brand?.value).toBe(
      '#7c3aed',
    );
    const written = await readFile(join(outDir, 'analysis.json'), 'utf8');
    expect(written).not.toMatch(/aria-label|Logo/);
  });
});
