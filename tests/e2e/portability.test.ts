import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '../helpers/server.ts';

/**
 * Verifies the skill works when installed on its own, outside the repository: the skill folder
 * is copied to a temporary location (as the Skills CLI does), Playwright is provided next to the
 * scripts (as `npm ci --prefix <skill>/scripts` does), and the CLI runs from an unrelated cwd.
 */
const run = promisify(execFile);
const SKILL = fileURLToPath(new URL('../../skills/mimic-design', import.meta.url));
const REPO_PLAYWRIGHT = fileURLToPath(new URL('../../node_modules/playwright', import.meta.url));

let server: FixtureServer;
let root: string;
let installed: string;
let project: string;

beforeAll(async () => {
  server = await startFixtureServer();
  root = await realpath(await mkdtemp(join(tmpdir(), 'mimic-portable-')));
  installed = join(root, 'agent-home', '.claude', 'skills', 'mimic-design');
  project = join(root, 'some-project');
  await mkdir(project, { recursive: true });
  await cp(SKILL, installed, { recursive: true, filter: (src) => !src.includes('node_modules') });
  await mkdir(join(installed, 'scripts', 'node_modules'), { recursive: true });
  await symlink(
    await realpath(REPO_PLAYWRIGHT),
    join(installed, 'scripts', 'node_modules', 'playwright'),
    'dir',
  );
});
afterAll(async () => {
  await server.close();
  await rm(root, { recursive: true, force: true });
});

const cli = (args: string[]) =>
  run(process.execPath, [join(installed, 'scripts', 'mimic.mjs'), ...args], {
    cwd: project,
    timeout: 120_000,
  });

describe('skill portability', () => {
  it('ships only files that live inside the skill directory', async () => {
    const files = await readdir(installed, { recursive: true });
    expect(files).toEqual(
      expect.arrayContaining([
        'SKILL.md',
        'scripts/mimic.mjs',
        'scripts/collector.js',
        'scripts/package.json',
        'scripts/package-lock.json',
      ]),
    );
    const skillMd = await readFile(join(installed, 'SKILL.md'), 'utf8');
    for (const link of skillMd.matchAll(/\]\((?!https?:)([^)#]+)(#[^)]*)?\)/g)) {
      expect(files, `SKILL.md links to ${link[1]}`).toContain(link[1]);
    }
  });

  it('bundle imports nothing but Node built-ins and playwright', async () => {
    const bundle = await readFile(join(installed, 'scripts', 'mimic.mjs'), 'utf8');
    const specifiers = [
      ...bundle.matchAll(/^\s*import\s+(?:[\w*{}\s,]+\s+from\s+)?["']([^"']+)["']/gm),
      ...bundle.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g),
      ...bundle.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g),
    ].map((m) => m[1] ?? '');
    const builtins = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);
    const foreign = specifiers.filter(
      (s) => !builtins.has(s) && s !== 'playwright' && !s.startsWith('playwright/'),
    );
    expect(foreign).toEqual([]);
    expect(bundle).not.toMatch(/\.\.\/src\//);
  });

  it('runs doctor from an unrelated working directory', async () => {
    const { stdout } = await cli(['doctor', '--json']);
    const report = JSON.parse(stdout) as {
      playwright: { installed: boolean; source: string; chromium: boolean };
      skillDir: string;
    };
    expect(report.playwright).toMatchObject({ installed: true, source: 'script', chromium: true });
    expect(report.skillDir).toBe(installed);
  });

  it('analyzes and validates without the repository', async () => {
    await cli(['analyze', server.url('/dark/'), '--viewports', 'desktop', '--out', '.mimic', '-q']);
    const { stdout } = await cli(['validate', '--out', '.mimic']);
    expect(stdout).toMatch(/0 error\(s\)/);
    const manifest = JSON.parse(
      await readFile(join(project, '.mimic', 'manifest.json'), 'utf8'),
    ) as { colorSchemes: string[] };
    expect(manifest.colorSchemes).toEqual(['light', 'dark']);
  });
});
