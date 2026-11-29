import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { MimicError } from '../errors.ts';
import { buildSummary } from '../exporters/summary.ts';
import { auditImplementation, formatAudit } from '../operations/audit.ts';
import {
  BlendSelectionSchema,
  blendAnalyses,
  formatProvenance,
  resolveAssignments,
} from '../operations/blend.ts';
import { compareAnalyses, compareScreenshots, formatCompare } from '../operations/compare.ts';
import { writeDerivedArtifacts } from '../operations/derived.ts';
import { analyzeScreenshots } from '../operations/screenshots.ts';
import { loadAnalysis, loadSystem } from '../operations/system.ts';
import type { Manifest } from '../schemas/manifest.ts';
import { prepareOutDir, resolveOutDir } from '../utils/fs.ts';
import { decodePng } from '../utils/png.ts';
import { HELP, type Print } from './commands.ts';
import { COMMON_OPTIONS, parse } from './args.ts';

function number(
  value: string | undefined,
  name: string,
  min: number,
  max: number,
): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max)
    throw new MimicError('INVALID_ARGUMENT', `--${name} must be a number from ${min} to ${max}.`);
  return n;
}

// ---------------------------------------------------------------------------------------------
// compare
// ---------------------------------------------------------------------------------------------

export async function compareCommand(argv: string[], print: Print): Promise<number> {
  const { values, positionals } = parse(argv, {
    json: COMMON_OPTIONS.json,
    help: COMMON_OPTIONS.help,
    'no-screenshots': { type: 'boolean', default: false },
    min: { type: 'string' },
  });
  if (values.help) {
    print(HELP.compare);
    return 0;
  }
  if (positionals.length !== 2) {
    throw new MimicError(
      'INVALID_ARGUMENT',
      'compare needs a reference directory and an implementation directory.',
      HELP.compare,
    );
  }
  const min = number(values.min, 'min', 0, 1);
  const [refInput = '', implInput = ''] = positionals;
  const [ref, impl] = await Promise.all([loadAnalysis(refInput), loadAnalysis(implInput)]);
  const report = compareAnalyses(ref.analysis, impl.analysis, {
    reference: refInput,
    implementation: implInput,
  });
  if (!values['no-screenshots']) {
    report.screenshots = await compareScreenshots(ref.dir, impl.dir);
  }
  print(values.json ? JSON.stringify(report, null, 2) : formatCompare(report));
  return min !== undefined && report.overall < min ? 1 : 0;
}

// ---------------------------------------------------------------------------------------------
// audit
// ---------------------------------------------------------------------------------------------

export async function auditCommand(argv: string[], print: Print): Promise<number> {
  const { values, positionals } = parse(argv, {
    json: COMMON_OPTIONS.json,
    help: COMMON_OPTIONS.help,
    against: { type: 'string' },
    strict: { type: 'boolean', default: false },
    'color-tolerance': { type: 'string' },
    'px-tolerance': { type: 'string' },
    'max-findings': { type: 'string' },
  });
  if (values.help) {
    print(HELP.audit);
    return 0;
  }
  if (positionals.length !== 1 || !values.against) {
    throw new MimicError(
      'INVALID_ARGUMENT',
      'audit needs an implementation directory and --against <design system>.',
      HELP.audit,
    );
  }
  const implInput = positionals[0] ?? '';
  const [impl, system] = await Promise.all([loadAnalysis(implInput), loadSystem(values.against)]);
  const tolerances = {
    colorTolerance: number(values['color-tolerance'], 'color-tolerance', 0, 0.5),
    pxTolerance: number(values['px-tolerance'], 'px-tolerance', 0, 16),
    maxFindings: number(values['max-findings'], 'max-findings', 1, 100),
  };
  const report = auditImplementation(
    impl.analysis,
    system,
    Object.fromEntries(Object.entries(tolerances).filter(([, v]) => v !== undefined)),
  );
  print(values.json ? JSON.stringify(report, null, 2) : formatAudit(report, implInput));
  // Count every off-system value, not only the findings kept for display.
  return values.strict && report.categories.some((c) => c.offSystem > 0) ? 1 : 0;
}

// ---------------------------------------------------------------------------------------------
// blend
// ---------------------------------------------------------------------------------------------

export async function blendCommand(argv: string[], print: Print): Promise<number> {
  const { values, positionals } = parse(argv, {
    ...COMMON_OPTIONS,
    out: { type: 'string', short: 'o', default: '.mimic-blend' },
    force: { type: 'boolean', default: false },
  });
  if (values.help) {
    print(HELP.blend);
    return 0;
  }
  if (positionals.length !== 1) {
    throw new MimicError('INVALID_ARGUMENT', 'blend needs one selection file.', HELP.blend);
  }
  const selectionPath = resolve(positionals[0] ?? '');
  if (!existsSync(selectionPath))
    throw new MimicError('ARTIFACT_MISSING', `${positionals[0] ?? ''} does not exist.`);
  let json: unknown;
  try {
    json = JSON.parse(await readFile(selectionPath, 'utf8')) as unknown;
  } catch {
    throw new MimicError('ARTIFACT_INVALID', 'The selection file is not valid JSON.');
  }
  const parsed = BlendSelectionSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new MimicError(
      'ARTIFACT_INVALID',
      `Invalid selection file at ${issue?.path.join('.') ?? ''}: ${issue?.message ?? ''}.`,
      HELP.blend,
    );
  }
  const selection = parsed.data;
  const assignments = resolveAssignments(selection);
  const base = dirname(selectionPath);
  const analyses = Object.fromEntries(
    await Promise.all(
      Object.entries(selection.sources).map(
        async ([alias, path]) =>
          [alias, (await loadAnalysis(resolve(base, path))).analysis] as const,
      ),
    ),
  );
  const { analysis, provenance } = blendAnalyses(analyses, assignments);

  const outDir = resolveOutDir(values.out);
  await prepareOutDir(outDir, values.force);
  const name = selection.name ?? 'Blended design language';
  const manifest = await writeDerivedArtifacts({
    outDir,
    analysis,
    acquisition: 'blend',
    methods: [
      'sections of existing analyses combined by an explicit selection; nothing re-measured',
    ],
    viewports: [],
    screenshots: [],
    limitations: [
      'A blend combines measurements from different references. They were not tested together.',
    ],
    designMd: (md) => {
      // Function replacers: the name and URLs are user-controlled and must stay literal.
      const description = `Blend of ${Object.keys(selection.sources).length} references by Mimic Design. Semantic roles are inferred; review before use.`;
      return `${md
        .replace(/^name: .*$/m, () => `name: ${JSON.stringify(name)}`)
        .replace(/^description: .*$/m, () => `description: ${JSON.stringify(description)}`)
        .replace(/^# Design System: .*$/m, () => `# Design System: ${name}`)
        .replace(/^> Reference: .*$/m, () => `> Blend of: ${analysis.reference.urls.join(', ')}.`)
        .trimEnd()}\n\n${formatProvenance(provenance)}`;
    },
  });
  await writeFile(
    join(outDir, 'blend.json'),
    `${JSON.stringify({ name, createdAt: manifest.createdAt, provenance }, null, 2)}\n`,
  );
  const designMd = await readFile(join(outDir, 'DESIGN.md'), 'utf8');
  print(
    values.json
      ? JSON.stringify({ outDir, provenance, manifest }, null, 2)
      : buildSummary(analysis, manifest, outDir, designMd),
  );
  return 0;
}

// ---------------------------------------------------------------------------------------------
// screenshots (analysis without a browser)
// ---------------------------------------------------------------------------------------------

export async function screenshotsCommand(argv: string[], print: Print): Promise<number> {
  const { values, positionals } = parse(argv, {
    ...COMMON_OPTIONS,
    force: { type: 'boolean', default: false },
  });
  if (values.help) {
    print(HELP.screenshots);
    return 0;
  }
  if (positionals.length === 0 || positionals.length > 8) {
    throw new MimicError(
      'INVALID_ARGUMENT',
      'screenshots needs 1 to 8 PNG files.',
      HELP.screenshots,
    );
  }
  const inputs = await Promise.all(
    positionals.map(async (file) => {
      const path = resolve(file);
      if (!existsSync(path)) throw new MimicError('ARTIFACT_MISSING', `${file} does not exist.`);
      const buffer = await readFile(path);
      return { name: basename(file), path, raster: decodePng(buffer, basename(file)) };
    }),
  );
  const analysis = analyzeScreenshots(inputs);
  const outDir = resolveOutDir(values.out);
  await prepareOutDir(outDir, values.force);

  // Keep the screenshots next to the artifacts so DESIGN.md can point at them.
  await mkdir(join(outDir, 'screenshots'), { recursive: true });
  const seen = new Map<string, number>();
  const shots: Manifest['screenshots'] = [];
  for (const [index, input] of inputs.entries()) {
    const viewport = analysis.responsive.viewports[index]?.name ?? `w${input.raster.width}`;
    const n = (seen.get(viewport) ?? 0) + 1;
    seen.set(viewport, n);
    const file = n === 1 ? `${viewport}.png` : `page-${n}-${viewport}.png`;
    await copyFile(input.path, join(outDir, 'screenshots', file));
    shots.push({ path: `screenshots/${file}`, page: n - 1, viewport, colorScheme: 'light' });
  }
  const manifest = await writeDerivedArtifacts({
    outDir,
    analysis,
    acquisition: 'screenshots',
    methods: ['dominant-colour quantisation of screenshot pixels (visual estimate)'],
    viewports: analysis.responsive.viewports.map((v) => ({
      name: v.name,
      width: v.width,
      height: v.height,
      isMobile: v.width < 600,
    })),
    screenshots: shots,
    limitations: [
      'No browser was used: only colours are estimated, from pixels. Every value is visually estimated.',
    ],
    tokens: (tree) => {
      markEstimated(tree);
    },
  });
  const designMd = await readFile(join(outDir, 'DESIGN.md'), 'utf8');
  print(
    values.json
      ? JSON.stringify({ outDir, manifest }, null, 2)
      : buildSummary(analysis, manifest, outDir, designMd),
  );
  return 0;
}

/** Mark every token as a visual estimate: status `inferred`, confidence capped at 0.4. */
function markEstimated(node: Record<string, unknown>): void {
  for (const [key, child] of Object.entries(node)) {
    if (key.startsWith('$') && key !== '$extensions') continue;
    if (typeof child !== 'object' || child === null || Array.isArray(child)) continue;
    const obj = child as Record<string, unknown>;
    if ('$value' in obj) {
      const extensions = (obj.$extensions ?? {}) as Record<string, Record<string, unknown>>;
      const mimic = extensions['design.mimic'] ?? {};
      const confidence = typeof mimic.confidence === 'number' ? mimic.confidence : 1;
      const notes = Array.isArray(mimic.notes) ? (mimic.notes as unknown[]) : [];
      obj.$extensions = {
        ...extensions,
        'design.mimic': {
          ...mimic,
          status: 'inferred',
          confidence: Math.min(confidence, 0.4),
          sources: ['screenshot'],
          notes: [...notes, 'visually estimated from screenshots'],
        },
      };
    } else if (key !== '$extensions') {
      markEstimated(obj);
    }
  }
}
