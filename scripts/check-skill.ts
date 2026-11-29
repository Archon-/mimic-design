/**
 * Validates skills/mimic-design against the Agent Skills specification (agentskills.io) and the
 * project's distribution rules. Usage: node scripts/check-skill.ts
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface SkillCheck {
  errors: string[];
  warnings: string[];
  stats: { lines: number; approxTokens: number; descriptionLength: number };
}

/** Minimal YAML front matter reader for the flat structure SKILL.md uses (scalars + one map). */
export function parseFrontMatter(
  markdown: string,
): { data: Record<string, string | Record<string, string>>; body: string } | null {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(markdown);
  if (!m) return null;
  const data: Record<string, string | Record<string, string>> = {};
  let currentMap: Record<string, string> | null = null;
  const unquote = (v: string): string => {
    const t = v.trim();
    if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))
      return t.slice(1, -1);
    return t;
  };
  for (const line of (m[1] ?? '').split('\n')) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    const nested = /^ {2}([\w.-]+):\s*(.*)$/.exec(line);
    if (nested && currentMap) {
      currentMap[nested[1] ?? ''] = unquote(nested[2] ?? '');
      continue;
    }
    const top = /^([\w-]+):\s*(.*)$/.exec(line);
    if (!top) throw new Error(`unsupported front matter line: ${line}`);
    const [, key = '', value = ''] = top;
    if (value.trim() === '') {
      currentMap = {};
      data[key] = currentMap;
    } else {
      currentMap = null;
      data[key] = unquote(value);
    }
  }
  return { data, body: m[2] ?? '' };
}

export function checkSkill(skillDir: string, repoRoot: string): SkillCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const skillMd = join(skillDir, 'SKILL.md');
  if (!existsSync(skillMd))
    return {
      errors: ['SKILL.md missing'],
      warnings,
      stats: { lines: 0, approxTokens: 0, descriptionLength: 0 },
    };
  const text = readFileSync(skillMd, 'utf8');
  const parsed = parseFrontMatter(text);
  if (!parsed)
    return {
      errors: ['SKILL.md has no YAML front matter'],
      warnings,
      stats: { lines: 0, approxTokens: 0, descriptionLength: 0 },
    };
  const { data, body } = parsed;

  const allowed = new Set([
    'name',
    'description',
    'license',
    'compatibility',
    'metadata',
    'allowed-tools',
  ]);
  for (const key of Object.keys(data))
    if (!allowed.has(key)) errors.push(`unknown front matter field "${key}"`);

  const name = data.name;
  if (typeof name !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64) {
    errors.push(
      'name must be 1–64 chars of a-z, 0-9 and single hyphens, not starting/ending with a hyphen',
    );
  } else if (name !== basename(skillDir)) {
    errors.push(`name "${name}" must match the directory name "${basename(skillDir)}"`);
  }
  const description = typeof data.description === 'string' ? data.description : '';
  if (description.length < 1 || description.length > 1024)
    errors.push(`description must be 1–1024 chars (is ${description.length})`);
  if (!/\buse when\b/i.test(description))
    warnings.push('description should say when to use the skill');
  const compatibility = data.compatibility;
  if (
    compatibility !== undefined &&
    (typeof compatibility !== 'string' || compatibility.length > 500)
  ) {
    errors.push('compatibility must be a string of at most 500 chars');
  }
  const metadata = data.metadata;
  if (metadata !== undefined && typeof metadata === 'string')
    errors.push('metadata must be a map of strings');

  const lines = text.split('\n').length;
  const approxTokens = Math.round(body.length / 4);
  if (lines >= 500) errors.push(`SKILL.md has ${lines} lines; keep it under 500`);
  if (approxTokens > 5000)
    errors.push(`SKILL.md body is ~${approxTokens} tokens; keep it under 5000`);

  // Every relative link must resolve inside the skill directory, one level deep.
  const linkRe = /\]\((?!https?:|#|mailto:)([^)#\s]+)(?:#[^)]*)?\)/g;
  const checkLinks = (file: string, source: string): void => {
    for (const m of source.matchAll(linkRe)) {
      const target = resolve(dirname(file), m[1] ?? '');
      const rel = relative(skillDir, target);
      if (rel.startsWith('..'))
        errors.push(`${relative(skillDir, file)} links outside the skill: ${m[1] ?? ''}`);
      else if (!existsSync(target))
        errors.push(`${relative(skillDir, file)} links to a missing file: ${m[1] ?? ''}`);
    }
  };
  checkLinks(skillMd, text);
  const refsDir = join(skillDir, 'references');
  for (const f of existsSync(refsDir) ? readdirSync(refsDir) : []) {
    const path = join(refsDir, f);
    const source = readFileSync(path, 'utf8');
    checkLinks(path, source);
    if (/\]\((?!https?:)[^)]*references\//.test(source))
      warnings.push(`references/${f} links to another reference (keep references one level deep)`);
    if (!text.includes(`references/${f}`))
      warnings.push(`references/${f} is not referenced from SKILL.md`);
  }

  for (const f of [
    'LICENSE',
    'scripts/mimic.mjs',
    'scripts/collector.js',
    'scripts/package.json',
    'scripts/package-lock.json',
    'assets/DESIGN.template.md',
    'assets/tokens.template.json',
  ]) {
    if (!existsSync(join(skillDir, f))) errors.push(`missing ${f}`);
  }
  if (existsSync(join(skillDir, 'scripts', 'node_modules')))
    warnings.push('scripts/node_modules exists locally (it is git-ignored and not distributed)');

  const rootPkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as {
    version: string;
    dependencies: Record<string, string>;
  };
  const runtimePkg = JSON.parse(
    readFileSync(join(skillDir, 'scripts', 'package.json'), 'utf8'),
  ) as { dependencies: Record<string, string> };
  if (runtimePkg.dependencies.playwright !== rootPkg.dependencies.playwright) {
    errors.push(
      `scripts/package.json pins playwright ${runtimePkg.dependencies.playwright ?? '?'} but the repo uses ${rootPkg.dependencies.playwright ?? '?'}`,
    );
  }
  if (typeof metadata === 'object' && metadata.version !== rootPkg.version) {
    errors.push(
      `metadata.version ${metadata.version ?? '?'} differs from package.json ${rootPkg.version}`,
    );
  }
  if (
    readFileSync(join(skillDir, 'LICENSE'), 'utf8') !==
    readFileSync(join(repoRoot, 'LICENSE'), 'utf8')
  ) {
    errors.push('skills/mimic-design/LICENSE differs from the repository LICENSE');
  }
  return {
    errors,
    warnings,
    stats: { lines, approxTokens, descriptionLength: description.length },
  };
}

if (import.meta.main) {
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
  const skillDir = join(repoRoot, 'skills', 'mimic-design');
  const result = checkSkill(skillDir, repoRoot);
  try {
    execFileSync(process.execPath, [join(repoRoot, 'scripts', 'build-skill.ts'), '--check'], {
      stdio: 'pipe',
    });
  } catch (error) {
    const e = error as { stderr?: Buffer };
    result.errors.push(`skill bundle is stale: ${e.stderr?.toString().trim() ?? ''}`);
  }
  for (const w of result.warnings) console.warn(`warning: ${w}`);
  for (const e of result.errors) console.error(`error: ${e}`);
  console.log(
    `SKILL.md: ${result.stats.lines} lines, ~${result.stats.approxTokens} tokens, description ${result.stats.descriptionLength}/1024 chars. ${result.errors.length} error(s), ${result.warnings.length} warning(s).`,
  );
  process.exitCode = result.errors.length > 0 ? 1 : 0;
}
