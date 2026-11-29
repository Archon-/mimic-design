import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOOL_VERSION } from '../../src/version.ts';
import { describe, expect, it } from 'vitest';
import { checkSkill, parseFrontMatter } from '../../scripts/check-skill.ts';
import { validateTokens } from '../../src/schemas/dtcg.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const skillDir = join(repoRoot, 'skills', 'mimic-design');

describe('Agent Skill package', () => {
  it('passes the Agent Skills specification checks', () => {
    const result = checkSkill(skillDir, repoRoot);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.stats.lines).toBeLessThan(500);
  });

  it('parses front matter', async () => {
    const parsed = parseFrontMatter(await readFile(join(skillDir, 'SKILL.md'), 'utf8'));
    expect(parsed?.data.name).toBe('mimic-design');
    expect(parsed?.data.metadata).toMatchObject({ version: TOOL_VERSION });
  });

  it('detects spec violations', async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'mimic-skill-'));
    const copy = join(tmp, 'mimic-design');
    try {
      await cp(skillDir, copy, { recursive: true, filter: (s) => !s.includes('node_modules') });
      const md = await readFile(join(copy, 'SKILL.md'), 'utf8');
      await writeFile(
        join(copy, 'SKILL.md'),
        md
          .replace('name: mimic-design', 'name: Mimic--Design')
          .replace('(references/colors.md)', '(references/missing.md)'),
      );
      const errors = checkSkill(copy, repoRoot).errors.join('\n');
      expect(errors).toMatch(/name must be/);
      expect(errors).toMatch(/missing file: references\/missing\.md/);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it('ships a valid DTCG token template', async () => {
    const template = JSON.parse(
      await readFile(join(skillDir, 'assets', 'tokens.template.json'), 'utf8'),
    ) as unknown;
    expect(validateTokens(template)).toEqual([]);
  });
});
