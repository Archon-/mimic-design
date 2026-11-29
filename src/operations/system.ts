import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { MimicError } from '../errors.ts';
import { AnalysisSchema, type Analysis } from '../schemas/analysis.ts';
import { flattenTokens } from '../schemas/dtcg.ts';
import { parseColor, toHex } from '../utils/color.ts';

/**
 * The part of a design system that Audit can check an implementation against: the values the
 * system allows. Built from an analysis, a DTCG token file or a DESIGN.md.
 */
export interface DesignSystem {
  source: string;
  kind: 'analysis' | 'tokens' | 'design-md';
  colors: string[];
  fontFamilies: string[];
  fontSizes: number[];
  /** Spacing values in px. */
  spacing: number[];
  spacingBase: number | null;
  /** Radii in px; 9999 stands for "full". */
  radii: number[];
}

export const FULL_RADIUS = 9999;

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function px(value: unknown): number | null {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return null;
  const m = /^(-?\d*\.?\d+)\s*(px|rem|em)?$/.exec(value.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return m[2] === 'rem' || m[2] === 'em' ? n * 16 : n;
}

function hexOf(value: unknown): string | null {
  const parsed = typeof value === 'string' ? parseColor(value) : null;
  return parsed ? toHex(parsed) : null;
}

export function systemFromAnalysis(analysis: Analysis, source: string): DesignSystem {
  return {
    source,
    kind: 'analysis',
    colors: unique(analysis.colors.palette.map((c) => c.hex)),
    fontFamilies: unique(analysis.typography.families.map((f) => f.family.toLowerCase())),
    fontSizes: unique(analysis.typography.styles.map((s) => s.fontSize)),
    spacing: unique(analysis.spacing.scale.map((s) => s.value)),
    spacingBase: analysis.spacing.baseUnit,
    radii: unique(
      analysis.shapes.radii.flatMap((r) =>
        r.px === null ? [] : [r.px >= 999 ? FULL_RADIUS : r.px],
      ),
    ),
  };
}

function dimension(value: unknown): number | null {
  if (typeof value === 'object' && value !== null && 'value' in value) {
    const v = value as { value: unknown; unit?: unknown };
    return typeof v.value === 'number' ? v.value * (v.unit === 'rem' ? 16 : 1) : null;
  }
  return px(value);
}

/** DTCG colour value to hex: `hex` when present, otherwise sRGB `components` (0-1). */
function dtcgColorHex(value: unknown): string | null {
  const v = value as { hex?: unknown; colorSpace?: unknown; components?: unknown };
  if (typeof v.hex === 'string') return hexOf(v.hex);
  if (v.colorSpace === 'srgb' && Array.isArray(v.components) && v.components.length === 3) {
    const [r, g, b] = v.components as unknown[];
    if ([r, g, b].every((n) => typeof n === 'number' && n >= 0 && n <= 1)) {
      const to = (n: unknown): number => Math.round((n as number) * 255);
      return toHex({ r: to(r), g: to(g), b: to(b) });
    }
  }
  return null;
}

/** Tokens marked `rejected` are not part of the system. */
export function systemFromTokens(tree: unknown, source: string): DesignSystem {
  const { tokens, issues } = flattenTokens(tree);
  if (issues.length > 0) {
    throw new MimicError(
      'ARTIFACT_INVALID',
      `${source} is not a valid DTCG token file: ${issues[0]?.path ? `${issues[0].path}: ` : ''}${issues[0]?.message ?? ''}.`,
      'Run `mimic.mjs validate` on the directory that holds it.',
    );
  }
  const system: DesignSystem = {
    source,
    kind: 'tokens',
    colors: [],
    fontFamilies: [],
    fontSizes: [],
    spacing: [],
    spacingBase: null,
    radii: [],
  };
  for (const t of tokens) {
    if (t.extension?.status === 'rejected') continue;
    if (t.type === 'color' && typeof t.value === 'object' && t.value !== null) {
      const normalised = dtcgColorHex(t.value);
      if (normalised) system.colors.push(normalised);
    } else if (t.type === 'fontFamily') {
      const first: unknown = Array.isArray(t.value) ? (t.value as unknown[])[0] : t.value;
      if (typeof first === 'string') system.fontFamilies.push(first.toLowerCase());
    } else if (t.type === 'typography' && typeof t.value === 'object' && t.value !== null) {
      const size = dimension((t.value as { fontSize?: unknown }).fontSize);
      if (size !== null) system.fontSizes.push(size);
    } else if (t.type === 'dimension') {
      const n = dimension(t.value);
      if (n === null) continue;
      if (t.path === 'spacing.base') system.spacingBase = n;
      if (t.path.startsWith('spacing.')) system.spacing.push(n);
      else if (t.path.startsWith('radius.')) system.radii.push(n >= 999 ? FULL_RADIUS : n);
    }
  }
  system.colors = unique(system.colors);
  system.fontFamilies = unique(system.fontFamilies);
  system.fontSizes = unique(system.fontSizes);
  system.spacing = unique(system.spacing);
  system.radii = unique(system.radii);
  return system;
}

type Scalar = string | number;
interface YamlNode {
  [key: string]: Scalar | YamlNode;
}

/** Reads the small YAML subset used in design.md front matter: nested maps of scalars. */
export function parseFrontMatter(yaml: string): YamlNode {
  const root: YamlNode = {};
  const stack: { indent: number; node: YamlNode }[] = [{ indent: -1, node: root }];
  for (const line of yaml.split('\n')) {
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    const m = /^(\s*)([^\s:][^:]*?):\s*(.*)$/.exec(line);
    if (!m) continue;
    const indent = (m[1] ?? '').length;
    const key = (m[2] ?? '').replace(/^["']|["']$/g, '');
    const rest = (m[3] ?? '').trim();
    while (stack.length > 1 && indent <= (stack[stack.length - 1]?.indent ?? -1)) stack.pop();
    const parent = stack[stack.length - 1]?.node ?? root;
    if (rest === '') {
      const child: YamlNode = {};
      parent[key] = child;
      stack.push({ indent, node: child });
    } else {
      const unquoted = /^"(.*)"$|^'(.*)'$/.exec(rest);
      const text = unquoted ? (unquoted[1] ?? unquoted[2] ?? '') : rest;
      parent[key] = !unquoted && /^-?\d*\.?\d+$/.test(text) ? Number(text) : text;
    }
  }
  return root;
}

function asMap(value: Scalar | YamlNode | undefined): YamlNode {
  return typeof value === 'object' ? value : {};
}

export function systemFromDesignMd(markdown: string, source: string): DesignSystem {
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(markdown);
  if (!fm) {
    throw new MimicError(
      'ARTIFACT_INVALID',
      `${source} has no YAML front matter.`,
      'Audit reads the design.md front matter (colors, typography, rounded, spacing).',
    );
  }
  const data = parseFrontMatter(fm[1] ?? '');
  const colors: string[] = [];
  for (const value of Object.values(asMap(data.colors))) {
    const hex = hexOf(value);
    if (hex) colors.push(hex);
  }
  const families: string[] = [];
  const sizes: number[] = [];
  for (const style of Object.values(asMap(data.typography))) {
    const s = asMap(style);
    if (typeof s.fontFamily === 'string')
      families.push((s.fontFamily.split(',')[0] ?? '').replace(/["']/g, '').trim().toLowerCase());
    const size = px(s.fontSize);
    if (size !== null) sizes.push(size);
  }
  const spacing: number[] = [];
  let spacingBase: number | null = null;
  for (const [name, value] of Object.entries(asMap(data.spacing))) {
    const n = px(value);
    if (n === null) continue;
    if (name === 'base') spacingBase = n;
    spacing.push(n);
  }
  const radii: number[] = [];
  for (const value of Object.values(asMap(data.rounded))) {
    const n = px(value);
    if (n !== null) radii.push(n >= 999 ? FULL_RADIUS : n);
  }
  return {
    source,
    kind: 'design-md',
    colors: unique(colors),
    fontFamilies: unique(families.filter(Boolean)),
    fontSizes: unique(sizes),
    spacing: unique(spacing),
    spacingBase,
    radii: unique(radii),
  };
}

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch (error) {
    throw new MimicError(
      'ARTIFACT_INVALID',
      `Cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** Load an analysis from a Mimic output directory or an `analysis.json` file. */
export async function loadAnalysis(input: string): Promise<{ analysis: Analysis; dir: string }> {
  const path = resolve(input);
  if (!existsSync(path)) {
    throw new MimicError('ARTIFACT_MISSING', `${input} does not exist.`);
  }
  const isDir = statSync(path).isDirectory();
  const file = isDir ? join(path, 'analysis.json') : path;
  if (!existsSync(file)) {
    throw new MimicError(
      'ARTIFACT_MISSING',
      `No analysis.json in ${input}.`,
      'Run `mimic.mjs analyze <url> --out <dir>` first.',
    );
  }
  const parsed = AnalysisSchema.safeParse(await readJson(file));
  if (!parsed.success) {
    throw new MimicError(
      'ARTIFACT_INVALID',
      `${file} is not a valid analysis: ${parsed.error.issues[0]?.message ?? ''}`,
      'Re-run `analyze`, or `export --regenerate --force` after upgrading Mimic Design.',
    );
  }
  return { analysis: parsed.data, dir: isDir ? path : resolve(path, '..') };
}

/**
 * Load the design system to audit against. Accepts a Mimic output directory (tokens.json wins
 * so rejected tokens are respected), `tokens.json`, `analysis.json` or a `DESIGN.md`.
 */
export async function loadSystem(input: string): Promise<DesignSystem> {
  const path = resolve(input);
  if (!existsSync(path)) throw new MimicError('ARTIFACT_MISSING', `${input} does not exist.`);
  if (statSync(path).isDirectory()) {
    const tokens = join(path, 'tokens.json');
    if (existsSync(tokens)) return systemFromTokens(await readJson(tokens), input);
    const design = join(path, 'DESIGN.md');
    if (existsSync(design)) return systemFromDesignMd(await readFile(design, 'utf8'), input);
    const { analysis } = await loadAnalysis(path);
    return systemFromAnalysis(analysis, input);
  }
  if (path.toLowerCase().endsWith('.md'))
    return systemFromDesignMd(await readFile(path, 'utf8'), input);
  const json = await readJson(path);
  if (typeof json === 'object' && json !== null && 'schemaVersion' in json) {
    const { analysis } = await loadAnalysis(path);
    return systemFromAnalysis(analysis, input);
  }
  return systemFromTokens(json, input);
}
