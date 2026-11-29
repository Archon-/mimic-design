import { mkdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildCss } from '../exporters/css.ts';
import { buildDesignMd } from '../exporters/design-md.ts';
import { buildTokens } from '../exporters/dtcg.ts';
import type { Analysis } from '../schemas/analysis.ts';
import { ManifestSchema, STANDARD_LIMITATIONS, type Manifest } from '../schemas/manifest.ts';
import { SCHEMA_VERSION, TOOL_NAME, TOOL_VERSION } from '../version.ts';

export interface DerivedOptions {
  outDir: string;
  analysis: Analysis;
  /** How the data was obtained; a new `acquisition` value for non-browser sources. */
  acquisition: Manifest['acquisition'];
  methods: string[];
  viewports: Manifest['viewports'];
  screenshots: Manifest['screenshots'];
  limitations: string[];
  /** Applied to the generated DESIGN.md before it is written (e.g. to relabel the title). */
  designMd?: (markdown: string) => string;
  /** Applied to the token tree before it is written. */
  tokens?: (tree: Record<string, unknown>) => void;
  now?: string;
}

const GITIGNORE = `# Created by Mimic Design. Screenshots of third-party sites stay local.
screenshots/
`;

/**
 * Write the usual artifacts for an analysis that did not come from a browser capture: a blend of
 * analyses or a screenshot-only estimate. There is no raw capture, so `export --regenerate`
 * does not apply to these directories.
 */
export async function writeDerivedArtifacts(options: DerivedOptions): Promise<Manifest> {
  const { outDir, analysis } = options;
  const createdAt = options.now ?? new Date().toISOString();
  await mkdir(outDir, { recursive: true });
  const tokens = buildTokens(analysis, createdAt);
  options.tokens?.(tokens);
  const css = buildCss(tokens, `Source: ${analysis.reference.urls.join(', ')}.`);
  const baseManifest = {
    schemaVersion: SCHEMA_VERSION,
    tool: { name: TOOL_NAME, version: TOOL_VERSION },
    createdAt,
    acquisition: options.acquisition,
    reference: {
      urls: analysis.reference.urls.map((u) => ({ requested: u, final: u, status: null })),
    },
    viewports: options.viewports,
    colorSchemes: ['light' as const],
    primaryViewport: analysis.reference.primaryViewport,
    methods: options.methods,
    limits: {},
    screenshots: options.screenshots,
    warnings: analysis.warnings,
    limitations: [...options.limitations, ...STANDARD_LIMITATIONS],
  };
  let designMd = buildDesignMd(analysis, baseManifest);
  if (options.designMd) designMd = options.designMd(designMd);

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
    ['.gitignore', 'gitignore'],
  ];
  const artifacts: Manifest['artifacts'] = [{ path: 'manifest.json', kind: 'manifest', bytes: 0 }];
  for (const [path, kind] of kinds)
    artifacts.push({ path, kind, bytes: (await stat(join(outDir, path))).size });
  const manifest = ManifestSchema.parse({ ...baseManifest, artifacts });
  const self = manifest.artifacts[0];
  let json = `${JSON.stringify(manifest, null, 2)}\n`;
  for (let i = 0; i < 3 && self && self.bytes !== Buffer.byteLength(json); i++) {
    self.bytes = Buffer.byteLength(json);
    json = `${JSON.stringify(manifest, null, 2)}\n`;
  }
  await writeFile(join(outDir, 'manifest.json'), json);
  return manifest;
}
