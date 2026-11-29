import type { Analysis } from '../schemas/analysis.ts';
import { deltaE, parseColor } from '../utils/color.ts';
import { FULL_RADIUS, type DesignSystem } from './system.ts';

export const AUDIT_CATEGORIES = ['color', 'font-family', 'font-size', 'spacing', 'radius'] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

export interface AuditFinding {
  category: AuditCategory;
  value: string;
  /** Element observations behind the value. */
  count: number;
  /** Share of the category's usage (0–1). */
  share: number;
  /** `warn` breaks the system; `info` is on the grid but not a named value. */
  severity: 'warn' | 'info';
  nearest: string | null;
  note: string;
}

export interface AuditCategoryResult {
  category: AuditCategory;
  /** False when the system defines no values for this category. */
  checked: boolean;
  /** Share of usage that sits on the system (0–1), `null` when unchecked. */
  adherence: number | null;
  values: number;
  offSystem: number;
}

export interface AuditReport {
  system: { source: string; kind: DesignSystem['kind'] };
  adherence: number | null;
  categories: AuditCategoryResult[];
  findings: AuditFinding[];
  limits: string[];
}

export interface AuditOptions {
  /** OKLab distance below which two colours count as the same (default 0.025). */
  colorTolerance?: number;
  /** Pixel tolerance for sizes, spacing and radii (default 0.5). */
  pxTolerance?: number;
  /** Findings kept per category (default 10). */
  maxFindings?: number;
}

const round = (n: number, digits = 3): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

function nearestNumber(value: number, options: number[]): number | null {
  let best: number | null = null;
  for (const o of options)
    if (best === null || Math.abs(o - value) < Math.abs(best - value)) best = o;
  return best;
}

interface Usage {
  value: string;
  count: number;
  weight: number;
}

/**
 * Compare what an implementation uses with the values a design system allows. Pure: both inputs
 * are already-measured data. Reports measured deviations; it does not say which side is right.
 */
export function auditImplementation(
  implementation: Analysis,
  system: DesignSystem,
  options: AuditOptions = {},
): AuditReport {
  const colorTolerance = options.colorTolerance ?? 0.025;
  const tolerance = options.pxTolerance ?? 0.5;
  const maxFindings = options.maxFindings ?? 10;
  const findings: AuditFinding[] = [];
  const categories: AuditCategoryResult[] = [];

  const evaluate = (
    category: AuditCategory,
    usages: Usage[],
    systemSize: number,
    judge: (u: Usage) => Pick<AuditFinding, 'severity' | 'nearest' | 'note'> | null,
  ): void => {
    if (systemSize === 0 || usages.length === 0) {
      categories.push({
        category,
        checked: false,
        adherence: null,
        values: usages.length,
        offSystem: 0,
      });
      return;
    }
    const total = usages.reduce((sum, u) => sum + u.weight, 0) || 1;
    let off = 0;
    const local: AuditFinding[] = [];
    for (const u of usages) {
      const verdict = judge(u);
      if (!verdict) continue;
      if (verdict.severity === 'warn') off += u.weight;
      local.push({
        category,
        value: u.value,
        count: u.count,
        share: round(u.weight / total),
        ...verdict,
      });
    }
    local.sort((a, b) => b.share - a.share);
    findings.push(...local.slice(0, maxFindings));
    categories.push({
      category,
      checked: true,
      adherence: round(1 - off / total),
      values: usages.length,
      offSystem: local.filter((f) => f.severity === 'warn').length,
    });
  };

  // Colours
  const systemColors = system.colors.flatMap((hex) => {
    const c = parseColor(hex);
    return c ? [{ hex, c }] : [];
  });
  evaluate(
    'color',
    implementation.colors.palette
      .filter((c) => c.alpha >= 0.5)
      .map((c) => ({ value: c.hex, count: c.count, weight: c.share })),
    systemColors.length,
    (u) => {
      const c = parseColor(u.value);
      if (!c) return null;
      let best: { hex: string; d: number } | null = null;
      for (const s of systemColors) {
        const d = deltaE(c, s.c);
        if (best === null || d < best.d) best = { hex: s.hex, d };
      }
      if (best && best.d <= colorTolerance) return null;
      return {
        severity: 'warn',
        nearest: best ? best.hex : null,
        note: best
          ? `Not in the system. Closest is ${best.hex} (distance ${round(best.d)}).`
          : 'Not in the system.',
      };
    },
  );

  // Font families
  const familySet = new Set(system.fontFamilies);
  evaluate(
    'font-family',
    implementation.typography.families.map((f) => ({
      value: f.family,
      count: f.count,
      weight: f.share,
    })),
    familySet.size,
    (u) =>
      familySet.has(u.value.toLowerCase())
        ? null
        : {
            severity: 'warn',
            nearest: system.fontFamilies[0] ?? null,
            note: `Not in the system's font families (${system.fontFamilies.slice(0, 3).join(', ')}).`,
          },
  );

  // Font sizes
  evaluate(
    'font-size',
    implementation.typography.styles.map((s) => ({
      value: `${s.fontSize}px`,
      count: s.count,
      weight: s.count,
    })),
    system.fontSizes.length,
    (u) => {
      const size = Number.parseFloat(u.value);
      if (system.fontSizes.some((s) => Math.abs(s - size) <= tolerance)) return null;
      const near = nearestNumber(size, system.fontSizes);
      return {
        severity: 'warn',
        nearest: near === null ? null : `${near}px`,
        note: 'Font size is not in the type scale.',
      };
    },
  );

  // Spacing
  const gridBase = system.spacingBase;
  evaluate(
    'spacing',
    implementation.spacing.scale
      .filter((s) => s.value > 0)
      .map((s) => ({ value: `${s.value}px`, count: s.count, weight: s.count })),
    system.spacing.length,
    (u) => {
      const v = Number.parseFloat(u.value);
      if (system.spacing.some((s) => Math.abs(s - v) <= tolerance)) return null;
      const near = nearestNumber(v, system.spacing);
      const onGrid =
        gridBase !== null &&
        gridBase > 0 &&
        Math.abs(v / gridBase - Math.round(v / gridBase)) < 0.01;
      return {
        severity: onGrid ? 'info' : 'warn',
        nearest: near === null ? null : `${near}px`,
        note: onGrid
          ? `On the ${gridBase}px grid but not a named spacing value.`
          : gridBase
            ? `Off the ${gridBase}px grid and not in the spacing scale.`
            : 'Not in the spacing scale.',
      };
    },
  );

  // Radii
  evaluate(
    'radius',
    implementation.shapes.radii.flatMap((r) =>
      r.px === null
        ? []
        : [{ value: r.px >= 999 ? 'full' : `${r.px}px`, count: r.count, weight: r.count }],
    ),
    system.radii.length,
    (u) => {
      const v = u.value === 'full' ? FULL_RADIUS : Number.parseFloat(u.value);
      if (system.radii.some((r) => Math.abs(r - v) <= tolerance)) return null;
      const near = nearestNumber(v, system.radii);
      return {
        severity: 'warn',
        nearest: near === null ? null : near === FULL_RADIUS ? 'full' : `${near}px`,
        note: 'Corner radius is not in the system.',
      };
    },
  );

  const checked = categories.filter((c) => c.adherence !== null);
  const adherence =
    checked.length === 0
      ? null
      : round(checked.reduce((sum, c) => sum + (c.adherence ?? 0), 0) / checked.length);
  return {
    system: { source: system.source, kind: system.kind },
    adherence,
    categories,
    findings,
    limits: [
      'Compares computed values only: component structure, layout and content are not audited.',
      'Colours within a small perceptual distance of a system colour count as on-system.',
      ...(system.kind === 'design-md'
        ? [
            'The system is read from DESIGN.md front matter: only colors, typography, rounded and spacing are checked.',
          ]
        : []),
    ],
  };
}

export function formatAudit(report: AuditReport, implementation: string): string {
  const pct = (n: number | null): string => (n === null ? 'n/a' : `${Math.round(n * 100)}%`);
  const lines = [
    `Mimic Design audit: ${implementation} against ${report.system.source} (${report.system.kind})`,
    `System adherence: ${pct(report.adherence)}`,
    '',
    ...report.categories.map((c) =>
      c.checked
        ? `  ${c.category.padEnd(12)} ${pct(c.adherence).padStart(4)} on system | ${c.offSystem} off-system of ${c.values}`
        : `  ${c.category.padEnd(12)} not checked (the system defines none)`,
    ),
  ];
  if (report.findings.length > 0) {
    lines.push('', 'Findings (share of usage):');
    for (const f of report.findings) {
      lines.push(
        `  ${f.severity === 'warn' ? 'warn' : 'info'} ${f.category} ${f.value} (${Math.round(f.share * 100)}%, ${f.count}×): ${f.note}`,
      );
    }
  } else {
    lines.push('', 'No deviations found.');
  }
  lines.push('', ...report.limits.map((l) => `note: ${l}`));
  return lines.join('\n');
}
