import { readdir, readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { buildAnalysis, choosePrimaryViewport } from './analyzers/analyze.ts';
import { brandFromRaster, findLogo } from './analyzers/brand.ts';
import type { BrandColor } from './analyzers/semantics.ts';
import { acquire, type AcquireOptions } from './browser/acquire.ts';
import type { Limits, Viewport } from './config.ts';
import { buildCss } from './exporters/css.ts';
import { buildDesignMd } from './exporters/design-md.ts';
import { buildTokens } from './exporters/dtcg.ts';
import { buildSummary } from './exporters/summary.ts';
import type { Analysis } from './schemas/analysis.ts';
import { ManifestSchema, STANDARD_LIMITATIONS, type Manifest } from './schemas/manifest.ts';
import type { RawCapture } from './schemas/raw.ts';
import { prepareOutDir, relPath } from './utils/fs.ts';
import { decodePng } from './utils/png.ts';
import { SCHEMA_VERSION, TOOL_NAME, TOOL_VERSION } from './version.ts';

export interface ArtifactResult {
  outDir: string;
  analysis: Analysis;
  manifest: Manifest;
  designMd: string;
  summary: string;
}

const EXTRACTION_METHODS = [
  'computed-style sampling (deduplicated, element cap)',
  'stylesheet inspection (custom properties, media queries, @font-face, state rules)',
  'OKLab colour clustering (ΔE < 0.02)',
  'frequency-ranked spacing, radius, shadow and motion scales',
  'heuristic semantic role inference with confidence',
];

const GITIGNORE = `# Created by Mimic Design. Raw captures and screenshots of third-party sites stay local.
raw/
screenshots/
`;

/**
 * Brand colour from the logo area of the first page's light screenshot at the primary viewport.
 * Best effort: without a screenshot, an image logo or a decodable PNG, the analysis falls back to
 * a coloured text wordmark (or no brand colour). Only the colour is kept.
 */
async function logoBrand(
  outDir: string,
  raw: RawCapture,
  viewport: string,
  screenshots: Manifest['screenshots'],
): Promise<BrandColor | undefined> {
  const logo = findLogo(raw, viewport);
  if (logo?.kind !== 'image') return undefined;
  const shot = screenshots.find(
    (s) => s.page === 0 && s.viewport === viewport && s.colorScheme === 'light',
  );
  if (!shot) return undefined;
  try {
    const raster = decodePng(await readFile(join(outDir, shot.path)), shot.path);
    return brandFromRaster(raster, logo) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Layer 2 + 4: write all artifacts for a raw capture into `outDir` (already prepared). */
export async function writeArtifacts(input: {
  outDir: string;
  raw: RawCapture;
  viewports: Viewport[];
  limits: Partial<Limits>;
  screenshots: Manifest['screenshots'];
  primaryViewport?: string;
}): Promise<ArtifactResult> {
  const { outDir, raw } = input;
  const createdAt = raw.createdAt;
  await mkdir(join(outDir, 'raw'), { recursive: true });
  await writeFile(join(outDir, 'raw', 'capture.json'), JSON.stringify(raw));

  const primaryViewport = choosePrimaryViewport(raw, input.primaryViewport);
  const analysis = buildAnalysis(raw, {
    primaryViewport,
    brand: await logoBrand(outDir, raw, primaryViewport, input.screenshots),
  });
  const tokens = buildTokens(analysis, createdAt);
  const css = buildCss(tokens, `Reference: ${analysis.reference.urls.join(', ')}.`);

  const colorSchemes = [...new Set(raw.pages.flatMap((p) => p.captures.map((c) => c.colorScheme)))];
  const warnings = analysis.warnings;
  const baseManifest = {
    schemaVersion: SCHEMA_VERSION,
    tool: { name: TOOL_NAME, version: TOOL_VERSION },
    createdAt,
    acquisition: raw.acquisition,
    reference: {
      urls: raw.pages.map((p) => ({
        requested: p.requestedUrl,
        final: p.finalUrl,
        status: p.status,
      })),
    },
    viewports: input.viewports,
    colorSchemes,
    primaryViewport: analysis.reference.primaryViewport,
    methods: EXTRACTION_METHODS,
    limits: Object.fromEntries(
      Object.entries(input.limits).filter(([, v]) => typeof v === 'number'),
    ) as Record<string, number>,
    screenshots: input.screenshots,
    warnings,
    limitations: STANDARD_LIMITATIONS,
  };
  const designMd = buildDesignMd(analysis, baseManifest);

  await writeFile(join(outDir, 'analysis.json'), `${JSON.stringify(analysis, null, 2)}\n`);
  await writeFile(join(outDir, 'tokens.json'), `${JSON.stringify(tokens, null, 2)}\n`);
  await writeFile(join(outDir, 'tokens.css'), css);
  await writeFile(join(outDir, 'DESIGN.md'), designMd);
  await writeFile(join(outDir, '.gitignore'), GITIGNORE);

  const kinds: [string, Manifest['artifacts'][number]['kind']][] = [
    ['analysis.json', 'analysis'],
    ['tokens.json', 'tokens'],
    ['tokens.css', 'css'],
    ['DESIGN.md', 'design-md'],
    ['raw/capture.json', 'raw'],
    ['.gitignore', 'gitignore'],
  ];
  const artifacts: Manifest['artifacts'] = [];
  for (const [path, kind] of kinds)
    artifacts.push({ path, kind, bytes: (await stat(join(outDir, path))).size });
  for (const s of input.screenshots) {
    const size = await stat(join(outDir, s.path)).then(
      (x) => x.size,
      () => null,
    );
    if (size !== null) artifacts.push({ path: s.path, kind: 'screenshot', bytes: size });
  }
  const manifest = ManifestSchema.parse({
    ...baseManifest,
    artifacts: [{ path: 'manifest.json', kind: 'manifest', bytes: 0 }, ...artifacts],
  });
  // The manifest lists its own size; iterate until the serialised length is stable.
  const self = manifest.artifacts[0];
  let manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
  for (let i = 0; i < 3 && self && self.bytes !== Buffer.byteLength(manifestJson); i++) {
    self.bytes = Buffer.byteLength(manifestJson);
    manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
  }
  await writeFile(join(outDir, 'manifest.json'), manifestJson);

  return {
    outDir,
    analysis,
    manifest,
    designMd,
    summary: buildSummary(analysis, manifest, outDir, designMd),
  };
}

export interface RunAnalysisOptions extends Omit<AcquireOptions, 'screenshotDir'> {
  outDir: string;
  force: boolean;
}

/** Full pipeline: acquisition → extraction → artifacts. */
export async function runAnalysis(options: RunAnalysisOptions): Promise<ArtifactResult> {
  await prepareOutDir(options.outDir, options.force);
  const { raw, screenshots } = await acquire({
    ...options,
    screenshotDir: options.screenshotMode === 'none' ? null : join(options.outDir, 'screenshots'),
  });
  return writeArtifacts({
    outDir: options.outDir,
    raw,
    viewports: options.viewports,
    limits: options.limits,
    screenshots: screenshots.map((s) => ({
      path: s.path,
      page: s.page,
      viewport: s.viewport,
      colorScheme: s.colorScheme,
    })),
  });
}

/** Screenshots already present in `<outDir>/screenshots` (e.g. saved by an MCP browser). */
export async function discoverScreenshots(outDir: string): Promise<Manifest['screenshots']> {
  const dir = join(outDir, 'screenshots');
  const files = await readdir(dir).catch(() => [] as string[]);
  return files
    .filter((f) => /^[a-z0-9-]+\.(png|jpe?g|webp)$/.test(f))
    .sort()
    .map((f) => {
      const m = /^(?:page-(\d+)-)?([a-z0-9-]+?)(-dark)?\.(?:png|jpe?g|webp)$/.exec(f);
      return {
        path: relPath(outDir, join(dir, f)),
        page: m?.[1] ? Number(m[1]) - 1 : 0,
        viewport: m?.[2] ?? f,
        colorScheme: m?.[3] ? ('dark' as const) : ('light' as const),
      };
    });
}
