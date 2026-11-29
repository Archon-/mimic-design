import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { compareRasters, decodePng, dominantColors, resample } from '../../src/utils/png.ts';
import { encodePng } from '../helpers/png.ts';

const split = (x: number, y: number, w: number): [number, number, number] =>
  x < w / 2 ? [255, 255, 255] : y % 2 ? [37, 99, 235] : [37, 99, 235];

describe('png decoding', () => {
  it('round-trips pixels for each scanline filter', () => {
    for (const filter of [0, 1, 2]) {
      const file = encodePng(8, 4, (x, y) => [x * 30, y * 60, 200], filter);
      const img = decodePng(file);
      expect([img.width, img.height]).toEqual([8, 4]);
      const i = (2 * 8 + 5) * 4;
      expect([...img.data.slice(i, i + 4)]).toEqual([150, 120, 200, 255]);
    }
  });

  it('rejects files that are not PNG', () => {
    expect(() => decodePng(Buffer.from('not a png at all, definitely not a png'))).toThrow(
      /not a PNG/,
    );
  });

  it('refuses data that expands beyond the declared size', () => {
    const file = encodePng(1, 1, () => [0, 0, 0]);
    const bomb = Buffer.from(file);
    // Replace the IDAT payload with a stream that inflates to 8 MB of zeros.
    const idatAt = bomb.indexOf('IDAT');
    const length = bomb.readUInt32BE(idatAt - 4);
    const big = deflateSync(Buffer.alloc(8_000_000));
    const crcless = Buffer.concat([
      bomb.subarray(0, idatAt - 4),
      (() => {
        const l = Buffer.alloc(4);
        l.writeUInt32BE(big.length);
        return l;
      })(),
      Buffer.from('IDAT'),
      big,
      Buffer.alloc(4),
      bomb.subarray(idatAt + 4 + length + 4),
    ]);
    expect(() => decodePng(crcless)).toThrow(/corrupt or oversized/);
  });

  it('resamples by area average', () => {
    const img = decodePng(encodePng(4, 4, (x) => (x < 2 ? [0, 0, 0] : [255, 255, 255])));
    const small = resample(img, 1, 1);
    expect(small.data[0]).toBeGreaterThanOrEqual(127);
    expect(small.data[0]).toBeLessThanOrEqual(128);
  });
});

describe('screenshot similarity', () => {
  const a = decodePng(encodePng(120, 80, (x, y) => split(x, y, 120)));

  it('scores identical images 1 and different layouts lower', () => {
    expect(compareRasters(a, a).score).toBe(1);
    const other = decodePng(encodePng(120, 80, () => [20, 20, 20]));
    const result = compareRasters(a, other);
    expect(result.score).toBeLessThan(0.8);
    expect(result.differingShare).toBeGreaterThan(0.5);
  });

  it('compares different sizes on a shared grid', () => {
    const big = decodePng(encodePng(240, 160, (x, y) => split(x, y, 240)));
    const result = compareRasters(a, big);
    expect(result.resized).toBe(true);
    expect(result.score).toBeGreaterThan(0.95);
  });

  it('finds dominant colours', () => {
    const colors = dominantColors(a, 3);
    expect(colors[0]?.share).toBeGreaterThan(0.45);
    expect(colors.map((c) => c.hex)).toContain('#ffffff');
    expect(colors.map((c) => c.hex)).toContain('#2563eb');
  });
});
