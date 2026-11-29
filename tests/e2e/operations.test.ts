import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { lint } from '@google/design.md/linter';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '../helpers/server.ts';

/** Phase 3 operations through the bundled CLI, on the local fixture sites. */
const run = promisify(execFile);
const CLI = fileURLToPath(new URL('../../skills/mimic-design/scripts/mimic.mjs', import.meta.url));

let server: FixtureServer;
let tmp: string;

async function cli(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await run(process.execPath, [CLI, ...args], {
      cwd: tmp,
      timeout: 120_000,
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const e = error as { code?: number; stdout?: string; stderr?: string };
    return {
      code: typeof e.code === 'number' ? e.code : 1,
      stdout: e.stdout ?? '',
      stderr: e.stderr ?? '',
    };
  }
}

async function expectValid(dir: string): Promise<void> {
  const result = await cli(['validate', '--out', dir]);
  expect(result.stdout + result.stderr).toMatch(/0 error\(s\)|ok:/);
  expect(result.code).toBe(0);
  const lintResult = lint(await readFile(join(dir, 'DESIGN.md'), 'utf8'));
  expect(lintResult.summary.errors).toBe(0);
}

beforeAll(async () => {
  server = await startFixtureServer();
  tmp = await mkdtemp(join(tmpdir(), 'mimic-ops-'));
  for (const name of ['basic', 'dark']) {
    const r = await cli(['analyze', server.url(`/${name}/`), '--out', name, '-q']);
    expect(r.code, r.stderr).toBe(0);
  }
}, 240_000);
afterAll(async () => {
  await server.close();
  await rm(tmp, { recursive: true, force: true });
});

describe('compare', () => {
  it('matches a site with itself and reports differences between two sites', async () => {
    const same = await cli(['compare', 'basic', 'basic', '--json']);
    expect(same.code).toBe(0);
    const selfReport = JSON.parse(same.stdout) as {
      overall: number;
      screenshots: { score: number }[];
    };
    expect(selfReport.overall).toBe(1);
    expect(selfReport.screenshots.length).toBeGreaterThanOrEqual(2);
    expect(selfReport.screenshots.every((s) => s.score === 1)).toBe(true);

    const diff = await cli(['compare', 'basic', 'dark', '--json']);
    const report = JSON.parse(diff.stdout) as {
      overall: number;
      sections: { section: string; score: number }[];
      screenshots: { score: number }[];
    };
    expect(report.overall).toBeLessThan(0.9);
    expect(report.sections.find((s) => s.section === 'colors')?.score).toBeLessThan(0.8);
    // The dark fixture's light capture is paired with basic's; dark-only shots have no partner.
    expect(report.screenshots.length).toBeGreaterThan(0);
    expect(report.screenshots.every((s) => s.score >= 0 && s.score <= 1)).toBe(true);
  });

  it('exits 1 below --min and prints readable text', async () => {
    const r = await cli(['compare', 'basic', 'dark', '--min', '0.99']);
    expect(r.code).toBe(1);
    expect(r.stdout).toMatch(/Overall match: \d+%/);
    expect(r.stdout).toMatch(/Differences:/);
  });
});

describe('audit', () => {
  it('passes an implementation against its own system', async () => {
    const r = await cli(['audit', 'basic', '--against', 'basic/analysis.json', '--strict']);
    expect(r.code, r.stdout).toBe(0);
    expect(r.stdout).toMatch(/System adherence: 100%/);
  });

  it('treats a directory as its defined tokens, so unpromoted type sizes count as off-system', async () => {
    const r = await cli(['audit', 'basic', '--against', 'basic', '--json']);
    const report = JSON.parse(r.stdout) as {
      system: { kind: string };
      findings: { category: string; severity: string }[];
    };
    expect(report.system.kind).toBe('tokens');
    expect(report.findings.every((f) => f.category === 'font-size')).toBe(true);
  });

  it('flags what the dark site uses that the basic design system does not define', async () => {
    const r = await cli(['audit', 'dark', '--against', 'basic', '--json']);
    const report = JSON.parse(r.stdout) as {
      adherence: number;
      findings: { category: string; severity: string }[];
    };
    expect(report.adherence).toBeLessThan(1);
    expect(report.findings.some((f) => f.category === 'color' && f.severity === 'warn')).toBe(true);
    const strict = await cli(['audit', 'dark', '--against', 'basic', '--strict']);
    expect(strict.code).toBe(1);
  });

  it('accepts a DESIGN.md as the system', async () => {
    const r = await cli(['audit', 'basic', '--against', 'basic/DESIGN.md', '--json']);
    expect(r.code, r.stderr).toBe(0);
    const report = JSON.parse(r.stdout) as { system: { kind: string }; adherence: number };
    expect(report.system.kind).toBe('design-md');
    expect(report.adherence).toBeGreaterThan(0.9);
  });
});

describe('blend', () => {
  it('combines colours of one site with the type of another and records provenance', async () => {
    await writeFile(
      join(tmp, 'selection.json'),
      JSON.stringify({
        name: 'Dark colours, basic type',
        sources: { dark: './dark', basic: './basic' },
        default: 'dark',
        use: { typography: 'basic', spacing: 'basic' },
      }),
    );
    const r = await cli(['blend', 'selection.json', '--out', 'blended']);
    expect(r.code, r.stderr).toBe(0);
    await expectValid(join(tmp, 'blended'));
    const provenance = JSON.parse(await readFile(join(tmp, 'blended', 'blend.json'), 'utf8')) as {
      provenance: { section: string; source: string }[];
    };
    expect(provenance.provenance.find((p) => p.section === 'typography')?.source).toBe('basic');
    expect(provenance.provenance.find((p) => p.section === 'colors')?.source).toBe('dark');
    const designMd = await readFile(join(tmp, 'blended', 'DESIGN.md'), 'utf8');
    expect(designMd).toMatch(/## Blend Provenance/);
    expect(designMd).toMatch(/name: "Dark colours, basic type"/);
    const dark = JSON.parse(await readFile(join(tmp, 'dark', 'analysis.json'), 'utf8')) as {
      colors: unknown;
    };
    const blended = JSON.parse(await readFile(join(tmp, 'blended', 'analysis.json'), 'utf8')) as {
      colors: unknown;
    };
    expect(blended.colors).toEqual(dark.colors);
  });

  it('keeps a name with replacement patterns literal', async () => {
    await writeFile(
      join(tmp, 'tricky.json'),
      JSON.stringify({
        name: 'Costs $& and $$ "quoted"',
        sources: { a: './basic', b: './dark' },
        default: 'a',
        use: { typography: 'b' },
      }),
    );
    const r = await cli(['blend', 'tricky.json', '--out', 'tricky']);
    expect(r.code, r.stderr).toBe(0);
    const md = await readFile(join(tmp, 'tricky', 'DESIGN.md'), 'utf8');
    expect(md).toContain('name: "Costs $& and $$ \\"quoted\\""');
    expect(md).toContain('# Design System: Costs $& and $$ "quoted"');
    await expectValid(join(tmp, 'tricky'));
  });

  it('rejects a selection that is not a blend', async () => {
    await writeFile(
      join(tmp, 'bad.json'),
      JSON.stringify({ sources: { a: './basic', b: './dark' }, default: 'a' }),
    );
    const r = await cli(['blend', 'bad.json', '--out', 'nope']);
    expect(r.code).toBe(2);
    expect(r.stderr).toMatch(/not a blend/);
  });
});

describe('screenshots', () => {
  it('estimates a colour system from screenshots, labelled as estimated', async () => {
    const shot = join(tmp, 'basic', 'screenshots', 'desktop.png');
    const r = await cli(['screenshots', shot, '--out', 'estimated']);
    expect(r.code, r.stderr).toBe(0);
    await expectValid(join(tmp, 'estimated'));
    const analysis = JSON.parse(
      await readFile(join(tmp, 'estimated', 'analysis.json'), 'utf8'),
    ) as {
      colors: { palette: { hex: string }[] };
      inferences: { token: string; value: string; confidence: number }[];
      warnings: string[];
    };
    expect(analysis.colors.palette[0]?.hex).toBe('#ffffff');
    expect(analysis.inferences.length).toBeGreaterThanOrEqual(2);
    expect(analysis.inferences.every((i) => i.confidence <= 0.4)).toBe(true);
    expect(analysis.warnings.join(' ')).toMatch(/visual estimates/);
    const tokens = await readFile(join(tmp, 'estimated', 'tokens.json'), 'utf8');
    expect(tokens).toMatch(/visually estimated from screenshots/);
    const manifest = JSON.parse(
      await readFile(join(tmp, 'estimated', 'manifest.json'), 'utf8'),
    ) as {
      acquisition: string;
    };
    expect(manifest.acquisition).toBe('screenshots');
  });

  it('fails clearly on a file that is not a PNG', async () => {
    await writeFile(join(tmp, 'fake.png'), 'plain text');
    const r = await cli(['screenshots', 'fake.png', '--out', 'bad-shot']);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/not a PNG/);
  });
});
