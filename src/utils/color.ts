/**
 * Colour parsing, conversion and comparison.
 *
 * Parses the colour syntaxes browsers return from `getComputedStyle` (and common authored
 * syntaxes) into sRGB, and provides OKLab/OKLCH conversion for perceptual clustering and naming,
 * plus WCAG 2.x contrast.
 */

/** sRGB colour with channels in 0..1 (may be out of gamut before clamping) and alpha in 0..1. */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface Oklab {
  l: number;
  a: number;
  b: number;
}

export interface Oklch {
  l: number;
  c: number;
  /** Hue in degrees [0, 360). `null` for achromatic colours. */
  h: number | null;
}

type Vec3 = [number, number, number];

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

// ---------------------------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------------------------

/** Parse a CSS colour string. Returns `null` for unsupported or invalid input. */
export function parseColor(input: string): Rgba | null {
  const value = input.trim().toLowerCase();
  if (value === '') return null;
  if (value === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (value.startsWith('#')) return parseHex(value);

  const match = /^([a-z-]+)\((.*)\)$/s.exec(value);
  if (!match) return null;
  const fn = match[1] ?? '';
  const body = match[2] ?? '';
  const parsed = parseArguments(body);
  if (!parsed) return null;
  const { channels, alpha } = parsed;

  switch (fn) {
    case 'rgb':
    case 'rgba':
      return fromRgbFunction(channels, alpha);
    case 'hsl':
    case 'hsla':
      return fromHsl(channels, alpha);
    case 'hwb':
      return fromHwb(channels, alpha);
    case 'lab':
      return fromLab(channels, alpha);
    case 'lch':
      return fromLch(channels, alpha);
    case 'oklab':
      return fromOklabFunction(channels, alpha);
    case 'oklch':
      return fromOklchFunction(channels, alpha);
    case 'color':
      return fromColorFunction(channels, alpha);
    default:
      return null;
  }
}

function parseHex(value: string): Rgba | null {
  const hex = value.slice(1);
  if (!/^[0-9a-f]+$/.test(hex)) return null;
  const expand = (s: string): string =>
    s
      .split('')
      .map((c) => c + c)
      .join('');
  let full: string;
  if (hex.length === 3 || hex.length === 4) full = expand(hex);
  else if (hex.length === 6 || hex.length === 8) full = hex;
  else return null;
  const n = (i: number): number => parseInt(full.slice(i, i + 2), 16) / 255;
  return { r: n(0), g: n(2), b: n(4), a: full.length === 8 ? n(6) : 1 };
}

interface ParsedArguments {
  /** Raw channel tokens (first is the colour space name for `color()`). */
  channels: string[];
  alpha: string | null;
}

function parseArguments(body: string): ParsedArguments | null {
  if (/[()]/.test(body)) return null; // nested functions (calc, var) are not resolved here
  let main = body;
  let alpha: string | null = null;
  const slash = body.indexOf('/');
  if (slash !== -1) {
    main = body.slice(0, slash);
    alpha = body.slice(slash + 1).trim();
  }
  const channels = main
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter((s) => s !== '');
  // Legacy comma syntax carries alpha as the fourth comma-separated argument.
  if (alpha === null && body.includes(',') && channels.length === 4) {
    alpha = channels.pop() ?? null;
  }
  return { channels, alpha };
}

/** Parse a number or percentage. `percentScale` maps 100% to that value. `none` → 0. */
function num(token: string | undefined, percentScale: number): number | null {
  if (token === undefined) return null;
  if (token === 'none') return 0;
  if (token.endsWith('%')) {
    const n = Number(token.slice(0, -1));
    return Number.isFinite(n) ? (n / 100) * percentScale : null;
  }
  const n = Number(token);
  return Number.isFinite(n) ? n : null;
}

function hue(token: string | undefined): number | null {
  if (token === undefined) return null;
  if (token === 'none') return 0;
  const m = /^(-?[\d.e+-]+)(deg|grad|rad|turn)?$/.exec(token);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  switch (m[2]) {
    case 'grad':
      return n * 0.9;
    case 'rad':
      return (n * 180) / Math.PI;
    case 'turn':
      return n * 360;
    default:
      return n;
  }
}

function parseAlpha(token: string | null): number | null {
  if (token === null) return 1;
  const a = num(token, 1);
  return a === null ? null : clamp01(a);
}

function fromRgbFunction(ch: string[], alphaToken: string | null): Rgba | null {
  if (ch.length !== 3) return null;
  const [r, g, b] = ch.map((t) => num(t, 255));
  const a = parseAlpha(alphaToken);
  if (r == null || g == null || b == null || a === null) return null;
  return { r: r / 255, g: g / 255, b: b / 255, a };
}

function fromHsl(ch: string[], alphaToken: string | null): Rgba | null {
  if (ch.length !== 3) return null;
  const h = hue(ch[0]);
  const s = num(ch[1], 100);
  const l = num(ch[2], 100);
  const a = parseAlpha(alphaToken);
  if (h === null || s === null || l === null || a === null) return null;
  const [r, g, b] = hslToRgb(h, s / 100, l / 100);
  return { r, g, b, a };
}

function hslToRgb(h: number, s: number, l: number): Vec3 {
  const hh = (((h % 360) + 360) % 360) / 30;
  const k = (n: number): number => (n + hh) % 12;
  const am = s * Math.min(l, 1 - l);
  const f = (n: number): number => l - am * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)];
}

function fromHwb(ch: string[], alphaToken: string | null): Rgba | null {
  if (ch.length !== 3) return null;
  const h = hue(ch[0]);
  const w0 = num(ch[1], 100);
  const b0 = num(ch[2], 100);
  const a = parseAlpha(alphaToken);
  if (h === null || w0 === null || b0 === null || a === null) return null;
  const w = w0 / 100;
  const bl = b0 / 100;
  if (w + bl >= 1) {
    const gray = w / (w + bl);
    return { r: gray, g: gray, b: gray, a };
  }
  const [r, g, b] = hslToRgb(h, 1, 0.5).map((c) => c * (1 - w - bl) + w) as Vec3;
  return { r, g, b, a };
}

function fromLab(ch: string[], alphaToken: string | null): Rgba | null {
  if (ch.length !== 3) return null;
  const l = num(ch[0], 100);
  const A = num(ch[1], 125);
  const B = num(ch[2], 125);
  const a = parseAlpha(alphaToken);
  if (l === null || A === null || B === null || a === null) return null;
  return withAlpha(linearToSrgb(xyzD65ToLinearSrgb(d50ToD65(labToXyzD50([l, A, B])))), a);
}

function fromLch(ch: string[], alphaToken: string | null): Rgba | null {
  if (ch.length !== 3) return null;
  const l = num(ch[0], 100);
  const c = num(ch[1], 150);
  const h = hue(ch[2]);
  const a = parseAlpha(alphaToken);
  if (l === null || c === null || h === null || a === null) return null;
  const rad = (h * Math.PI) / 180;
  const lab: Vec3 = [l, c * Math.cos(rad), c * Math.sin(rad)];
  return withAlpha(linearToSrgb(xyzD65ToLinearSrgb(d50ToD65(labToXyzD50(lab)))), a);
}

function fromOklabFunction(ch: string[], alphaToken: string | null): Rgba | null {
  if (ch.length !== 3) return null;
  const l = num(ch[0], 1);
  const A = num(ch[1], 0.4);
  const B = num(ch[2], 0.4);
  const a = parseAlpha(alphaToken);
  if (l === null || A === null || B === null || a === null) return null;
  return { ...oklabToRgb({ l, a: A, b: B }), a };
}

function fromOklchFunction(ch: string[], alphaToken: string | null): Rgba | null {
  if (ch.length !== 3) return null;
  const l = num(ch[0], 1);
  const c = num(ch[1], 0.4);
  const h = hue(ch[2]);
  const a = parseAlpha(alphaToken);
  if (l === null || c === null || h === null || a === null) return null;
  const rad = (h * Math.PI) / 180;
  return { ...oklabToRgb({ l, a: c * Math.cos(rad), b: c * Math.sin(rad) }), a };
}

function fromColorFunction(ch: string[], alphaToken: string | null): Rgba | null {
  if (ch.length !== 4) return null;
  const space = ch[0];
  const values = ch.slice(1).map((t) => num(t, 1));
  const a = parseAlpha(alphaToken);
  if (values.some((v) => v === null) || a === null) return null;
  const v = values as Vec3;
  switch (space) {
    case 'srgb':
      return withAlpha(v, a);
    case 'srgb-linear':
      return withAlpha(linearToSrgb(v), a);
    case 'display-p3':
      return withAlpha(
        linearToSrgb(xyzD65ToLinearSrgb(mul(P3_TO_XYZ, v.map(srgbToLinear1) as Vec3))),
        a,
      );
    case 'rec2020':
      return withAlpha(
        linearToSrgb(xyzD65ToLinearSrgb(mul(REC2020_TO_XYZ, v.map(rec2020ToLinear) as Vec3))),
        a,
      );
    case 'xyz':
    case 'xyz-d65':
      return withAlpha(linearToSrgb(xyzD65ToLinearSrgb(v)), a);
    case 'xyz-d50':
      return withAlpha(linearToSrgb(xyzD65ToLinearSrgb(d50ToD65(v))), a);
    default:
      return null;
  }
}

function withAlpha([r, g, b]: Vec3, a: number): Rgba {
  return { r, g, b, a };
}

// ---------------------------------------------------------------------------------------------
// Conversion
// ---------------------------------------------------------------------------------------------

function srgbToLinear1(c: number): number {
  const s = Math.sign(c);
  const abs = Math.abs(c);
  return abs <= 0.04045 ? c / 12.92 : s * ((abs + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb1(c: number): number {
  const s = Math.sign(c);
  const abs = Math.abs(c);
  return abs <= 0.0031308 ? c * 12.92 : s * (1.055 * abs ** (1 / 2.4) - 0.055);
}

function linearToSrgb(v: Vec3): Vec3 {
  return v.map(linearToSrgb1) as Vec3;
}

function rec2020ToLinear(c: number): number {
  const alpha = 1.09929682680944;
  const beta = 0.018053968510807;
  const abs = Math.abs(c);
  return abs < beta * 4.5 ? c / 4.5 : Math.sign(c) * ((abs + alpha - 1) / alpha) ** (1 / 0.45);
}

type Mat3 = [Vec3, Vec3, Vec3];

function mul(m: Mat3, v: Vec3): Vec3 {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ];
}

const XYZ_TO_LINEAR_SRGB: Mat3 = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];
const P3_TO_XYZ: Mat3 = [
  [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
  [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
  [0, 0.04511338185890264, 1.043944368900976],
];
const REC2020_TO_XYZ: Mat3 = [
  [0.6369580483012914, 0.14461690358620832, 0.1688809751641721],
  [0.2627002120112671, 0.6779980715188708, 0.05930171646986196],
  [0, 0.028072693049087428, 1.060985057710791],
];
const D50_TO_D65: Mat3 = [
  [0.955473421488075, -0.02309845494876471, 0.06325924320057072],
  [-0.0283697093338637, 1.0099953980813041, 0.021041441191917323],
  [0.012314014864481998, -0.020507649298898964, 1.330365926242124],
];

function xyzD65ToLinearSrgb(v: Vec3): Vec3 {
  return mul(XYZ_TO_LINEAR_SRGB, v);
}

function d50ToD65(v: Vec3): Vec3 {
  return mul(D50_TO_D65, v);
}

function labToXyzD50([l, a, b]: Vec3): Vec3 {
  const k = 24389 / 27;
  const e = 216 / 24389;
  const fy = (l + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;
  const xr = fx ** 3 > e ? fx ** 3 : (116 * fx - 16) / k;
  const yr = l > k * e ? ((l + 16) / 116) ** 3 : l / k;
  const zr = fz ** 3 > e ? fz ** 3 : (116 * fz - 16) / k;
  return [(xr * 0.3457) / 0.3585, yr, (zr * (1 - 0.3457 - 0.3585)) / 0.3585];
}

export function rgbToOklab({ r, g, b }: Pick<Rgba, 'r' | 'g' | 'b'>): Oklab {
  const lr = srgbToLinear1(r);
  const lg = srgbToLinear1(g);
  const lb = srgbToLinear1(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

export function oklabToRgb({ l, a, b }: Oklab): Pick<Rgba, 'r' | 'g' | 'b'> {
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    r: linearToSrgb1(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
    g: linearToSrgb1(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
    b: linearToSrgb1(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_),
  };
}

export function oklabToOklch({ l, a, b }: Oklab): Oklch {
  const c = Math.sqrt(a * a + b * b);
  if (c < 1e-4) return { l, c: 0, h: null };
  const h = (Math.atan2(b, a) * 180) / Math.PI;
  return { l, c, h: (h + 360) % 360 };
}

export function rgbToOklch(color: Pick<Rgba, 'r' | 'g' | 'b'>): Oklch {
  return oklabToOklch(rgbToOklab(color));
}

// ---------------------------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------------------------

/** Clamp to the sRGB gamut. */
export function clampRgb(c: Rgba): Rgba {
  return { r: clamp01(c.r), g: clamp01(c.g), b: clamp01(c.b), a: clamp01(c.a) };
}

/** Six-digit lowercase hex (alpha discarded). */
export function toHex(c: Pick<Rgba, 'r' | 'g' | 'b'>): string {
  const h = (n: number): string =>
    Math.round(clamp01(n) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

/** CSS colour string: hex when opaque, otherwise `rgb(r g b / a)`. */
export function toCss(c: Rgba): string {
  const a = Math.round(clamp01(c.a) * 1000) / 1000;
  if (a >= 1) return toHex(c);
  const ch = (n: number): number => Math.round(clamp01(n) * 255);
  return `rgb(${ch(c.r)} ${ch(c.g)} ${ch(c.b)} / ${a})`;
}

export function formatOklch(o: Oklch): string {
  const l = Math.round(o.l * 1000) / 1000;
  const c = Math.round(o.c * 1000) / 1000;
  const h = o.h === null ? 0 : Math.round(o.h * 10) / 10;
  return `oklch(${l} ${c} ${h})`;
}

// ---------------------------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------------------------

/** Euclidean distance in OKLab (ΔE_OK). ~0.02 is a just-noticeable difference. */
export function deltaE(a: Pick<Rgba, 'r' | 'g' | 'b'>, b: Pick<Rgba, 'r' | 'g' | 'b'>): number {
  const x = rgbToOklab(a);
  const y = rgbToOklab(b);
  return Math.sqrt((x.l - y.l) ** 2 + (x.a - y.a) ** 2 + (x.b - y.b) ** 2);
}

/** Composite a (possibly translucent) colour over an opaque backdrop. */
export function composite(fg: Rgba, bg: Rgba): Rgba {
  const a = clamp01(fg.a);
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

/** WCAG 2.x relative luminance. */
export function relativeLuminance(c: Pick<Rgba, 'r' | 'g' | 'b'>): number {
  const [r, g, b] = [c.r, c.g, c.b].map((v) => srgbToLinear1(clamp01(v))) as Vec3;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio (1..21). The foreground is composited over the background first. */
export function contrastRatio(fg: Rgba, bg: Rgba): number {
  const opaqueBg = bg.a < 1 ? composite(bg, { r: 1, g: 1, b: 1, a: 1 }) : bg;
  const f = relativeLuminance(composite(fg, opaqueBg));
  const b = relativeLuminance(opaqueBg);
  const [hi, lo] = f > b ? [f, b] : [b, f];
  return (hi + 0.05) / (lo + 0.05);
}

// ---------------------------------------------------------------------------------------------
// Naming
// ---------------------------------------------------------------------------------------------

const HUE_FAMILIES: [string, number][] = [
  ['rose', 12],
  ['red', 27],
  ['orange', 50],
  ['amber', 72],
  ['yellow', 95],
  ['lime', 125],
  ['green', 145],
  ['teal', 180],
  ['cyan', 210],
  ['sky', 232],
  ['blue', 260],
  ['indigo', 277],
  ['violet', 292],
  ['purple', 305],
  ['fuchsia', 322],
  ['pink', 350],
];

const LIGHTNESS_STEPS: [number, number][] = [
  [50, 0.97],
  [100, 0.94],
  [200, 0.89],
  [300, 0.82],
  [400, 0.72],
  [500, 0.64],
  [600, 0.56],
  [700, 0.49],
  [800, 0.42],
  [900, 0.36],
  [950, 0.26],
];

/** Chroma below which a colour is treated as neutral. */
export const NEUTRAL_CHROMA = 0.05;

export function hueFamily(h: number): string {
  let best = HUE_FAMILIES[0]?.[0] ?? 'red';
  let bestDist = Infinity;
  for (const [name, center] of HUE_FAMILIES) {
    const d = Math.min(Math.abs(h - center), 360 - Math.abs(h - center));
    if (d < bestDist) {
      bestDist = d;
      best = name;
    }
  }
  return best;
}

export function lightnessStep(l: number): number {
  let best = 500;
  let bestDist = Infinity;
  for (const [step, ref] of LIGHTNESS_STEPS) {
    const d = Math.abs(l - ref);
    if (d < bestDist) {
      bestDist = d;
      best = step;
    }
  }
  return best;
}

/** Deterministic descriptive name such as `blue-600`, `neutral-100`, `white`, `black`. */
export function colorName(c: Pick<Rgba, 'r' | 'g' | 'b'>): string {
  const hex = toHex(c);
  if (hex === '#ffffff') return 'white';
  if (hex === '#000000') return 'black';
  const o = rgbToOklch(c);
  const step = lightnessStep(o.l);
  // Light tints keep their hue name (blue-100) even at low chroma; mid/dark greys do not.
  const neutral = o.c < 0.02 || (o.c < NEUTRAL_CHROMA && o.l < 0.85);
  if (neutral || o.h === null) return `neutral-${step}`;
  return `${hueFamily(o.h)}-${step}`;
}

export function isChromatic(c: Pick<Rgba, 'r' | 'g' | 'b'>): boolean {
  return rgbToOklch(c).c >= NEUTRAL_CHROMA;
}
