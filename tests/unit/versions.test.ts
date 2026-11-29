import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLAYWRIGHT_VERSION } from '../../src/browser/playwright.ts';
import { TOOL_VERSION } from '../../src/version.ts';

const json = (path: string) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as Record<string, any>;

describe('pinned versions stay in sync', () => {
  const root = json('../../package.json');
  const skillRuntime = json('../../skills/mimic-design/scripts/package.json');

  it('tool version matches package.json', () => {
    expect(TOOL_VERSION).toBe(root.version);
  });

  it('Playwright is pinned exactly and identically for the repo and the skill runtime', () => {
    expect(root.dependencies.playwright).toBe(PLAYWRIGHT_VERSION);
    expect(skillRuntime.dependencies.playwright).toBe(PLAYWRIGHT_VERSION);
  });

  it('no dependency uses a version range', () => {
    const all = {
      ...root.dependencies,
      ...root.devDependencies,
      ...skillRuntime.dependencies,
    } as Record<string, string>;
    for (const [name, version] of Object.entries(all)) {
      expect(version, name).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });
});
