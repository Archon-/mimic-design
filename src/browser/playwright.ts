import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type * as Playwright from 'playwright';
import { MimicError } from '../errors.ts';

export type PlaywrightModule = typeof Playwright;

/** Exact Playwright version the skill runtime pins (skills/mimic-design/scripts/package.json). */
export const PLAYWRIGHT_VERSION = '1.65.1';

export interface PlaywrightLocation {
  module: PlaywrightModule;
  /** How it was resolved: next to the running script, or from the working directory. */
  source: 'script' | 'cwd';
  version: string | null;
}

/** Directory of the running script (the skill's `scripts/` folder when bundled). */
export function scriptDir(): string {
  return dirname(fileURLToPath(import.meta.url));
}

/** Commands that install the pinned Playwright runtime next to the skill scripts. */
export function setupCommands(dir = scriptDir()): string[] {
  return [
    `npm ci --prefix "${dir}" --ignore-scripts --no-audit --no-fund`,
    `node "${join(dir, 'node_modules', 'playwright', 'cli.js')}" install chromium`,
  ];
}

function readVersion(require: NodeJS.Require, specifier: string): string | null {
  try {
    const pkg = require(`${specifier}/package.json`) as { version?: unknown };
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

/**
 * Resolve Playwright without a hard dependency:
 * 1. normal resolution from the script location (skill `scripts/node_modules`, then parents),
 * 2. resolution from the current working directory (the user's project),
 * 3. otherwise throw `PLAYWRIGHT_MISSING` with setup instructions.
 */
export async function loadPlaywright(): Promise<PlaywrightLocation> {
  const attempts: { source: 'script' | 'cwd'; base: string }[] = [
    { source: 'script', base: join(scriptDir(), 'noop.js') },
    { source: 'cwd', base: join(process.cwd(), 'noop.js') },
  ];
  for (const { source, base } of attempts) {
    const require = createRequire(base);
    let resolved: string;
    try {
      resolved = require.resolve('playwright');
    } catch {
      continue;
    }
    const module = (await import(pathToFileURL(resolved).href)) as Partial<PlaywrightModule> & {
      default?: PlaywrightModule;
    };
    const pw = module.chromium ? (module as PlaywrightModule) : module.default;
    if (pw) return { module: pw, source, version: readVersion(require, 'playwright') };
  }
  throw new MimicError(
    'PLAYWRIGHT_MISSING',
    'Playwright is not installed for Mimic Design.',
    `Install the pinned runtime (downloads Chromium, ~150 MB):\n  ${setupCommands().join('\n  ')}\nOr use a browser MCP server with scripts/collector.js (see references/browser-fallbacks.md).`,
  );
}

/** True when Chromium for the resolved Playwright version is installed. */
export function chromiumInstalled(pw: PlaywrightModule): boolean {
  try {
    return existsSync(pw.chromium.executablePath());
  } catch {
    return false;
  }
}
