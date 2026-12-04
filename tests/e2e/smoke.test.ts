import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { lint } from '@google/design.md/linter';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, TOOL_VERSION } from '../../src/version.ts';
import { startFixtureServer, type FixtureServer } from '../helpers/server.ts';

/** End-to-end smoke test of the distributed artifact: the bundled skill CLI. */
const run = promisify(execFile);
const CLI = fileURLToPath(new URL('../../skills/mimic-design/scripts/mimic.mjs', import.meta.url));

let server: FixtureServer;
let tmp: string;
let out: string;

async function cli(
  args: string[],
  cwd = tmp,
): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await run(process.execPath, [CLI, ...args], {
      cwd,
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

function pngSize(buffer: Buffer): { width: number; height: number } {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

beforeAll(async () => {
  server = await startFixtureServer();
  tmp = await mkdtemp(join(tmpdir(), 'mimic-e2e-'));
  out = join(tmp, '.mimic');
});
afterAll(async () => {
  await server.close();
  await rm(tmp, { recursive: true, force: true });
});

describe('mimic.mjs end to end', () => {
  it('analyzes a local fixture and writes every artifact', async () => {
    const r = await cli(['analyze', server.url('/basic/'), '--out', out]);
    expect(r.code, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/primary #2563eb/);
    expect(r.stdout.split('\n').length).toBeLessThan(50); // compact summary for the agent
    for (const f of [
      'manifest.json',
      'analysis.json',
      'tokens.json',
      'tokens.css',
      'DESIGN.md',
      '.gitignore',
      'raw/capture.json',
    ]) {
      expect((await stat(join(out, f))).size, f).toBeGreaterThan(0);
    }
    const sizes = {
      mobile: pngSize(await readFile(join(out, 'screenshots/mobile.png'))),
      tablet: pngSize(await readFile(join(out, 'screenshots/tablet.png'))),
      desktop: pngSize(await readFile(join(out, 'screenshots/desktop.png'))),
    };
    expect(sizes).toEqual({
      mobile: { width: 390, height: 844 },
      tablet: { width: 768, height: 1024 },
      desktop: { width: 1440, height: 900 },
    });
  });

  it('writes a manifest with provenance', async () => {
    const m = JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8')) as Record<string, any>;
    expect(m).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      tool: { name: 'mimic-design', version: TOOL_VERSION },
      acquisition: 'playwright',
      primaryViewport: 'desktop',
      colorSchemes: ['light'],
    });
    expect(m.reference.urls[0].final).toBe(server.url('/basic/'));
    expect(m.viewports.map((v: { name: string }) => v.name)).toEqual([
      'mobile',
      'tablet',
      'desktop',
    ]);
    expect(m.limits.maxElements).toBe(1500);
    expect(m.limitations.length).toBeGreaterThan(3);
    expect(m.artifacts.map((a: { kind: string }) => a.kind)).toEqual(
      expect.arrayContaining(['analysis', 'tokens', 'css', 'design-md', 'screenshot']),
    );
  });

  it('validates the output and the DESIGN.md passes the design.md linter', async () => {
    const r = await cli(['validate', '--out', out]);
    expect(r.code, r.stdout).toBe(0);
    expect(r.stdout).toMatch(/0 error\(s\)/);
    expect(r.stdout).toMatch(/draft/);
    const errors = lint(await readFile(join(out, 'DESIGN.md'), 'utf8')).findings.filter(
      (f) => f.severity === 'error',
    );
    expect(errors).toEqual([]);
  });

  it('inspects a single section', async () => {
    const r = await cli(['inspect', 'typography.roles', '--out', out]);
    expect(r.code).toBe(0);
    const roles = JSON.parse(r.stdout) as { role: string }[];
    expect(roles.map((x) => x.role)).toEqual(expect.arrayContaining(['h1', 'h2', 'body']));
    expect((await cli(['inspect', '--list', '--out', out])).stdout).toMatch(/colors \(/);
    expect((await cli(['inspect', 'nope', '--out', out])).code).toBe(2);
  });

  it('refuses to overwrite an existing analysis without --force', async () => {
    const r = await cli(['analyze', server.url('/basic/'), '--out', out, '--viewports', 'desktop']);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/OUTPUT_EXISTS/);
  });

  it('exports with explicit authorization only', async () => {
    const target = join(tmp, 'project', 'DESIGN.md');
    let r = await cli(['export', '--out', out, '--design-md', target]);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/still a draft/);

    r = await cli(['export', '--out', out, '--design-md', target, '--allow-draft']);
    expect(r.code, r.stderr).toBe(0);
    expect(await readFile(target, 'utf8')).toMatch(/^---\nversion: "alpha"/);

    await writeFile(target, '# My existing design system\n');
    r = await cli(['export', '--out', out, '--design-md', target, '--allow-draft']);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/never overwrites/);
    expect(await readFile(target, 'utf8')).toBe('# My existing design system\n');

    r = await cli(['export', '--out', out, '--design-md', target, '--allow-draft', '--force']);
    expect(r.code).toBe(0);
  });

  it('exports framework themes and never overwrites them without --force', async () => {
    const dir = join(tmp, 'themes');
    const args = [
      'export',
      '--out',
      out,
      '--tailwind',
      join(dir, 'theme.css'),
      '--shadcn',
      join(dir, 'shadcn.css'),
      '--tokens-studio',
      join(dir, 'studio.json'),
    ];
    let r = await cli(args);
    expect(r.code, r.stderr).toBe(0);
    expect(await readFile(join(dir, 'theme.css'), 'utf8')).toMatch(/@theme \{/);
    expect(await readFile(join(dir, 'shadcn.css'), 'utf8')).toMatch(/@theme inline \{/);
    const studio = JSON.parse(await readFile(join(dir, 'studio.json'), 'utf8')) as Record<
      string,
      any
    >;
    expect(studio.color.semantic.primary.$value).toBe('{color.palette.blue-600}');
    r = await cli(args);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/OUTPUT_EXISTS/);
  });

  it('writes per-component token sets', async () => {
    const tokens = JSON.parse(await readFile(join(out, 'tokens.json'), 'utf8')) as Record<
      string,
      any
    >;
    expect(tokens.component.button.primary.background.$value).toBe('{color.palette.blue-600}');
    const css = await readFile(join(out, 'tokens.css'), 'utf8');
    expect(css).toContain('--button-primary-background: var(--color-blue-600);');
  });

  it('regenerates tokens.css from an edited tokens.json', async () => {
    const tokensPath = join(out, 'tokens.json');
    const tokens = JSON.parse(await readFile(tokensPath, 'utf8')) as Record<string, any>;
    tokens.color.semantic.primary.$extensions['design.mimic'].status = 'approved';
    tokens.color.semantic.border.$extensions['design.mimic'].status = 'rejected';
    await writeFile(tokensPath, JSON.stringify(tokens, null, 2));
    const r = await cli(['export', '--out', out]);
    expect(r.code, r.stderr).toBe(0);
    const css = await readFile(join(out, 'tokens.css'), 'utf8');
    expect(css).toMatch(/--color-primary: var\(--color-blue-600\); \/\* approved \*\//);
    expect(css).not.toMatch(/--color-border:/);
  });

  it('reads cross-origin stylesheets and measures states with --probe-states', async () => {
    const dir = join(tmp, 'xo');
    const r = await cli([
      'analyze',
      server.url('/cross-origin/'),
      '--out',
      dir,
      '--viewports',
      'desktop',
      '--screenshots',
      'none',
      '--probe-states',
    ]);
    expect(r.code, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/cross-origin recovered 1\), unreadable 0/);
    const design = await readFile(join(dir, 'DESIGN.md'), 'utf8');
    expect(design).toMatch(/`:hover` _\(measured\)_ → `background-color: rgb\(154, 52, 18\)`/);
    const raw = await readFile(join(dir, 'raw/capture.json'), 'utf8');
    expect(raw).not.toContain('theme.css');
  });

  it('prints actionable errors for bad input', async () => {
    const r = await cli(['analyze', 'file:///etc/passwd', '--out', join(tmp, 'x')]);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/error \[INVALID_URL\]/);
    expect(r.stderr).toMatch(/hint:/);
    expect((await cli(['frobnicate'])).code).toBe(2);
    expect((await cli(['analyze', '--max-elements', 'abc', 'http://x'])).code).toBe(2);
  });
});
