import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { ManifestSchema } from '../schemas/manifest.ts';
import type { Analysis } from '../schemas/analysis.ts';
import { deltaE, parseColor } from '../utils/color.ts';
import { compareRasters, decodePng } from '../utils/png.ts';

export interface SectionScore {
  section: 'colors' | 'typography' | 'spacing' | 'shapes' | 'layout' | 'motion' | 'components';
  /** 0–1, 1 = the implementation matches the reference on everything compared. */
  score: number;
  details: string[];
}

export interface ScreenshotScore {
  viewport: string;
  colorScheme: 'light' | 'dark';
  score: number;
  differingShare: number;
  resized: boolean;
}

export interface CompareReport {
  reference: string;
  implementation: string;
  /** Mean of the section scores, 0–1. */
  overall: number;
  sections: SectionScore[];
  screenshots: ScreenshotScore[];
  limits: string[];
}

const round = (n: number, digits = 3): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/** Share of values in `a` that have a counterpart in `b` within `tolerance`, weighted. */
function coverage(a: { v: number; w: number }[], b: number[], tolerance: number): number {
  const total = a.reduce((s, x) => s + x.w, 0);
  if (total === 0) return 1;
  const hit = a
    .filter((x) => b.some((y) => Math.abs(x.v - y) <= tolerance))
    .reduce((s, x) => s + x.w, 0);
  return hit / total;
}

/** Symmetric overlap of two numeric sets (Jaccard with tolerance). */
export function overlap(a: number[], b: number[], tolerance: number): number {
  const left = [...new Set(a)].sort((x, y) => x - y);
  const right = [...new Set(b)].sort((x, y) => x - y);
  if (left.length === 0 && right.length === 0) return 1;
  // One-to-one matching on sorted values, so a value counts at most once and the score is
  // the same whichever side is the reference.
  let i = 0;
  let j = 0;
  let matched = 0;
  while (i < left.length && j < right.length) {
    const x = left[i] ?? 0;
    const y = right[j] ?? 0;
    if (Math.abs(x - y) <= tolerance) {
      matched++;
      i++;
      j++;
    } else if (x < y) i++;
    else j++;
  }
  return matched / (left.length + right.length - matched);
}

function relative(a: number, b: number): number {
  const max = Math.max(Math.abs(a), Math.abs(b));
  return max === 0 ? 1 : 1 - Math.min(1, Math.abs(a - b) / max);
}

function mean(values: number[]): number {
  return values.length === 0 ? 1 : values.reduce((s, v) => s + v, 0) / values.length;
}

const px = (n: number): string => `${round(n, 2)}px`;

function compareColors(ref: Analysis, impl: Analysis): SectionScore {
  const tolerance = 0.025;
  const near = (
    hex: string,
    pool: Analysis['colors']['palette'],
  ): { hex: string; d: number } | null => {
    const c = parseColor(hex);
    if (!c) return null;
    let best: { hex: string; d: number } | null = null;
    for (const p of pool) {
      const pc = parseColor(p.hex);
      if (!pc) continue;
      const d = deltaE(c, pc);
      if (best === null || d < best.d) best = { hex: p.hex, d };
    }
    return best;
  };
  const refPool = ref.colors.palette.filter((c) => c.alpha >= 0.5);
  const implPool = impl.colors.palette.filter((c) => c.alpha >= 0.5);
  const missing = refPool.filter((c) => {
    const n = near(c.hex, implPool);
    return !n || n.d > tolerance;
  });
  const extra = implPool.filter((c) => {
    const n = near(c.hex, refPool);
    return !n || n.d > tolerance;
  });
  const refTotal = refPool.reduce((s, c) => s + c.share, 0) || 1;
  const implTotal = implPool.reduce((s, c) => s + c.share, 0) || 1;
  const refCovered = 1 - missing.reduce((s, c) => s + c.share, 0) / refTotal;
  const implClean = 1 - extra.reduce((s, c) => s + c.share, 0) / implTotal;
  const details: string[] = [];
  for (const c of missing.slice(0, 5)) {
    const n = near(c.hex, implPool);
    details.push(
      `Reference ${c.hex} (${Math.round((c.share / refTotal) * 100)}% of usage) is missing${n ? `; closest in the implementation is ${n.hex}` : ''}.`,
    );
  }
  for (const c of extra.slice(0, 5)) {
    details.push(
      `Implementation uses ${c.hex} (${Math.round((c.share / implTotal) * 100)}% of usage), which the reference does not.`,
    );
  }
  const refTheme = ref.themes.schemes.find((s) => s.scheme === 'light');
  const implTheme = impl.themes.schemes.find((s) => s.scheme === 'light');
  for (const role of ['background', 'foreground', 'primary'] as const) {
    const a = refTheme?.[role];
    const b = implTheme?.[role];
    if (a && b) {
      const ca = parseColor(a);
      const cb = parseColor(b);
      if (ca && cb && deltaE(ca, cb) > tolerance)
        details.unshift(`${role}: reference ${a}, implementation ${b}.`);
    } else if (a && !b)
      details.unshift(`${role}: reference ${a}, not found in the implementation.`);
  }
  return {
    section: 'colors',
    score: round((refCovered + implClean) / 2),
    details,
  };
}

function compareTypography(ref: Analysis, impl: Analysis): SectionScore {
  const details: string[] = [];
  const refFamilies = ref.typography.families.map((f) => f.family.toLowerCase());
  const implFamilies = new Set(impl.typography.families.map((f) => f.family.toLowerCase()));
  const missingFamilies = refFamilies.filter((f) => !implFamilies.has(f));
  const familyScore =
    refFamilies.length === 0 ? 1 : 1 - missingFamilies.length / refFamilies.length;
  if (missingFamilies.length > 0)
    details.push(`Font families missing in the implementation: ${missingFamilies.join(', ')}.`);

  const style = (a: Analysis, id: string) => a.typography.styles.find((s) => s.id === id);
  const roleScores: number[] = [];
  for (const role of ref.typography.roles) {
    const r = style(ref, role.styleId);
    const iRole = impl.typography.roles.find((x) => x.role === role.role);
    const i = iRole ? style(impl, iRole.styleId) : undefined;
    if (!r) continue;
    if (!i) {
      roleScores.push(0);
      details.push(`Role ${role.role} (${px(r.fontSize)}/${r.fontWeight}) has no counterpart.`);
      continue;
    }
    const score = mean([
      relative(r.fontSize, i.fontSize),
      r.fontWeight === i.fontWeight ? 1 : relative(r.fontWeight, i.fontWeight),
      r.lineHeight !== null && i.lineHeight !== null ? relative(r.lineHeight, i.lineHeight) : 1,
    ]);
    roleScores.push(score);
    if (r.fontSize !== i.fontSize || r.fontWeight !== i.fontWeight) {
      details.push(
        `${role.role}: reference ${px(r.fontSize)}/${r.fontWeight}, implementation ${px(i.fontSize)}/${i.fontWeight}.`,
      );
    }
  }
  const ratioA = ref.typography.scale.ratio;
  const ratioB = impl.typography.scale.ratio;
  if (ratioA !== null && ratioB !== null && Math.abs(ratioA - ratioB) > 0.05)
    details.push(
      `Type scale ratio: reference ${round(ratioA, 2)}, implementation ${round(ratioB, 2)}.`,
    );
  return {
    section: 'typography',
    score: round(mean([familyScore, mean(roleScores)])),
    details,
  };
}

function compareSpacing(ref: Analysis, impl: Analysis): SectionScore {
  const details: string[] = [];
  const baseA = ref.spacing.baseUnit;
  const baseB = impl.spacing.baseUnit;
  if (baseA !== baseB)
    details.push(`Base unit: reference ${baseA ?? 'none'}, implementation ${baseB ?? 'none'}.`);
  const scaleScore = coverage(
    ref.spacing.scale.map((s) => ({ v: s.value, w: s.count })),
    impl.spacing.scale.map((s) => s.value),
    0.5,
  );
  const missing = ref.spacing.scale
    .filter((s) => !impl.spacing.scale.some((i) => Math.abs(i.value - s.value) <= 0.5))
    .map((s) => px(s.value));
  if (missing.length > 0)
    details.push(
      `Reference spacing values not used by the implementation: ${missing.slice(0, 8).join(', ')}.`,
    );
  const off = impl.spacing.scale
    .filter((s) => !ref.spacing.scale.some((r) => Math.abs(r.value - s.value) <= 0.5))
    .map((s) => px(s.value));
  if (off.length > 0)
    details.push(
      `Implementation spacing values the reference does not use: ${off.slice(0, 8).join(', ')}.`,
    );
  return {
    section: 'spacing',
    score: round(
      mean([
        baseA === baseB ? 1 : 0,
        scaleScore,
        overlap(
          ref.spacing.scale.map((s) => s.value),
          impl.spacing.scale.map((s) => s.value),
          0.5,
        ),
      ]),
    ),
    details,
  };
}

function compareShapes(ref: Analysis, impl: Analysis): SectionScore {
  const radii = (a: Analysis): number[] =>
    a.shapes.radii.flatMap((r) => (r.px === null ? [] : [r.px >= 999 ? 9999 : r.px]));
  const a = radii(ref);
  const b = radii(impl);
  const details: string[] = [];
  const fmt = (n: number): string => (n === 9999 ? 'full' : px(n));
  const missing = a.filter((x) => !b.some((y) => Math.abs(x - y) <= 0.5));
  const extra = b.filter((x) => !a.some((y) => Math.abs(x - y) <= 0.5));
  if (missing.length > 0)
    details.push(`Radii missing in the implementation: ${missing.map(fmt).join(', ')}.`);
  if (extra.length > 0)
    details.push(`Extra radii in the implementation: ${extra.map(fmt).join(', ')}.`);
  const shadowScore = relative(ref.effects.shadows.length, impl.effects.shadows.length);
  if (ref.effects.shadows.length !== impl.effects.shadows.length)
    details.push(
      `Shadows: reference ${ref.effects.shadows.length}, implementation ${impl.effects.shadows.length}.`,
    );
  return { section: 'shapes', score: round(mean([overlap(a, b, 0.5), shadowScore])), details };
}

function compareLayout(ref: Analysis, impl: Analysis): SectionScore {
  const details: string[] = [];
  const maxContainer = (a: Analysis): number | null =>
    a.layout.containerWidths.length === 0
      ? null
      : Math.max(...a.layout.containerWidths.map((c) => c.px));
  const ca = maxContainer(ref);
  const cb = maxContainer(impl);
  const parts: number[] = [];
  if (ca !== null && cb !== null) {
    parts.push(relative(ca, cb));
    if (ca !== cb) details.push(`Widest container: reference ${px(ca)}, implementation ${px(cb)}.`);
  }
  const bpA = ref.layout.breakpoints.map((b) => b.px);
  const bpB = impl.layout.breakpoints.map((b) => b.px);
  if (bpA.length > 0 || bpB.length > 0) {
    parts.push(overlap(bpA, bpB, 16));
    if (bpA.join() !== bpB.join())
      details.push(
        `Breakpoints: reference ${bpA.join(', ') || 'none'}; implementation ${bpB.join(', ') || 'none'}.`,
      );
  }
  if (ref.layout.density.label !== impl.layout.density.label) {
    parts.push(0.5);
    details.push(
      `Density: reference ${ref.layout.density.label}, implementation ${impl.layout.density.label}.`,
    );
  } else parts.push(1);
  return { section: 'layout', score: round(mean(parts)), details };
}

function compareMotion(ref: Analysis, impl: Analysis): SectionScore {
  const a = ref.motion.durations.map((d) => d.ms);
  const b = impl.motion.durations.map((d) => d.ms);
  const details: string[] = [];
  if (a.join() !== b.join())
    details.push(
      `Durations: reference ${a.join(', ') || 'none'} ms; implementation ${b.join(', ') || 'none'} ms.`,
    );
  if (ref.motion.reducedMotionSupport && !impl.motion.reducedMotionSupport)
    details.push('The reference honours prefers-reduced-motion; the implementation does not.');
  return { section: 'motion', score: round(overlap(a, b, 25)), details };
}

function compareComponents(ref: Analysis, impl: Analysis): SectionScore {
  const details: string[] = [];
  const scores: number[] = [];
  for (const c of ref.components) {
    if (c.count === 0) continue;
    const other = impl.components.find((x) => x.kind === c.kind);
    if (!other || other.count === 0) {
      scores.push(0);
      details.push(`Reference has ${c.count} ${c.kind}(s); the implementation has none.`);
      continue;
    }
    const a = c.variants[0]?.style;
    const b = other.variants[0]?.style;
    if (!a || !b) {
      scores.push(1);
      continue;
    }
    const diffs = (Object.keys(a) as (keyof typeof a)[]).filter((k) => {
      const x = a[k];
      const y = b[k];
      if (typeof x === 'string' && typeof y === 'string' && k.toLowerCase().includes('color')) {
        const cx = parseColor(x);
        const cy = parseColor(y);
        return !(cx && cy && deltaE(cx, cy) <= 0.025);
      }
      return x !== y;
    });
    scores.push(1 - diffs.length / Object.keys(a).length);
    if (diffs.length > 0)
      details.push(`${c.kind}: dominant style differs in ${diffs.slice(0, 4).join(', ')}.`);
  }
  return { section: 'components', score: round(mean(scores)), details };
}

/** Diff two analyses. Pure: higher scores mean the implementation is closer to the reference. */
export function compareAnalyses(
  reference: Analysis,
  implementation: Analysis,
  labels: { reference: string; implementation: string },
): CompareReport {
  const sections = [
    compareColors(reference, implementation),
    compareTypography(reference, implementation),
    compareSpacing(reference, implementation),
    compareShapes(reference, implementation),
    compareLayout(reference, implementation),
    compareMotion(reference, implementation),
    compareComponents(reference, implementation),
  ];
  return {
    ...labels,
    overall: round(mean(sections.map((s) => s.score))),
    sections,
    screenshots: [],
    limits: [
      'Scores compare measured values, not how the page looks; screenshot similarity is a coarse extra signal.',
      'Matching is by role and by value within small tolerances, so a rename or reorder is not penalised.',
    ],
  };
}

/** Resolve a manifest path, refusing anything that leaves the output directory. */
function inside(dir: string, relative: string): string | null {
  const base = resolve(dir);
  const target = resolve(base, relative);
  return target.startsWith(`${base}${sep}`) ? target : null;
}

/** Screenshot similarity per viewport and colour scheme present in both output directories. */
export async function compareScreenshots(
  referenceDir: string,
  implementationDir: string,
): Promise<ScreenshotScore[]> {
  const load = async (dir: string) => {
    const file = join(dir, 'manifest.json');
    if (!existsSync(file)) return [];
    const parsed = ManifestSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));
    return parsed.success ? parsed.data.screenshots.filter((s) => s.page === 0) : [];
  };
  const [a, b] = await Promise.all([load(referenceDir), load(implementationDir)]);
  const results: ScreenshotScore[] = [];
  for (const shot of a) {
    const other = b.find((s) => s.viewport === shot.viewport && s.colorScheme === shot.colorScheme);
    if (!other) continue;
    const fileA = inside(referenceDir, shot.path);
    const fileB = inside(implementationDir, other.path);
    if (!fileA || !fileB || !existsSync(fileA) || !existsSync(fileB)) continue;
    const sim = compareRasters(
      decodePng(await readFile(fileA), shot.path),
      decodePng(await readFile(fileB), other.path),
    );
    results.push({
      viewport: shot.viewport,
      colorScheme: shot.colorScheme,
      score: sim.score,
      differingShare: sim.differingShare,
      resized: sim.resized,
    });
  }
  return results;
}

export function formatCompare(report: CompareReport): string {
  const pct = (n: number): string => `${Math.round(n * 100)}%`;
  const lines = [
    `Mimic Design compare: ${report.implementation} against reference ${report.reference}`,
    `Overall match: ${pct(report.overall)}`,
    '',
    ...report.sections.map((s) => `  ${s.section.padEnd(11)} ${pct(s.score).padStart(4)}`),
  ];
  if (report.screenshots.length > 0) {
    lines.push('', 'Screenshot similarity (coarse):');
    for (const s of report.screenshots) {
      lines.push(
        `  ${s.viewport}${s.colorScheme === 'dark' ? ' (dark)' : ''}: ${pct(s.score)}, ${pct(s.differingShare)} of the grid differs${s.resized ? ', sizes differ' : ''}`,
      );
    }
  }
  const details = report.sections.flatMap((s) => s.details.map((d) => `  ${s.section}: ${d}`));
  if (details.length > 0) lines.push('', 'Differences:', ...details);
  lines.push('', ...report.limits.map((l) => `note: ${l}`));
  return lines.join('\n');
}
