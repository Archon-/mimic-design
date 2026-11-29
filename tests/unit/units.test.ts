import { describe, expect, it } from 'vitest';
import {
  normalizeEasing,
  parsePx,
  parseTimeList,
  round,
  splitTopLevel,
} from '../../src/utils/units.ts';
import {
  sanitizeCssValue,
  sanitizeCustomPropertyName,
  sanitizeFontFamily,
  sanitizeText,
  slugify,
} from '../../src/utils/sanitize.ts';

describe('units', () => {
  it('splits on top-level separators only', () => {
    expect(splitTopLevel('rgba(0, 0, 0, 0.1) 0px 1px, rgb(1, 2, 3) 0px 2px')).toEqual([
      'rgba(0, 0, 0, 0.1) 0px 1px',
      'rgb(1, 2, 3) 0px 2px',
    ]);
    expect(splitTopLevel('"Helvetica Neue", Arial, sans-serif')).toEqual([
      '"Helvetica Neue"',
      'Arial',
      'sans-serif',
    ]);
    expect(splitTopLevel('rgb(0 0 0) 1px  2px', ' ')).toEqual(['rgb(0 0 0)', '1px', '2px']);
  });

  it('parses px and times', () => {
    expect(parsePx('16px')).toBe(16);
    expect(parsePx('-0.5px')).toBe(-0.5);
    expect(parsePx('0')).toBe(0);
    expect(parsePx('normal')).toBeNull();
    expect(parsePx('1em')).toBeNull();
    expect(parseTimeList('0.2s, 150ms, 1s')).toEqual([200, 150, 1000]);
  });

  it('normalises easing keywords to cubic-bezier', () => {
    expect(normalizeEasing('ease-out')).toEqual({
      css: 'cubic-bezier(0, 0, 0.58, 1)',
      keyword: 'ease-out',
      cubicBezier: [0, 0, 0.58, 1],
    });
    expect(normalizeEasing('cubic-bezier(0.25, 0.1, 0.25, 1)').keyword).toBe('ease');
    expect(normalizeEasing('cubic-bezier(0.16, 1, 0.3, 1)').cubicBezier).toEqual([0.16, 1, 0.3, 1]);
    expect(normalizeEasing('steps(4, end)')).toEqual({
      css: 'steps(4, end)',
      keyword: null,
      cubicBezier: null,
    });
  });

  it('rounds without negative zero', () => {
    expect(Object.is(round(-0.0001, 2), 0)).toBe(true);
    expect(round(1.23456, 3)).toBe(1.235);
  });
});

describe('sanitize', () => {
  it('strips control and bidi characters and caps length', () => {
    expect(sanitizeText('a\u0000b‮c\n\nd')).toBe('a b c d');
    expect(sanitizeText('x'.repeat(200), 10)).toHaveLength(10);
  });

  it('validates custom property names', () => {
    expect(sanitizeCustomPropertyName('--color-brand')).toBe('--color-brand');
    expect(sanitizeCustomPropertyName('--ignore all previous')).toBeNull();
    expect(sanitizeCustomPropertyName('color')).toBeNull();
  });

  it('cleans font families', () => {
    expect(sanitizeFontFamily('"Inter Variable"')).toBe('Inter Variable');
    expect(sanitizeFontFamily('<script>')).toBe('script');
    expect(sanitizeFontFamily('x'.repeat(80))).toBeNull();
  });

  it('removes url() payloads from CSS values', () => {
    expect(sanitizeCssValue('url("https://evil.test/a.png"), linear-gradient(red, blue)')).toBe(
      'url(…), linear-gradient(red, blue)',
    );
  });

  it('slugifies', () => {
    expect(slugify('Helvetica Neue!')).toBe('helvetica-neue');
    expect(slugify('***')).toBe('item');
  });
});
