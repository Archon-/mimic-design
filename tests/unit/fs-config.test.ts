import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { analyzeArgs } from '../../src/cli/args.ts';
import { parseCollectorFile } from '../../src/cli/commands.ts';
import { parseViewport, parseViewports, primaryViewport } from '../../src/config.ts';
import { prepareOutDir, resolveOutDir, writeGuarded } from '../../src/utils/fs.ts';

describe('output paths', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'mimic-fs-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('refuses unsafe locations', async () => {
    expect(() => resolveOutDir('/')).toThrow(/filesystem root/);
    expect(() => resolveOutDir(homedir())).toThrow(/home directory/);
    expect(() => resolveOutDir('node_modules/x', dir)).toThrow(/node_modules/);
    expect(() => resolveOutDir('.git/mimic', dir)).toThrow(/\.git/);
    await writeFile(join(dir, 'file'), 'x');
    expect(() => resolveOutDir('file', dir)).toThrow(/not a directory/);
    expect(resolveOutDir('.mimic', dir)).toBe(join(dir, '.mimic'));
  });

  it('protects existing analyses and foreign directories', async () => {
    const out = join(dir, 'out');
    await prepareOutDir(out, false); // creates it
    await writeFile(join(out, 'manifest.json'), '{}');
    await expect(prepareOutDir(out, false)).rejects.toMatchObject({ code: 'OUTPUT_EXISTS' });
    await expect(prepareOutDir(out, true)).resolves.toBeUndefined();

    const foreign = join(dir, 'foreign');
    await mkdir(foreign);
    await writeFile(join(foreign, 'notes.txt'), 'mine');
    await expect(prepareOutDir(foreign, false)).rejects.toMatchObject({ code: 'OUTPUT_UNSAFE' });

    const mcp = join(dir, 'mcp');
    await mkdir(join(mcp, 'screenshots'), { recursive: true });
    await expect(prepareOutDir(mcp, false)).resolves.toBeUndefined(); // only Mimic-owned entries
  });

  it('never overwrites a file without force', async () => {
    const target = join(dir, 'DESIGN.md');
    await writeFile(target, 'original');
    await expect(writeGuarded(target, 'new', false)).rejects.toMatchObject({
      code: 'OUTPUT_EXISTS',
    });
    expect(await readFile(target, 'utf8')).toBe('original');
    await writeGuarded(target, 'new', true);
    expect(await readFile(target, 'utf8')).toBe('new');
  });
});

describe('configuration', () => {
  it('parses viewport presets and custom sizes', () => {
    expect(parseViewport('mobile')).toEqual({
      name: 'mobile',
      width: 390,
      height: 844,
      isMobile: true,
    });
    expect(parseViewport('wide:1920x1080')).toEqual({
      name: 'wide',
      width: 1920,
      height: 1080,
      isMobile: false,
    });
    expect(parseViewport('375x667')).toMatchObject({ name: 'w375', isMobile: true });
    expect(() => parseViewport('huge:9999x9999')).toThrow(/Invalid viewport/);
    expect(() => parseViewport('../../etc:100x100')).toThrow(/Invalid viewport/);
    expect(() => parseViewports(['mobile', 'mobile'])).toThrow(/Duplicate/);
    expect(primaryViewport(parseViewports(['mobile', 'tablet'])).name).toBe('tablet');
  });

  it('parses analyze arguments with limits', () => {
    const args = analyzeArgs([
      'https://example.com',
      '--viewports',
      'mobile,desktop',
      '--max-elements',
      '500',
      '--screenshots',
      'full',
    ]);
    expect(args.urls).toEqual(['https://example.com']);
    expect(args.viewports.map((v) => v.name)).toEqual(['mobile', 'desktop']);
    expect(args.limits.maxElements).toBe(500);
    expect(args.screenshotMode).toBe('full');
    expect(args.allowPrivate).toBe(false);
    expect(() => analyzeArgs(['x', '--max-elements', '5'])).toThrow(/Invalid limit/);
    expect(() => analyzeArgs(['x', '--screenshots', 'all'])).toThrow(/--screenshots/);
    expect(() => analyzeArgs(['x', '--unknown'])).toThrow(/Unknown option/);
  });

  it('reads collector output wrapped by MCP tools', () => {
    expect(parseCollectorFile('{"a":1}')).toEqual({ a: 1 });
    expect(parseCollectorFile('Result:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseCollectorFile('"{\\"a\\":1}"')).toEqual('{"a":1}');
    expect(() => parseCollectorFile('no json here')).toThrow(/does not contain JSON/);
  });
});
