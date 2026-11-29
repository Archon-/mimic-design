import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAnalysis } from '../../src/analyzers/analyze.ts';
import { acquire, type AcquireOptions } from '../../src/browser/acquire.ts';
import { parseColor, rgbToOklch } from '../../src/utils/color.ts';
import { DEFAULT_LIMITS, VIEWPORT_PRESETS } from '../../src/config.ts';
import { startFixtureServer, type FixtureServer } from '../helpers/server.ts';

let server: FixtureServer;
let tmp: string;

beforeAll(async () => {
  server = await startFixtureServer();
  tmp = await mkdtemp(join(tmpdir(), 'mimic-dark-class-'));
});
afterAll(async () => {
  await server.close();
  await rm(tmp, { recursive: true, force: true });
});

const options = (path: string, darkMode: AcquireOptions['darkMode']): AcquireOptions => ({
  urls: [server.url(path)],
  viewports: [VIEWPORT_PRESETS.desktop!],
  screenshotMode: 'viewport',
  screenshotDir: join(tmp, `${path.replace(/\W+/g, '-')}-${darkMode}`),
  limits: DEFAULT_LIMITS,
  allowPrivate: false,
  darkMode,
});

describe('--dark class', () => {
  it('reports a class-based dark theme from its declarations by default', async () => {
    const { raw } = await acquire(options('/class-theme/', 'auto'));
    const analysis = buildAnalysis(raw);
    expect(analysis.themes.darkMode).toBe('class');
    expect(analysis.themes.schemes.find((s) => s.scheme === 'dark')?.source).toBe('declared');
    expect(raw.pages[0]?.captures.map((c) => c.colorScheme)).toEqual(['light']);
  });

  it('renders the declared theme when asked, and says it was toggled by class', async () => {
    const { raw, screenshots } = await acquire(options('/class-theme/', 'class'));
    const captures = raw.pages[0]?.captures ?? [];
    expect(captures.map((c) => `${c.colorScheme}/${c.themeTrigger ?? 'media'}`)).toEqual([
      'light/media',
      'dark/class',
    ]);
    expect(screenshots.some((s) => s.colorScheme === 'dark')).toBe(true);
    const analysis = buildAnalysis(raw);
    expect(analysis.themes.darkMode).toBe('class');
    const dark = analysis.themes.schemes.find((s) => s.scheme === 'dark');
    expect(dark?.source).toBe('rendered');
    const light = analysis.themes.schemes.find((s) => s.scheme === 'light');
    expect(dark?.background).toBeTruthy();
    expect(dark?.background).not.toBe(light?.background);
    const bg = parseColor(dark?.background ?? '');
    expect(bg && rgbToOklch(bg).l).toBeLessThan(0.4);
  });

  it('renders a theme declared with plain selectors that keeps the page background', async () => {
    const { raw } = await acquire(options('/class-roles/', 'class'));
    const captures = raw.pages[0]?.captures ?? [];
    expect(captures[0]?.data.stylesheets.classDarkRules).toBeGreaterThan(0);
    expect(captures.map((c) => c.themeTrigger ?? 'media')).toEqual(['media', 'class']);
    const analysis = buildAnalysis(raw);
    const dark = analysis.themes.schemes.find((s) => s.scheme === 'dark');
    expect(analysis.themes.darkMode).toBe('class');
    expect(dark?.source).toBe('rendered');
    expect(dark?.primary).not.toBe(analysis.themes.schemes[0]?.primary);
  });

  it('warns instead of guessing when no class-based theme is declared', async () => {
    const { raw } = await acquire(options('/basic/', 'class'));
    expect(raw.pages[0]?.captures).toHaveLength(1);
    expect(raw.warnings.join(' ')).toMatch(/No class-based dark theme/);
  });
});
