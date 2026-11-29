import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DESIGN_SECTIONS, pendingInterpretations } from './exporters/design-md.ts';
import { AnalysisSchema } from './schemas/analysis.ts';
import { validateTokens } from './schemas/dtcg.ts';
import { ManifestSchema } from './schemas/manifest.ts';

export interface ValidationReport {
  errors: string[];
  warnings: string[];
  checked: string[];
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8')) as unknown;
}

/** Structural checks for a DESIGN.md (design.md front matter + Mimic section layout). */
export function checkDesignMd(
  markdown: string,
  report: ValidationReport,
  label = 'DESIGN.md',
): void {
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(markdown);
  if (!fm) {
    report.errors.push(`${label}: missing YAML front matter (design.md format).`);
  } else {
    const yaml = fm[1] ?? '';
    if (!/^name:\s*\S/m.test(yaml)) report.errors.push(`${label}: front matter has no "name".`);
    if (!/^colors:\s*$/m.test(yaml))
      report.errors.push(`${label}: front matter has no "colors" map.`);
    else if (!/^ {2}primary:\s*\S/m.test(yaml))
      report.errors.push(`${label}: "colors" must define "primary".`);
    const topKeys = [...yaml.matchAll(/^([A-Za-z][\w-]*):/gm)].map((m) => m[1]);
    const dup = topKeys.find((k, i) => topKeys.indexOf(k) !== i);
    if (dup) report.errors.push(`${label}: duplicate top-level key "${dup}".`);
  }
  const headings = [...markdown.matchAll(/^## (.+)$/gm)].map((m) => (m[1] ?? '').trim());
  const dupHeading = headings.find((h, i) => headings.indexOf(h) !== i);
  if (dupHeading) report.errors.push(`${label}: duplicate section "## ${dupHeading}".`);
  let last = -1;
  for (const section of DESIGN_SECTIONS) {
    const idx = headings.indexOf(section);
    if (idx === -1) {
      report.warnings.push(`${label}: section "## ${section}" is missing.`);
      continue;
    }
    if (idx < last) report.warnings.push(`${label}: section "## ${section}" is out of order.`);
    last = Math.max(last, idx);
  }
  const pending = pendingInterpretations(markdown);
  if (pending.length > 0) {
    report.warnings.push(
      `${label}: draft — ${pending.length} interpretation block(s) still need the agent: ${pending.join(', ')}.`,
    );
  }
}

/** Validate every artifact in an output directory. */
export async function validateArtifacts(dir: string): Promise<ValidationReport> {
  const report: ValidationReport = { errors: [], warnings: [], checked: [] };
  const check = async (file: string, fn: (path: string) => Promise<void>): Promise<void> => {
    const path = join(dir, file);
    if (!existsSync(path)) {
      report.errors.push(`${file}: missing.`);
      return;
    }
    try {
      await fn(path);
      report.checked.push(file);
    } catch (error) {
      report.errors.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  await check('manifest.json', async (path) => {
    const result = ManifestSchema.safeParse(await readJson(path));
    if (!result.success) {
      const i = result.error.issues[0];
      throw new Error(`schema violation at ${i?.path.join('.') ?? ''}: ${i?.message ?? ''}`);
    }
    for (const a of result.data.artifacts) {
      if (!existsSync(join(dir, a.path)))
        report.errors.push(`manifest.json lists ${a.path}, which does not exist.`);
    }
  });
  await check('analysis.json', async (path) => {
    const result = AnalysisSchema.safeParse(await readJson(path));
    if (!result.success) {
      const i = result.error.issues[0];
      throw new Error(`schema violation at ${i?.path.join('.') ?? ''}: ${i?.message ?? ''}`);
    }
  });
  await check('tokens.json', async (path) => {
    const issues = validateTokens(await readJson(path));
    for (const i of issues.slice(0, 20)) report.errors.push(`tokens.json ${i.path}: ${i.message}`);
    if (issues.length > 20) report.errors.push(`tokens.json: ${issues.length - 20} more issue(s).`);
  });
  await check('tokens.css', async (path) => {
    const css = await readFile(path, 'utf8');
    if (!/:root\s*\{/.test(css)) throw new Error('no :root block');
  });
  await check('DESIGN.md', async (path) => {
    checkDesignMd(await readFile(path, 'utf8'), report);
  });
  return report;
}
