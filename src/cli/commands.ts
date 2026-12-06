import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  chromiumInstalled,
  loadPlaywright,
  PLAYWRIGHT_VERSION,
  scriptDir,
  setupCommands,
} from '../browser/playwright.ts';
import { VIEWPORT_PRESETS, type Viewport } from '../config.ts';
import { MimicError } from '../errors.ts';
import { buildCss } from '../exporters/css.ts';
import {
  buildShadcnTheme,
  buildTailwindTheme,
  buildTokensStudio,
} from '../exporters/frameworks.ts';
import { pendingInterpretations } from '../exporters/design-md.ts';
import { discoverScreenshots, runAnalysis, writeArtifacts } from '../pipeline.ts';
import { flattenTokens, validateTokens } from '../schemas/dtcg.ts';
import { ManifestSchema } from '../schemas/manifest.ts';
import {
  CollectorResultSchema,
  RawCaptureSchema,
  type AcquisitionMethod,
  type Capture,
  type RawCapture,
} from '../schemas/raw.ts';
import { copyGuarded, prepareOutDir, resolveOutDir, writeGuarded } from '../utils/fs.ts';
import { validateArtifacts } from '../validate.ts';
import { SCHEMA_VERSION, TOOL_NAME, TOOL_VERSION } from '../version.ts';
import { analyzeArgs, COMMON_OPTIONS, parse } from './args.ts';

export type Print = (text: string) => void;

// ---------------------------------------------------------------------------------------------
// analyze
// ---------------------------------------------------------------------------------------------

export async function analyzeCommand(argv: string[], print: Print, log: Print): Promise<number> {
  const args = analyzeArgs(argv);
  if (args.help) {
    print(HELP.analyze);
    return 0;
  }
  if (args.urls.length === 0)
    throw new MimicError('INVALID_ARGUMENT', 'analyze needs at least one URL.', HELP.analyze);
  const outDir = resolveOutDir(args.outDir);
  const result = await runAnalysis({
    urls: args.urls,
    outDir,
    viewports: args.viewports,
    screenshotMode: args.screenshotMode,
    darkMode: args.darkMode,
    probeStates: args.probeStates,
    limits: args.limits,
    allowPrivate: args.allowPrivate,
    force: args.force,
    log: args.quiet ? () => undefined : log,
  });
  print(
    args.json ? JSON.stringify({ outDir, manifest: result.manifest }, null, 2) : result.summary,
  );
  return 0;
}

// ---------------------------------------------------------------------------------------------
// ingest (collector output from an MCP browser)
// ---------------------------------------------------------------------------------------------

/** Parse a collector output file, tolerating wrappers (e.g. markdown fences) around the JSON. */
export function parseCollectorFile(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end <= start)
      throw new MimicError('ARTIFACT_INVALID', 'File does not contain JSON.');
    let inner: unknown = JSON.parse(text.slice(start, end + 1));
    // Some tools return the value as a JSON string.
    if (typeof inner === 'string') inner = JSON.parse(inner);
    return inner;
  }
}

function viewportFor(width: number, height: number): Viewport {
  const preset = Object.values(VIEWPORT_PRESETS).find((v) => v.width === width);
  return preset
    ? { ...preset, height }
    : { name: `w${width}`, width, height, isMobile: width < 600 };
}

export async function ingestCommand(argv: string[], print: Print): Promise<number> {
  const { values, positionals } = parse(argv, {
    ...COMMON_OPTIONS,
    method: { type: 'string', default: 'other-browser' },
    force: { type: 'boolean', default: false },
  });
  if (values.help) {
    print(HELP.ingest);
    return 0;
  }
  if (positionals.length === 0)
    throw new MimicError(
      'INVALID_ARGUMENT',
      'ingest needs at least one collector output file.',
      HELP.ingest,
    );
  const method = values.method as AcquisitionMethod;
  if (!['playwright-mcp', 'chrome-devtools-mcp', 'other-browser'].includes(method)) {
    throw new MimicError(
      'INVALID_ARGUMENT',
      '--method must be playwright-mcp, chrome-devtools-mcp or other-browser.',
    );
  }
  const outDir = resolveOutDir(values.out);
  await prepareOutDir(outDir, values.force);

  const pages = new Map<string, Capture[]>();
  const warnings: string[] = [];
  for (const file of positionals) {
    const text = await readFile(resolve(file), 'utf8');
    const result = CollectorResultSchema.safeParse(parseCollectorFile(text));
    if (!result.success) {
      const i = result.error.issues[0];
      throw new MimicError(
        'ARTIFACT_INVALID',
        `${file} is not valid collector output (${i?.path.join('.') ?? ''}: ${i?.message ?? ''}).`,
        'Run scripts/collector.js in the page and save its return value unchanged.',
      );
    }
    const data = result.data;
    let url: URL;
    try {
      url = new URL(data.url);
    } catch {
      throw new MimicError('ARTIFACT_INVALID', `${file}: collector output has an invalid url.`);
    }
    const key = url.origin + url.pathname;
    const list = pages.get(key) ?? [];
    const viewport = viewportFor(data.viewport.width, data.viewport.height);
    if (list.some((c) => c.viewport.name === viewport.name && c.colorScheme === data.colorScheme)) {
      warnings.push(`${file}: duplicate ${viewport.name}/${data.colorScheme} capture ignored.`);
      continue;
    }
    if (data.totals.truncated)
      warnings.push(`${viewport.name}: element cap reached; the most relevant elements were kept.`);
    if (data.stylesheets.inaccessible > 0) {
      warnings.push(
        `${viewport.name}: ${data.stylesheets.inaccessible} cross-origin stylesheet(s) could not be read.`,
      );
    }
    list.push({ viewport, colorScheme: data.colorScheme, screenshot: null, data });
    pages.set(key, list);
  }
  const origins = new Set([...pages.keys()].map((k) => new URL(k).origin));
  if (origins.size > 1)
    throw new MimicError('INVALID_ARGUMENT', 'All collector files must come from the same origin.');

  const screenshots = await discoverScreenshots(outDir);
  const raw: RawCapture = {
    schemaVersion: SCHEMA_VERSION,
    acquisition: method,
    createdAt: new Date().toISOString(),
    pages: [...pages.entries()].map(([url, captures]) => ({
      requestedUrl: url,
      finalUrl: url,
      status: null,
      captures,
    })),
    blockedRequests: 0,
    warnings,
  };
  const viewports = [
    ...new Map(
      raw.pages.flatMap((p) => p.captures.map((c) => [c.viewport.name, c.viewport] as const)),
    ).values(),
  ];
  const result = await writeArtifacts({ outDir, raw, viewports, limits: {}, screenshots });
  print(
    values.json ? JSON.stringify({ outDir, manifest: result.manifest }, null, 2) : result.summary,
  );
  return 0;
}

// ---------------------------------------------------------------------------------------------
// export
// ---------------------------------------------------------------------------------------------

export async function exportCommand(argv: string[], print: Print): Promise<number> {
  const { values } = parse(
    argv,
    {
      ...COMMON_OPTIONS,
      'design-md': { type: 'string' },
      css: { type: 'string' },
      tokens: { type: 'string' },
      tailwind: { type: 'string' },
      shadcn: { type: 'string' },
      'tokens-studio': { type: 'string' },
      regenerate: { type: 'boolean', default: false },
      'allow-draft': { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
    },
    false,
  );
  if (values.help) {
    print(HELP.export);
    return 0;
  }
  const outDir = resolveOutDir(values.out);
  const tokensPath = join(outDir, 'tokens.json');
  if (!existsSync(tokensPath)) {
    throw new MimicError(
      'ARTIFACT_MISSING',
      `${tokensPath} not found.`,
      'Run `analyze` (or `ingest`) first.',
    );
  }
  const lines: string[] = [];

  if (values.regenerate) {
    // Rebuild every artifact from the stored raw capture (e.g. after upgrading Mimic Design).
    const rawPath = join(outDir, 'raw', 'capture.json');
    if (!existsSync(rawPath)) throw new MimicError('ARTIFACT_MISSING', `${rawPath} not found.`);
    if (!values.force) {
      throw new MimicError(
        'OUTPUT_EXISTS',
        '--regenerate replaces tokens.json and DESIGN.md, including manual edits.',
        'Pass --force to confirm.',
      );
    }
    const raw = RawCaptureSchema.parse(JSON.parse(await readFile(rawPath, 'utf8')));
    const manifest = ManifestSchema.parse(
      JSON.parse(await readFile(join(outDir, 'manifest.json'), 'utf8')),
    );
    await writeArtifacts({
      outDir,
      raw,
      viewports: manifest.viewports,
      limits: manifest.limits,
      screenshots: manifest.screenshots,
    });
    lines.push(`Regenerated all artifacts in ${outDir} from raw/capture.json.`);
  }

  const tree: unknown = JSON.parse(await readFile(tokensPath, 'utf8'));
  const issues = validateTokens(tree);
  if (issues.length > 0) {
    throw new MimicError(
      'ARTIFACT_INVALID',
      `tokens.json has ${issues.length} issue(s); first: ${issues[0]?.path ?? ''} ${issues[0]?.message ?? ''}`,
      'Fix tokens.json or run `validate` for details.',
    );
  }
  const css = buildCss(tree, 'Regenerated by `export`.');
  await writeFile(join(outDir, 'tokens.css'), css);
  const statuses = new Map<string, number>();
  for (const t of flattenTokens(tree).tokens) {
    const s = t.extension?.status ?? 'unannotated';
    statuses.set(s, (statuses.get(s) ?? 0) + 1);
  }
  lines.push(
    `tokens.css regenerated from tokens.json (${[...statuses].map(([k, v]) => `${v} ${k}`).join(', ')}).`,
  );

  if (values['design-md']) {
    const source = join(outDir, 'DESIGN.md');
    const md = await readFile(source, 'utf8');
    const pending = pendingInterpretations(md);
    if (pending.length > 0 && !values['allow-draft']) {
      throw new MimicError(
        'ARTIFACT_INVALID',
        `DESIGN.md is still a draft (${pending.length} interpretation block(s) pending: ${pending.join(', ')}).`,
        'Complete the interpretation blocks first, or pass --allow-draft.',
      );
    }
    const target = resolve(values['design-md']);
    await copyGuarded(source, target, values.force);
    lines.push(`DESIGN.md exported to ${target}.`);
  }
  if (values.css) {
    const target = resolve(values.css);
    await writeGuarded(target, css, values.force);
    lines.push(`tokens.css exported to ${target}.`);
  }
  if (values.tokens) {
    const target = resolve(values.tokens);
    await copyGuarded(tokensPath, target, values.force);
    lines.push(`tokens.json exported to ${target}.`);
  }
  if (values.tailwind) {
    const target = resolve(values.tailwind);
    await writeGuarded(target, buildTailwindTheme(tree, 'Tailwind CSS v4.'), values.force);
    lines.push(`Tailwind v4 theme exported to ${target}.`);
  }
  if (values.shadcn) {
    const target = resolve(values.shadcn);
    await writeGuarded(target, buildShadcnTheme(tree, 'shadcn/ui.'), values.force);
    lines.push(`shadcn/ui theme exported to ${target}.`);
  }
  if (values['tokens-studio']) {
    const target = resolve(values['tokens-studio']);
    await writeGuarded(target, buildTokensStudio(tree), values.force);
    lines.push(`Tokens Studio tokens exported to ${target}.`);
  }
  print(lines.join('\n'));
  return 0;
}

// ---------------------------------------------------------------------------------------------
// validate
// ---------------------------------------------------------------------------------------------

export async function validateCommand(argv: string[], print: Print): Promise<number> {
  const { values } = parse(argv, { ...COMMON_OPTIONS }, false);
  if (values.help) {
    print(HELP.validate);
    return 0;
  }
  const outDir = resolveOutDir(values.out);
  const report = await validateArtifacts(outDir);
  if (values.json) {
    print(JSON.stringify(report, null, 2));
  } else {
    const lines = [
      `Validated ${outDir}: ${report.errors.length} error(s), ${report.warnings.length} warning(s).`,
    ];
    for (const e of report.errors) lines.push(`  error: ${e}`);
    for (const w of report.warnings) lines.push(`  warning: ${w}`);
    if (report.errors.length === 0) lines.push(`  ok: ${report.checked.join(', ')}`);
    print(lines.join('\n'));
  }
  return report.errors.length > 0 ? 1 : 0;
}

// ---------------------------------------------------------------------------------------------
// inspect
// ---------------------------------------------------------------------------------------------

export async function inspectCommand(argv: string[], print: Print): Promise<number> {
  const { values, positionals } = parse(argv, {
    ...COMMON_OPTIONS,
    list: { type: 'boolean', default: false },
  });
  if (values.help) {
    print(HELP.inspect);
    return 0;
  }
  const outDir = resolveOutDir(values.out);
  const path = join(outDir, 'analysis.json');
  if (!existsSync(path))
    throw new MimicError('ARTIFACT_MISSING', `${path} not found.`, 'Run `analyze` first.');
  const analysis = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
  const section = positionals[0];
  if (values.list || !section) {
    const sizes = Object.entries(analysis).map(
      ([k, v]) => `${k} (${Math.round(JSON.stringify(v).length / 100) / 10} KB)`,
    );
    print(
      `Sections of ${path}:\n  ${sizes.join('\n  ')}\nAlso: manifest, tokens. Usage: inspect <section>[.<key>]`,
    );
    return 0;
  }
  const [head = '', ...rest] = section.split('.');
  let value: unknown;
  if (head === 'manifest' || head === 'tokens') {
    value = JSON.parse(await readFile(join(outDir, `${head}.json`), 'utf8')) as unknown;
  } else {
    value = analysis[head];
  }
  for (const key of rest) {
    value =
      value !== null && typeof value === 'object'
        ? (value as Record<string, unknown>)[key]
        : undefined;
  }
  if (value === undefined)
    throw new MimicError(
      'INVALID_ARGUMENT',
      `Unknown section "${section}".`,
      'Run `inspect --list`.',
    );
  print(JSON.stringify(value, null, 2));
  return 0;
}

// ---------------------------------------------------------------------------------------------
// doctor
// ---------------------------------------------------------------------------------------------

const IMPECCABLE_LOCATIONS = (cwd: string): string[] => [
  join(cwd, '.claude', 'skills', 'impeccable'),
  join(cwd, '.agents', 'skills', 'impeccable'),
  join(cwd, '.cursor', 'skills', 'impeccable'),
  join(homedir(), '.claude', 'skills', 'impeccable'),
  join(homedir(), '.agents', 'skills', 'impeccable'),
  join(homedir(), '.codex', 'skills', 'impeccable'),
  join(homedir(), '.cursor', 'skills', 'impeccable'),
];

export interface DoctorReport {
  tool: string;
  node: { version: string; ok: boolean };
  playwright: {
    installed: boolean;
    version: string | null;
    pinned: string;
    source: string | null;
    chromium: boolean;
  };
  skillDir: string;
  setup: string[];
  impeccable: { detected: boolean; path: string | null };
  project: { productMd: boolean; designMd: boolean; impeccableDir: boolean };
  recommendation: string;
}

export async function doctor(cwd = process.cwd()): Promise<DoctorReport> {
  const major = Number(process.versions.node.split('.')[0]);
  let playwright: DoctorReport['playwright'] = {
    installed: false,
    version: null,
    pinned: PLAYWRIGHT_VERSION,
    source: null,
    chromium: false,
  };
  try {
    const pw = await loadPlaywright();
    playwright = {
      installed: true,
      version: pw.version,
      pinned: PLAYWRIGHT_VERSION,
      source: pw.source,
      chromium: chromiumInstalled(pw.module),
    };
  } catch {
    /* reported below */
  }
  const impeccablePath =
    IMPECCABLE_LOCATIONS(cwd).find((p) => existsSync(join(p, 'SKILL.md'))) ?? null;
  const nodeOk = major >= 22;
  let recommendation: string;
  if (!nodeOk) recommendation = 'Upgrade Node.js to 22 or newer.';
  else if (!playwright.installed)
    recommendation =
      'Playwright is missing: ask the user before running the setup commands, or fall back to a browser MCP server / screenshots.';
  else if (!playwright.chromium)
    recommendation = `Chromium is missing: ask the user before running \`${setupCommands()[1] ?? ''}\`.`;
  else recommendation = 'Ready: run `analyze <url>`.';
  return {
    tool: `${TOOL_NAME} ${TOOL_VERSION}`,
    node: { version: process.versions.node, ok: nodeOk },
    playwright,
    skillDir: resolve(scriptDir(), '..'),
    setup: setupCommands(),
    impeccable: { detected: impeccablePath !== null, path: impeccablePath },
    project: {
      productMd: existsSync(join(cwd, 'PRODUCT.md')),
      designMd: existsSync(join(cwd, 'DESIGN.md')),
      impeccableDir: existsSync(join(cwd, '.impeccable')),
    },
    recommendation,
  };
}

export async function doctorCommand(argv: string[], print: Print): Promise<number> {
  const { values } = parse(argv, { json: COMMON_OPTIONS.json, help: COMMON_OPTIONS.help }, false);
  if (values.help) {
    print(HELP.doctor);
    return 0;
  }
  const r = await doctor();
  if (values.json) {
    print(JSON.stringify(r, null, 2));
  } else {
    const yes = (b: boolean): string => (b ? 'yes' : 'no');
    print(
      [
        r.tool,
        `node ${r.node.version} (${r.node.ok ? 'ok' : 'needs ≥ 22'})`,
        `playwright: ${r.playwright.installed ? `${r.playwright.version ?? '?'} via ${r.playwright.source ?? '?'}${r.playwright.version && r.playwright.version !== r.playwright.pinned ? ` (pinned ${r.playwright.pinned})` : ''}` : 'not installed'}`,
        `chromium: ${yes(r.playwright.chromium)}`,
        `skill dir: ${r.skillDir}`,
        `impeccable skill: ${r.impeccable.detected ? `detected at ${r.impeccable.path ?? ''}` : 'not detected in common skill folders (it may still be installed as a plugin)'}`,
        `project: PRODUCT.md ${yes(r.project.productMd)}, DESIGN.md ${yes(r.project.designMd)}, .impeccable/ ${yes(r.project.impeccableDir)}`,
        ...(r.playwright.installed && r.playwright.chromium
          ? []
          : ['setup (asks the user first; downloads ~150 MB):', ...r.setup.map((s) => `  ${s}`)]),
        `next: ${r.recommendation}`,
        'Browser MCP servers (Playwright MCP, Chrome DevTools MCP) cannot be detected from a script; check your own tool list.',
      ].join('\n'),
    );
  }
  return r.node.ok ? 0 : 1;
}

// ---------------------------------------------------------------------------------------------
// help
// ---------------------------------------------------------------------------------------------

export const HELP = {
  main: `${TOOL_NAME} ${TOOL_VERSION} — reverse-engineer the design language of a website.

Usage: node mimic.mjs <command> [options]

Commands:
  analyze <url> [url…]     Capture, extract and write artifacts (default out: .mimic)
  ingest <file…>           Build artifacts from collector.js output (MCP browsers)
  export                   Regenerate tokens.css; copy DESIGN.md/tokens to a project (guarded)
  validate                 Validate artifacts in an output directory
  inspect [section]        Print one section of analysis.json (token-efficient)
  compare <ref> <impl>     Measured differences between a reference and an implementation
  audit <impl> --against   Check an implementation against a design system
  blend <selection.json>   Combine sections of several analyses into one system
  screenshots <png…>       Estimate a colour system from screenshots (no browser)
  doctor                   Check Node, Playwright, Chromium and Impeccable
  help [command]           Show help

Run "node mimic.mjs <command> --help" for command options.`,
  analyze: `Usage: node mimic.mjs analyze <url> [url…] [options]

  --out, -o <dir>          Output directory (default .mimic)
  --viewports <list>       mobile,tablet,desktop or name:WxH (default mobile,tablet,desktop)
  --screenshots <mode>     viewport | full | none (default viewport)
  --dark <mode>            auto | always | never | class — extra dark capture (default auto);
                           class toggles a declared .dark / data-theme theme on <html>
  --probe-states           Measure hover/focus/active styles of buttons, links and inputs by
                           forcing the pseudo-classes (DevTools); no events, clicks or typing
  --max-elements <n>       Elements per capture (default 1500)
  --max-pages <n>          URLs per run, same origin (default 3, max 10)
  --max-requests <n>       Requests per page load (default 500)
  --timeout <ms>           Navigation timeout (default 30000)
  --total-timeout <ms>     Whole run budget (default 180000)
  --allow-private          Allow private/LAN addresses (loopback is always allowed as a target)
  --force                  Replace an existing analysis in --out
  --json                   Print the manifest as JSON instead of the summary
  --quiet, -q              No progress output`,
  ingest: `Usage: node mimic.mjs ingest <collector-output.json…> [options]

  Builds artifacts from the return value of scripts/collector.js run in a page by an MCP browser.
  Screenshots saved beforehand into <out>/screenshots/ (desktop.png, mobile.png, …) are registered.

  --out, -o <dir>          Output directory (default .mimic)
  --method <name>          playwright-mcp | chrome-devtools-mcp | other-browser (default other-browser)
  --force                  Replace an existing analysis
  --json                   Print the manifest as JSON`,
  export: `Usage: node mimic.mjs export [options]

  Regenerates tokens.css from tokens.json (respecting approved/rejected statuses).

  --out, -o <dir>          Analysis directory (default .mimic)
  --design-md <path>       Copy DESIGN.md to <path> (refuses drafts unless --allow-draft)
  --css <path>             Write tokens.css to <path>
  --tokens <path>          Copy tokens.json to <path>
  --tailwind <path>        Write a Tailwind CSS v4 theme (@theme) to <path>
  --shadcn <path>          Write a shadcn/ui theme (OKLCH variables, @theme inline) to <path>
  --tokens-studio <path>   Write Tokens Studio (Figma) tokens to <path>
  --regenerate             Rebuild all artifacts from raw/capture.json (needs --force)
  --allow-draft            Allow exporting DESIGN.md with pending interpretation blocks
  --force                  Overwrite existing target files (only with the user's consent)`,
  validate: `Usage: node mimic.mjs validate [--out <dir>] [--json]

  Checks manifest.json, analysis.json, tokens.json (DTCG), tokens.css and DESIGN.md. Exit 1 on errors.`,
  inspect: `Usage: node mimic.mjs inspect <section>[.<key>] [--out <dir>]
       node mimic.mjs inspect --list

  Sections: colors, typography, spacing, shapes, effects, motion, layout, responsive,
  components, accessibility, themes, inferences, warnings, manifest, tokens.`,
  compare: `Usage: node mimic.mjs compare <reference-dir> <implementation-dir> [options]

  Diffs two analyses (output directories or analysis.json files): colours, typography, spacing,
  shapes, layout, motion and components, plus a coarse screenshot similarity per viewport.
  Works offline on existing analyses; analyze the implementation first.

  --no-screenshots         Skip screenshot similarity
  --min <0-1>              Exit 1 when the overall match is below this value
  --json                   Print the report as JSON`,
  audit: `Usage: node mimic.mjs audit <implementation-dir> --against <design system> [options]

  Lists the colours, font families, font sizes, spacing values and radii an implementation uses
  that the design system does not define. The system can be an output directory, tokens.json,
  analysis.json or a DESIGN.md. Tokens marked rejected are not part of the system.

  --against <path>         The design system to check against (required)
  --strict                 Exit 1 when any off-system value is found
  --color-tolerance <n>    OKLab distance counted as the same colour (default 0.025)
  --px-tolerance <n>       Pixel tolerance for sizes, spacing and radii (default 0.5)
  --max-findings <n>       Findings kept per category (default 10)
  --json                   Print the report as JSON`,
  blend: `Usage: node mimic.mjs blend <selection.json> [options]

  Builds one design system from sections of several analyses. The selection file:

    {
      "name": "Site A colours, Site B type",
      "sources": { "a": "./.mimic/a", "b": "./.mimic/b" },
      "use": { "typography": "b" },
      "default": "a"
    }

  Sections: colors, typography, spacing, shapes, effects, motion, layout, components. Every
  section needs a source ("use" or "default"), and at least two sources must be used. Paths are
  relative to the selection file. The result records which source each section came from
  (blend.json and a Blend Provenance section in DESIGN.md). Nothing is re-measured.

  --out, -o <dir>          Output directory (default .mimic-blend)
  --force                  Replace an existing analysis in --out
  --json                   Print provenance and manifest as JSON`,
  screenshots: `Usage: node mimic.mjs screenshots <file.png…> [options]

  Estimates a colour system from 1 to 8 PNG screenshots when no browser can be used. Only colours
  are estimated (from pixels); typography, spacing, shapes and layout are not analysed. Every
  token is marked inferred with confidence 0.4 or lower.

  --out, -o <dir>          Output directory (default .mimic)
  --force                  Replace an existing analysis in --out
  --json                   Print the manifest as JSON`,
  doctor: `Usage: node mimic.mjs doctor [--json]

  Reports Node.js, Playwright and Chromium availability, setup commands, and Impeccable presence.`,
} as const;

export function helpCommand(argv: string[], print: Print): number {
  const topic = argv[0] as keyof typeof HELP | undefined;
  print(topic && topic in HELP ? HELP[topic] : HELP.main);
  return 0;
}
