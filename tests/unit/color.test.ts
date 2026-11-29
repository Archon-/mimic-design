import { describe, expect, it } from 'vitest';
import {
  colorName,
  composite,
  contrastRatio,
  deltaE,
  isChromatic,
  parseColor,
  rgbToOklch,
  toCss,
  toHex,
} from '../../src/utils/color.ts';

const hex = (input: string): string | null => {
  const c = parseColor(input);
  return c ? toHex(c) : null;
};

describe('parseColor', () => {
  it.each([
    ['#2563eb', '#2563eb'],
    ['#fff', '#ffffff'],
    ['#ffff', '#ffffff'],
    ['#2563ebcc', '#2563eb'],
    ['rgb(37, 99, 235)', '#2563eb'],
    ['rgba(37, 99, 235, 0.5)', '#2563eb'],
    ['rgb(37 99 235 / 50%)', '#2563eb'],
    ['rgb(100%, 0%, 0%)', '#ff0000'],
    ['hsl(0, 100%, 50%)', '#ff0000'],
    ['hsl(120deg 100% 25%)', '#008000'],
    ['hsl(0.5turn 100% 50%)', '#00ffff'],
    ['hwb(0 0% 0%)', '#ff0000'],
    ['color(srgb 1 0 0)', '#ff0000'],
    ['color(srgb-linear 1 1 1)', '#ffffff'],
    ['oklch(0.6279 0.2577 29.23)', '#ff0000'],
    ['oklab(1 0 0)', '#ffffff'],
    ['lab(54.29% 80.82 69.91)', '#ff0000'],
    ['lch(54.29 106.84 40.85)', '#ff0000'],
  ])('%s → %s', (input, expected) => {
    expect(hex(input)).toBe(expected);
  });

  it('keeps alpha', () => {
    expect(parseColor('rgba(0, 0, 0, 0.1)')?.a).toBeCloseTo(0.1);
    expect(parseColor('#00000080')?.a).toBeCloseTo(128 / 255);
    expect(parseColor('oklch(0.5 0.1 200 / 25%)')?.a).toBeCloseTo(0.25);
    expect(parseColor('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  it('maps display-p3 into sRGB', () => {
    const c = parseColor('color(display-p3 1 0 0)');
    expect(c).not.toBeNull();
    expect(c!.r).toBeGreaterThan(1); // out of sRGB gamut before clamping
    expect(toHex(c!)).toBe('#ff0000');
  });

  it.each([
    '',
    'blue',
    '#12',
    '#ggg',
    'rgb(1, 2)',
    'var(--x)',
    'rgb(calc(1) 2 3)',
    'color(foo 1 2 3)',
  ])('rejects %j', (input) => {
    expect(parseColor(input)).toBeNull();
  });
});

describe('conversion and comparison', () => {
  it('formats CSS with alpha only when translucent', () => {
    expect(toCss({ r: 1, g: 0, b: 0, a: 1 })).toBe('#ff0000');
    expect(toCss({ r: 0, g: 0, b: 0, a: 0.1 })).toBe('rgb(0 0 0 / 0.1)');
  });

  it('computes WCAG contrast', () => {
    const black = parseColor('#000')!;
    const white = parseColor('#fff')!;
    expect(contrastRatio(black, white)).toBeCloseTo(21, 1);
    expect(contrastRatio(parseColor('#767676')!, white)).toBeCloseTo(4.54, 1);
    // Translucent foregrounds are composited over the background first.
    expect(contrastRatio(parseColor('rgba(0,0,0,0)')!, white)).toBeCloseTo(1, 5);
  });

  it('composites translucent colours', () => {
    expect(toHex(composite({ r: 0, g: 0, b: 0, a: 0.5 }, { r: 1, g: 1, b: 1, a: 1 }))).toBe(
      '#808080',
    );
  });

  it('measures perceptual distance', () => {
    expect(deltaE(parseColor('#ffffff')!, parseColor('#fefefe')!)).toBeLessThan(0.008);
    expect(deltaE(parseColor('#ffffff')!, parseColor('#f8fafc')!)).toBeGreaterThan(0.008);
    expect(deltaE(parseColor('#000000')!, parseColor('#ffffff')!)).toBeCloseTo(1, 2);
  });

  it('reports OKLCH with null hue for greys', () => {
    expect(rgbToOklch(parseColor('#808080')!).h).toBeNull();
    expect(rgbToOklch(parseColor('#2563eb')!).h).toBeGreaterThan(250);
  });
});

describe('colorName', () => {
  it.each([
    ['#ffffff', 'white'],
    ['#000000', 'black'],
    ['#2563eb', 'blue-600'],
    ['#ea580c', 'orange-500'],
    ['#0f172a', 'neutral-950'],
    ['#e5e7eb', 'neutral-100'],
    ['#dbeafe', 'blue-100'],
  ])('%s → %s', (input, expected) => {
    expect(colorName(parseColor(input)!)).toBe(expected);
  });

  it('separates saturated from neutral colours', () => {
    expect(isChromatic(parseColor('#2563eb')!)).toBe(true);
    expect(isChromatic(parseColor('#475569')!)).toBe(false);
  });
});
