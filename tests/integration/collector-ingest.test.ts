import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from '../../src/cli/main.ts';
import { CollectorResultSchema } from '../../src/schemas/raw.ts';
import { validateArtifacts } from '../../src/validate.ts';
import { startFixtureServer, type FixtureServer } from '../helpers/server.ts';

/**
 * Simulates the MCP fallback: the standalone scripts/collector.js is evaluated in a page the way
 * Playwright MCP (browser_evaluate) or Chrome DevTools MCP (evaluate_script) would run it, the
 * result is saved to a file, and `mimic.mjs ingest` turns it into artifacts.
 */
let server: FixtureServer;
let browser: Browser;
let tmp: string;
const collectorSource = await readFile(
  new URL('../../skills/mimic-design/scripts/collector.js', import.meta.url),
  'utf8',
);

beforeAll(async () => {
  server = await startFixtureServer();
  browser = await chromium.launch();
  tmp = await mkdtemp(join(tmpdir(), 'mimic-ingest-'));
});
afterAll(async () => {
  await browser.close();
  await server.close();
  await rm(tmp, { recursive: true, force: true });
});

async function collectAt(width: number, height: number, file: string): Promise<void> {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto(server.url('/basic/'));
  // MCP servers receive the function source as a string and call it with no arguments.
  const result: unknown = await page.evaluate(`(${collectorSource})()`);
  await page.close();
  // Some tools wrap results in prose or code fences; ingest tolerates that.
  await writeFile(file, `Result:\n\`\`\`json\n${JSON.stringify(result)}\n\`\`\``);
}

describe('standalone collector + ingest', () => {
  it('is a single self-contained arrow function', () => {
    expect(collectorSource.startsWith('() => {')).toBe(true);
    // No module imports or requires (CSS `@import` in the stylesheet parser is fine).
    expect(collectorSource).not.toMatch(/(?<!@)\bimport\b|\brequire\(/);
  });

  it('produces valid collector output in a plain page', async () => {
    const page = await browser.newPage();
    await page.goto(server.url('/basic/'));
    const result: unknown = await page.evaluate(`(${collectorSource})()`);
    await page.close();
    const parsed = CollectorResultSchema.safeParse(result);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.elements.length).toBeGreaterThan(20);
  });

  it('ingests desktop and mobile captures into validated artifacts', async () => {
    const desktop = join(tmp, 'desktop.json');
    const mobile = join(tmp, 'mobile.json');
    await collectAt(1440, 900, desktop);
    await collectAt(390, 844, mobile);
    const out = join(tmp, 'out');
    const printed: string[] = [];
    const code = await main(
      ['ingest', desktop, mobile, '--out', out, '--method', 'playwright-mcp'],
      (t) => printed.push(t),
      () => undefined,
    );
    expect(code).toBe(0);
    expect(printed.join('\n')).toMatch(/method: playwright-mcp/);
    const report = await validateArtifacts(out);
    expect(report.errors).toEqual([]);
    const analysis = JSON.parse(await readFile(join(out, 'analysis.json'), 'utf8')) as {
      reference: { primaryViewport: string };
      spacing: { baseUnit: number };
    };
    expect(analysis.reference.primaryViewport).toBe('desktop');
    expect(analysis.spacing.baseUnit).toBe(8);
    const manifest = JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8')) as {
      acquisition: string;
      viewports: { name: string }[];
    };
    expect(manifest.acquisition).toBe('playwright-mcp');
    expect(manifest.viewports.map((v) => v.name).sort()).toEqual(['desktop', 'mobile']);
  });

  it('rejects files that are not collector output', async () => {
    const bad = join(tmp, 'bad.json');
    await writeFile(bad, JSON.stringify({ hello: 'world' }));
    const errors: string[] = [];
    const code = await main(
      ['ingest', bad, '--out', join(tmp, 'bad-out')],
      () => undefined,
      (t) => errors.push(t),
    );
    expect(code).toBe(1);
    expect(errors.join('\n')).toMatch(/ARTIFACT_INVALID/);
  });
});
