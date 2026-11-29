/** Deterministic scale names used by exporters. */

const SIZE_LADDER = ['3xs', '2xs', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl'];
const DURATION_LADDER = ['fastest', 'faster', 'fast', 'normal', 'slow', 'slower', 'slowest'];
const BREAKPOINT_NAMES = ['sm', 'md', 'lg', 'xl', '2xl'];

function centered(ladder: string[], center: number, n: number): string[] {
  const count = Math.min(n, ladder.length);
  const start = Math.max(0, Math.min(center - Math.floor(count / 2), ladder.length - count));
  return ladder.slice(start, start + count);
}

/** Names for `n` ascending steps, centred on `md` (1 → md; 3 → sm, md, lg; …). Max 12. */
export function sizeNames(n: number): string[] {
  return centered(SIZE_LADDER, 4, n);
}

/** Names for `n` ascending durations, centred on `normal`. Max 7. */
export function durationNames(n: number): string[] {
  return centered(DURATION_LADDER, 3, n);
}

/** Tailwind-like breakpoint names for up to five ascending widths, else `bp-<px>`. */
export function breakpointNames(widths: number[]): string[] {
  return widths.length <= BREAKPOINT_NAMES.length
    ? BREAKPOINT_NAMES.slice(0, widths.length)
    : widths.map((w) => `bp-${Math.round(w)}`);
}

const WEIGHT_NAMES: Record<number, string> = {
  100: 'thin',
  200: 'extralight',
  300: 'light',
  400: 'regular',
  500: 'medium',
  600: 'semibold',
  700: 'bold',
  800: 'extrabold',
  900: 'black',
};

export function weightName(weight: number): string {
  return WEIGHT_NAMES[weight] ?? `w${weight}`;
}

/** DTCG names must not contain `.`, `{`, `}` and must not start with `$`. */
export function tokenName(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[.{}$]/g, '-')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned === '' ? 'token' : cleaned;
}
