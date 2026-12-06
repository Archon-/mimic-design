import * as z from 'zod';
import { MimicError } from '../errors.ts';
import type { Analysis } from '../schemas/analysis.ts';

/** Sections of an analysis that a blend can take from different references. */
export const BLEND_SECTIONS = [
  'colors',
  'typography',
  'spacing',
  'shapes',
  'effects',
  'motion',
  'layout',
  'components',
] as const;
export type BlendSection = (typeof BLEND_SECTIONS)[number];

const Alias = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'use letters, digits, - and _ (max 40)');

export const BlendSelectionSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  /** Alias → output directory (or analysis.json) of a previous analysis. */
  sources: z.record(Alias, z.string().min(1)),
  /** Section → alias. */
  use: z.partialRecord(z.enum(BLEND_SECTIONS), Alias).default({}),
  /** Alias used for every section not listed in `use`. */
  default: Alias.optional(),
});
export type BlendSelection = z.infer<typeof BlendSelectionSchema>;

export interface BlendProvenance {
  section: BlendSection;
  source: string;
  urls: string[];
}

/** Which analysis sections own which semantic token prefixes. */
const TOKEN_OWNER: [string, BlendSection][] = [
  ['color.', 'colors'],
  ['typography.', 'typography'],
  ['font.', 'typography'],
  ['spacing.', 'spacing'],
  ['radius.', 'shapes'],
  ['border.', 'shapes'],
  ['shadow.', 'effects'],
  ['duration.', 'motion'],
  ['easing.', 'motion'],
  ['size.', 'layout'],
  ['breakpoint.', 'layout'],
];

function ownerOf(token: string): BlendSection | null {
  return TOKEN_OWNER.find(([prefix]) => token.startsWith(prefix))?.[1] ?? null;
}

/** Resolve which alias supplies each section. Fails on unknown aliases or unassigned sections. */
export function resolveAssignments(selection: BlendSelection): Record<BlendSection, string> {
  const aliases = new Set(Object.keys(selection.sources));
  if (aliases.size < 2) {
    throw new MimicError(
      'INVALID_ARGUMENT',
      'A blend needs at least two sources.',
      'List two or more analyses under "sources", or use the single analysis directly.',
    );
  }
  for (const [section, alias] of Object.entries(selection.use)) {
    if (!aliases.has(alias))
      throw new MimicError('INVALID_ARGUMENT', `use.${section} names unknown source "${alias}".`);
  }
  if (selection.default !== undefined && !aliases.has(selection.default)) {
    throw new MimicError(
      'INVALID_ARGUMENT',
      `default names unknown source "${selection.default}".`,
    );
  }
  const result = {} as Record<BlendSection, string>;
  const missing: string[] = [];
  for (const section of BLEND_SECTIONS) {
    const alias = selection.use[section] ?? selection.default;
    if (alias === undefined) missing.push(section);
    else result[section] = alias;
  }
  if (missing.length > 0) {
    throw new MimicError(
      'INVALID_ARGUMENT',
      `No source chosen for: ${missing.join(', ')}.`,
      'Assign every section under "use", or set "default".',
    );
  }
  if (new Set(Object.values(result)).size < 2) {
    throw new MimicError(
      'INVALID_ARGUMENT',
      'Every section comes from the same source, so this is not a blend.',
      'Take at least one section from another source.',
    );
  }
  return result;
}

/**
 * Combine sections of several analyses into one. Pure. Semantic inferences follow the section
 * that owns their token, so `color.semantic.primary` always comes from the colours source.
 */
export function blendAnalyses(
  analyses: Record<string, Analysis>,
  assignments: Record<BlendSection, string>,
): { analysis: Analysis; provenance: BlendProvenance[] } {
  const pick = (section: BlendSection): Analysis => {
    const a = analyses[assignments[section]];
    if (!a) throw new MimicError('INVALID_ARGUMENT', `Missing source "${assignments[section]}".`);
    return a;
  };
  const colors = pick('colors');
  const layout = pick('layout');
  const all = Object.values(analyses);
  const inferences = BLEND_SECTIONS.flatMap((section) =>
    pick(section).inferences.filter((i) => ownerOf(i.token) === section),
  );
  const urls = [...new Set(all.flatMap((a) => a.reference.urls))];
  const analysis: Analysis = {
    schemaVersion: colors.schemaVersion,
    reference: {
      urls,
      primaryViewport: layout.reference.primaryViewport,
      lang: colors.reference.lang,
    },
    stats: {
      pages: all.reduce((s, a) => s + a.stats.pages, 0),
      captures: all.reduce((s, a) => s + a.stats.captures, 0),
      elementsAnalyzed: all.reduce((s, a) => s + a.stats.elementsAnalyzed, 0),
      uniqueStyles: all.reduce((s, a) => s + a.stats.uniqueStyles, 0),
      stylesheetsAccessible: all.reduce((s, a) => s + a.stats.stylesheetsAccessible, 0),
      stylesheetsInaccessible: all.reduce((s, a) => s + a.stats.stylesheetsInaccessible, 0),
      stylesheetsRecovered: all.reduce((s, a) => s + a.stats.stylesheetsRecovered, 0),
    },
    colors: colors.colors,
    typography: pick('typography').typography,
    spacing: pick('spacing').spacing,
    shapes: pick('shapes').shapes,
    effects: pick('effects').effects,
    motion: pick('motion').motion,
    layout: layout.layout,
    responsive: layout.responsive,
    components: pick('components').components,
    accessibility: colors.accessibility,
    themes: colors.themes,
    inferences,
    warnings: [
      'This is a blend: sections come from different references. Check that they work together before use.',
      `Accessibility signals describe the colours source (${assignments.colors}), not the combination.`,
      ...[...new Set(all.flatMap((a) => a.warnings))],
    ],
  };
  const provenance = BLEND_SECTIONS.map((section) => ({
    section,
    source: assignments[section],
    urls: analyses[assignments[section]]?.reference.urls ?? [],
  }));
  return { analysis, provenance };
}

export function formatProvenance(provenance: BlendProvenance[]): string {
  return [
    '## Blend Provenance',
    '',
    'This design system combines sections of separate analyses. Each token comes from the source of its section.',
    '',
    '| Section | Source | Reference |',
    '| --- | --- | --- |',
    ...provenance.map((p) => `| ${p.section} | ${p.source} | ${p.urls.join(', ') || 'unknown'} |`),
    '',
  ].join('\n');
}
