import { flattenTokens, type FlatToken } from '../schemas/dtcg.ts';
import { TOOL_NAME, TOOL_VERSION } from '../version.ts';

/**
 * Layer 4: DTCG token tree → CSS custom properties (`tokens.css`).
 *
 * Generated from tokens.json (not from the analysis) so that hand edits, approvals and
 * rejections in tokens.json are respected. Names follow Tailwind CSS v4 theme namespaces
 * (`--color-*`, `--font-*`, `--text-*`, `--spacing-*`, `--radius-*`, `--shadow-*`, `--ease-*`,
 * `--breakpoint-*`) so the block can be moved into `@theme` unchanged.
 */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** CSS variable name for a token path. */
export function cssVarName(path: string): string | null {
  const [group, ...rest] = path.split('.');
  const name = rest.join('-');
  switch (group) {
    case 'color': {
      const [sub, ...tail] = rest;
      if (sub === 'palette' || sub === 'semantic' || sub === 'dark')
        return `--color-${tail.join('-')}`;
      return `--color-${name}`;
    }
    case 'font': {
      const [sub, ...tail] = rest;
      if (sub === 'family') return `--font-${tail.join('-')}`;
      if (sub === 'weight') return `--font-weight-${tail.join('-')}`;
      return `--font-${name}`;
    }
    case 'typography':
      return `--text-${name}`;
    case 'spacing':
      return `--spacing-${name}`;
    case 'radius':
      return `--radius-${name}`;
    case 'border':
      return `--border-${name}`;
    case 'shadow':
      return `--shadow-${name}`;
    case 'duration':
      return `--duration-${name}`;
    case 'easing':
      return `--ease-${name}`;
    case 'breakpoint':
      return `--breakpoint-${name}`;
    case 'size':
      return `--size-${name}`;
    case 'component':
      // component.button.primary.background → --button-primary-background
      return `--${name}`;
    default:
      return group ? `--${group}-${name}` : null;
  }
}

function num(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10000) / 10000);
}

function dimension(v: unknown): string | null {
  if (isObj(v) && typeof v.value === 'number' && typeof v.unit === 'string') {
    return v.value === 0 ? '0' : `${num(v.value)}${v.unit}`;
  }
  return null;
}

function colorCss(v: unknown): string | null {
  if (!isObj(v) || !Array.isArray(v.components)) return null;
  const alpha = typeof v.alpha === 'number' ? v.alpha : 1;
  if (v.colorSpace === 'srgb' && typeof v.hex === 'string' && alpha >= 1)
    return v.hex.toLowerCase();
  if (v.colorSpace === 'srgb' && v.components.every((c) => typeof c === 'number')) {
    const [r, g, b] = v.components.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255));
    return `rgb(${r ?? 0} ${g ?? 0} ${b ?? 0} / ${num(alpha)})`;
  }
  const comps = v.components.map((c) => (c === 'none' ? 'none' : num(Number(c))));
  const space = String(v.colorSpace);
  const fn = ['hsl', 'hwb', 'lab', 'lch', 'oklab', 'oklch'].includes(space) ? space : null;
  const body = fn ? `${fn}(${comps.join(' ')}` : `color(${space} ${comps.join(' ')}`;
  return alpha < 1 ? `${body} / ${num(alpha)})` : `${body})`;
}

/** Serialise a token value to CSS. References become `var(--…)`. */
export function valueToCss(token: FlatToken, ref: (path: string) => string | null): string | null {
  const v = token.value;
  if (typeof v === 'string' && /^\{[^{}]+\}$/.test(v)) {
    const target = ref(v.slice(1, -1));
    return target ? `var(${target})` : null;
  }
  const inner = (x: unknown, type: string): string | null => {
    if (typeof x === 'string' && /^\{[^{}]+\}$/.test(x)) {
      const target = ref(x.slice(1, -1));
      return target ? `var(${target})` : null;
    }
    if (type === 'color') return colorCss(x);
    if (type === 'dimension') return dimension(x);
    return null;
  };
  switch (token.type) {
    case 'color':
      return colorCss(v);
    case 'dimension':
      return dimension(v);
    case 'duration':
      return isObj(v) && typeof v.value === 'number' ? `${num(v.value)}${String(v.unit)}` : null;
    case 'fontWeight':
    case 'number':
      return typeof v === 'number' || typeof v === 'string' ? String(v) : null;
    case 'fontFamily': {
      const list = Array.isArray(v) ? v : [v];
      return list
        .map((f) => String(f))
        .map((f) => (/^[a-z-]+$/i.test(f) ? f : `"${f.replace(/"/g, '')}"`))
        .join(', ');
    }
    case 'cubicBezier':
      return Array.isArray(v) ? `cubic-bezier(${v.map((n) => num(Number(n))).join(', ')})` : null;
    case 'border':
      if (!isObj(v)) return null;
      return [
        inner(v.width, 'dimension'),
        typeof v.style === 'string' ? v.style : 'solid',
        inner(v.color, 'color'),
      ]
        .filter(Boolean)
        .join(' ');
    case 'shadow': {
      const layers = Array.isArray(v) ? v : [v];
      return layers
        .map((l) => {
          if (!isObj(l)) return '';
          const parts = [
            l.inset === true ? 'inset' : '',
            inner(l.offsetX, 'dimension'),
            inner(l.offsetY, 'dimension'),
            inner(l.blur, 'dimension'),
            inner(l.spread, 'dimension'),
            inner(l.color, 'color'),
          ];
          return parts.filter(Boolean).join(' ');
        })
        .filter((s) => s !== '')
        .join(', ');
    }
    default:
      return null;
  }
}

function typographyLines(
  token: FlatToken,
  ref: (path: string) => string | null,
  name: string,
): string[] {
  const v = token.value;
  if (!isObj(v)) return [];
  const lines: string[] = [];
  const size =
    typeof v.fontSize === 'string'
      ? `var(${ref(v.fontSize.slice(1, -1)) ?? ''})`
      : dimension(v.fontSize);
  if (size) lines.push(`${name}: ${size};`);
  if (typeof v.lineHeight === 'number') lines.push(`${name}--line-height: ${num(v.lineHeight)};`);
  const ls = dimension(v.letterSpacing);
  if (ls && ls !== '0') lines.push(`${name}--letter-spacing: ${ls};`);
  if (typeof v.fontWeight === 'number' || typeof v.fontWeight === 'string') {
    lines.push(`${name}--font-weight: ${String(v.fontWeight)};`);
  }
  if (typeof v.fontFamily === 'string' && /^\{[^{}]+\}$/.test(v.fontFamily)) {
    const target = ref(v.fontFamily.slice(1, -1));
    if (target) lines.push(`${name}--font-family: var(${target});`);
  }
  return lines;
}

function comment(token: FlatToken): string {
  const e = token.extension;
  if (!e || e.status === 'normalized') return '';
  if (e.status === 'approved') return ' /* approved */';
  return ` /* inferred, confidence ${e.confidence} */`;
}

export interface Declaration {
  /** Token path, e.g. `color.semantic.primary`. */
  path: string;
  /** CSS custom property name. */
  name: string;
  /** Serialised value (references are `var(--…)`). */
  value: string;
  comment: string;
  /** Group heading used for comments in the output. */
  group: string;
}

/** CSS declarations for every non-rejected token, split into the light theme and dark overrides. */
export function collectDeclarations(tree: unknown): { light: Declaration[]; dark: Declaration[] } {
  const { tokens } = flattenTokens(tree);
  const active = tokens.filter((t) => t.extension?.status !== 'rejected');
  const byPath = new Map(active.map((t) => [t.path, t]));
  const ref = (path: string): string | null => (byPath.has(path) ? cssVarName(path) : null);
  const light: Declaration[] = [];
  const dark: Declaration[] = [];
  for (const t of active) {
    const name = cssVarName(t.path);
    if (!name) continue;
    const segments = t.path.split('.');
    const group = segments
      .slice(0, segments[0] === 'color' || segments[0] === 'font' ? 2 : 1)
      .join('.');
    const target = t.path.startsWith('color.dark.') ? dark : light;
    if (t.type === 'typography') {
      for (const line of typographyLines(t, ref, name)) {
        const [prop, ...rest] = line.replace(/;$/, '').split(': ');
        target.push({
          path: t.path,
          name: prop ?? name,
          value: rest.join(': '),
          comment: '',
          group,
        });
      }
      continue;
    }
    const css = valueToCss(t, ref);
    if (css === null || css === '') continue;
    target.push({ path: t.path, name, value: css, comment: comment(t), group });
  }
  return { light, dark };
}

export function buildCss(tree: unknown, sourceNote: string): string {
  const { light, dark } = collectDeclarations(tree);
  const root: string[] = [];
  let lastGroup = '';
  for (const d of light) {
    if (d.group !== lastGroup) {
      root.push('', `  /* ${d.group} */`);
      lastGroup = d.group;
    }
    root.push(`  ${d.name}: ${d.value};${d.comment}`);
  }
  const darkLines = dark.map((d) => `  ${d.name}: ${d.value};${d.comment}`);

  const out = [
    `/* Generated by ${TOOL_NAME} ${TOOL_VERSION} from tokens.json. ${sourceNote}`,
    ' * Names follow Tailwind CSS v4 theme namespaces; move the declarations into @theme to use them as utilities.',
    ' * Inferred tokens are proposals: confirm them before relying on them. */',
    ':root {',
    ...root.slice(1),
    '}',
  ];
  if (darkLines.length > 0) {
    out.push(
      '',
      '@media (prefers-color-scheme: dark) {',
      '  :root {',
      ...darkLines.map((l) => `  ${l}`),
      '  }',
      '}',
    );
  }
  return `${out.join('\n')}\n`;
}
