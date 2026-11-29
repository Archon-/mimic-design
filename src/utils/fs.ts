import { existsSync, statSync } from 'node:fs';
import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, parse, relative, resolve, sep } from 'node:path';
import { MimicError } from '../errors.ts';

/** Entries Mimic owns inside an output directory. Anything else makes the directory "foreign". */
export const OWNED_ENTRIES = new Set([
  'manifest.json',
  'analysis.json',
  'tokens.json',
  'tokens.css',
  'DESIGN.md',
  'blend.json',
  'raw',
  'screenshots',
  '.gitignore',
]);

/**
 * Resolve and sanity-check an output directory. Refuses filesystem roots, the home directory
 * itself, and locations inside `.git` or `node_modules`.
 */
export function resolveOutDir(input: string, cwd = process.cwd()): string {
  if (input.trim() === '')
    throw new MimicError('OUTPUT_UNSAFE', 'Output directory must not be empty.');
  const dir = resolve(cwd, input);
  if (dir === parse(dir).root) {
    throw new MimicError('OUTPUT_UNSAFE', `Refusing to write into the filesystem root (${dir}).`);
  }
  if (dir === resolve(homedir())) {
    throw new MimicError(
      'OUTPUT_UNSAFE',
      'Refusing to write directly into the home directory.',
      'Use a subdirectory such as ./.mimic.',
    );
  }
  const parts = dir.split(sep);
  if (parts.includes('.git') || parts.includes('node_modules')) {
    throw new MimicError(
      'OUTPUT_UNSAFE',
      `Refusing to write inside .git or node_modules (${dir}).`,
    );
  }
  if (existsSync(dir) && !statSync(dir).isDirectory()) {
    throw new MimicError('OUTPUT_UNSAFE', `${dir} exists and is not a directory.`);
  }
  return dir;
}

/**
 * Prepare an output directory. A previous analysis (manifest.json present) or foreign files are
 * only overwritten with `force`. Directories containing nothing but Mimic-owned entries
 * (e.g. screenshots saved by an MCP browser before `ingest`) are accepted.
 */
export async function prepareOutDir(dir: string, force: boolean): Promise<void> {
  if (!existsSync(dir)) {
    await mkdir(dir, { recursive: true });
    return;
  }
  const entries = await readdir(dir);
  if (entries.length === 0 || force) return;
  if (entries.includes('manifest.json')) {
    throw new MimicError(
      'OUTPUT_EXISTS',
      `${dir} already contains an analysis.`,
      'Reuse it with `inspect`/`export`, choose another --out, or pass --force to replace it.',
    );
  }
  const foreign = entries.filter((e) => !OWNED_ENTRIES.has(e));
  if (foreign.length > 0) {
    throw new MimicError(
      'OUTPUT_UNSAFE',
      `${dir} is not empty and was not created by Mimic Design (found: ${foreign.slice(0, 3).join(', ')}).`,
      'Choose an empty or new --out directory, or pass --force.',
    );
  }
}

/** Write a file unless it exists (then require `force`). Creates parent directories. */
export async function writeGuarded(
  path: string,
  content: string | Buffer,
  force: boolean,
): Promise<void> {
  if (existsSync(path) && !force) {
    throw new MimicError(
      'OUTPUT_EXISTS',
      `${path} already exists.`,
      'Mimic Design never overwrites an existing file without explicit authorization. Pass --force after confirming with the user.',
    );
  }
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

export async function copyGuarded(from: string, to: string, force: boolean): Promise<void> {
  if (existsSync(to) && !force) {
    throw new MimicError(
      'OUTPUT_EXISTS',
      `${to} already exists.`,
      'Mimic Design never overwrites an existing file without explicit authorization. Pass --force after confirming with the user.',
    );
  }
  await mkdir(dirname(to), { recursive: true });
  await copyFile(from, to);
}

/** Path relative to `base` using forward slashes (for manifests). */
export function relPath(base: string, path: string): string {
  const r = isAbsolute(path) ? relative(base, path) : path;
  return r.split(sep).join('/');
}
