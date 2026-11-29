/**
 * Builds the self-contained skill runtime:
 *   skills/mimic-design/scripts/mimic.mjs    CLI bundle (src/ + zod), Playwright external
 *   skills/mimic-design/scripts/collector.js in-page collector for MCP browsers
 *
 * Usage: node scripts/build-skill.ts [--check]
 *   --check  build in memory and fail if the committed files are out of date.
 */
import { builtinModules } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, transform } from 'esbuild';
import { TOOL_VERSION } from '../src/version.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const scriptsDir = join(root, 'skills', 'mimic-design', 'scripts');
const check = process.argv.includes('--check');
const ALLOWED_EXTERNALS = new Set(['playwright', 'playwright-core']);

const header = (what: string): string =>
  `// GENERATED FILE — do not edit. Built from src/ by scripts/build-skill.ts (mimic-design ${TOOL_VERSION}).\n// ${what}\n`;

async function bundleCli(): Promise<string> {
  const result = await build({
    entryPoints: [join(root, 'src', 'cli', 'bin.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: [...ALLOWED_EXTERNALS],
    write: false,
    metafile: true,
    minify: false,
    keepNames: false,
    legalComments: 'none',
    charset: 'utf8',
    banner: {
      js: `#!/usr/bin/env node\n${header('Self-contained Mimic Design CLI. Runtime dependency: playwright (see package.json).')}`,
    },
  });
  // Refuse hidden runtime dependencies: only Node built-ins and Playwright may stay external.
  const builtins = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);
  for (const output of Object.values(result.metafile.outputs)) {
    for (const imp of output.imports) {
      if (!imp.external) continue;
      if (builtins.has(imp.path) || ALLOWED_EXTERNALS.has(imp.path)) continue;
      throw new Error(`Bundle imports a non-builtin external module: ${imp.path}`);
    }
  }
  const file = result.outputFiles[0];
  if (!file) throw new Error('esbuild produced no output');
  return file.text;
}

async function buildCollector(): Promise<string> {
  const source = await readFile(join(root, 'src', 'browser', 'collector.ts'), 'utf8');
  const { code } = await transform(source, {
    loader: 'ts',
    format: 'esm',
    target: 'es2022',
    legalComments: 'none',
    charset: 'utf8',
  });
  const body = code
    .replace(/^export\s*\{[^}]*\};?\s*$/m, '')
    .replace(/^export\s+function\s+collectPage/m, 'function collectPage')
    .trim();
  if (/^\s*import\s/m.test(body)) throw new Error('collector.ts must not import runtime code');
  if (!body.startsWith('function collectPage'))
    throw new Error('unexpected collector transform output');
  // A single arrow function expression, as expected by browser_evaluate / evaluate_script.
  return `() => {
  /* ${header('Mimic Design in-page collector. Returns design measurements as JSON; reads no text content, cookies, storage or form values. Run with Playwright MCP browser_evaluate or Chrome DevTools MCP evaluate_script, save the result to a file, then: node mimic.mjs ingest <file>.').replace(/\n/g, ' ').replace(/\*\//g, '')} */
${body
  .split('\n')
  .map((l) => (l === '' ? l : `  ${l}`))
  .join('\n')}
  return collectPage({});
}
`;
}

const outputs: [string, string][] = [
  [join(scriptsDir, 'mimic.mjs'), await bundleCli()],
  [join(scriptsDir, 'collector.js'), await buildCollector()],
];

let stale = 0;
for (const [path, content] of outputs) {
  if (check) {
    const current = await readFile(path, 'utf8').catch(() => '');
    if (current !== content) {
      console.error(`out of date: ${path}`);
      stale++;
    }
  } else {
    await writeFile(path, content, { mode: 0o755 });
    console.log(
      `wrote ${path.slice(root.length + 1)} (${Math.round(Buffer.byteLength(content) / 1024)} KB)`,
    );
  }
}
if (stale > 0) {
  console.error('Run `pnpm build:skill` and commit the result.');
  process.exit(1);
}
if (check) console.log('skill bundle is up to date');
