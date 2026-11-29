import { inflateSync } from 'node:zlib';
import { MimicError } from '../errors.ts';

/** Decoded image: RGBA, 8 bits per channel, row-major. */
export interface Raster {
  width: number;
  height: number;
  data: Uint8Array;
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Refuse absurd images: a screenshot is at most a few thousand pixels per side. */
const MAX_PIXELS = 40_000_000;

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/**
 * Decode a non-interlaced 8-bit PNG (greyscale, RGB, palette, with or without alpha). This covers
 * what Playwright and common screenshot tools write. Other variants fail with a clear error.
 */
export function decodePng(file: Buffer, label = 'image'): Raster {
  if (file.length < 33 || !file.subarray(0, 8).equals(SIGNATURE)) {
    throw new MimicError('ARTIFACT_INVALID', `${label} is not a PNG file.`);
  }
  let width = 0;
  let height = 0;
  let colorType = -1;
  let palette: Buffer | null = null;
  let paletteAlpha: Buffer | null = null;
  const idat: Buffer[] = [];
  let offset = 8;
  while (offset + 12 <= file.length) {
    const length = file.readUInt32BE(offset);
    const type = file.toString('ascii', offset + 4, offset + 8);
    const body = file.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const depth = body[8];
      colorType = body[9] ?? -1;
      if (depth !== 8 || body[12] !== 0) {
        throw new MimicError(
          'ARTIFACT_INVALID',
          `${label}: only non-interlaced 8-bit PNG files are supported.`,
          'Re-save the screenshot as a standard PNG.',
        );
      }
    } else if (type === 'PLTE') palette = Buffer.from(body);
    else if (type === 'tRNS') paletteAlpha = Buffer.from(body);
    else if (type === 'IDAT') idat.push(Buffer.from(body));
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  if (width === 0 || height === 0 || width * height > MAX_PIXELS) {
    throw new MimicError('ARTIFACT_INVALID', `${label}: unsupported image size.`);
  }
  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[colorType];
  if (channels === undefined) {
    throw new MimicError('ARTIFACT_INVALID', `${label}: unsupported PNG colour type.`);
  }
  const stride = width * channels;
  const expected = (stride + 1) * height;
  let raw: Buffer;
  try {
    // Bound the output by the declared size so a small file cannot expand to gigabytes.
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expected });
  } catch {
    throw new MimicError('ARTIFACT_INVALID', `${label}: corrupt or oversized image data.`);
  }
  if (raw.length !== expected) {
    throw new MimicError('ARTIFACT_INVALID', `${label}: truncated image data.`);
  }
  const pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] ?? 0;
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const cur = raw[src + x] ?? 0;
      const left = x >= channels ? (pixels[dst + x - channels] ?? 0) : 0;
      const up = y > 0 ? (pixels[dst - stride + x] ?? 0) : 0;
      const upLeft = y > 0 && x >= channels ? (pixels[dst - stride + x - channels] ?? 0) : 0;
      let value: number;
      switch (filter) {
        case 0:
          value = cur;
          break;
        case 1:
          value = cur + left;
          break;
        case 2:
          value = cur + up;
          break;
        case 3:
          value = cur + ((left + up) >> 1);
          break;
        case 4:
          value = cur + paeth(left, up, upLeft);
          break;
        default:
          throw new MimicError('ARTIFACT_INVALID', `${label}: bad PNG filter ${filter}.`);
      }
      pixels[dst + x] = value & 0xff;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const p = i * channels;
    const o = i * 4;
    if (colorType === 6) data.set(pixels.subarray(p, p + 4), o);
    else if (colorType === 2)
      data.set([pixels[p] ?? 0, pixels[p + 1] ?? 0, pixels[p + 2] ?? 0, 255], o);
    else if (colorType === 0) data.set([pixels[p] ?? 0, pixels[p] ?? 0, pixels[p] ?? 0, 255], o);
    else if (colorType === 4)
      data.set([pixels[p] ?? 0, pixels[p] ?? 0, pixels[p] ?? 0, pixels[p + 1] ?? 255], o);
    else {
      const index = (pixels[p] ?? 0) * 3;
      if (!palette) throw new MimicError('ARTIFACT_INVALID', `${label}: palette missing.`);
      data.set(
        [
          palette[index] ?? 0,
          palette[index + 1] ?? 0,
          palette[index + 2] ?? 0,
          paletteAlpha?.[pixels[p] ?? 0] ?? 255,
        ],
        o,
      );
    }
  }
  return { width, height, data };
}

/** Box-resample to exactly `width` × `height` (area average, alpha composited on white). */
export function resample(src: Raster, width: number, height: number): Raster {
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor((y * src.height) / height);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * src.height) / height));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor((x * src.width) / width);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * src.width) / width));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * src.width + xx) * 4;
          const a = (src.data[i + 3] ?? 255) / 255;
          r += (src.data[i] ?? 0) * a + 255 * (1 - a);
          g += (src.data[i + 1] ?? 0) * a + 255 * (1 - a);
          b += (src.data[i + 2] ?? 0) * a + 255 * (1 - a);
          n++;
        }
      }
      const o = (y * width + x) * 4;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
      out[o + 3] = 255;
    }
  }
  return { width, height, data: out };
}

export interface Similarity {
  /** 0–1, 1 = identical after resampling to a shared grid. */
  score: number;
  /** Share of grid cells whose colour differs noticeably. */
  differingShare: number;
  /** Both images were resampled because their sizes differ. */
  resized: boolean;
  grid: { width: number; height: number };
}

/**
 * Perceptual-ish similarity of two screenshots. Both are resampled to the same coarse grid
 * (so small layout shifts and anti-aliasing do not dominate), then compared per cell in YIQ
 * space, the metric used by pixelmatch. It is a rough signal, not a visual regression test.
 */
export function compareRasters(a: Raster, b: Raster, gridWidth = 160): Similarity {
  const width = Math.min(gridWidth, a.width, b.width);
  const ratio = Math.min(a.height / a.width, b.height / b.width);
  const height = Math.max(1, Math.round(width * ratio));
  // Compare only the area both screenshots cover (top of the page, same aspect), not stretched.
  const crop = (r: Raster): Raster => {
    const h = Math.max(1, Math.round(r.width * ratio));
    return h >= r.height
      ? r
      : { width: r.width, height: h, data: r.data.subarray(0, r.width * h * 4) };
  };
  const ra = resample(crop(a), width, height);
  const rb = resample(crop(b), width, height);
  let total = 0;
  let differing = 0;
  const cells = width * height;
  for (let i = 0; i < cells; i++) {
    const o = i * 4;
    const dr = (ra.data[o] ?? 0) - (rb.data[o] ?? 0);
    const dg = (ra.data[o + 1] ?? 0) - (rb.data[o + 1] ?? 0);
    const db = (ra.data[o + 2] ?? 0) - (rb.data[o + 2] ?? 0);
    const y = dr * 0.29889531 + dg * 0.58662247 + db * 0.11448223;
    const iq = dr * 0.59597799 - dg * 0.2741761 - db * 0.32180189;
    const q = dr * 0.21147017 - dg * 0.52261711 + db * 0.31114694;
    const delta = 0.5053 * y * y + 0.299 * iq * iq + 0.1957 * q * q;
    const normalised = Math.min(1, delta / 35215);
    total += normalised;
    if (normalised > 0.01) differing++;
  }
  return {
    score: Math.round((1 - total / cells) * 1000) / 1000,
    differingShare: Math.round((differing / cells) * 1000) / 1000,
    resized: a.width !== b.width || a.height !== b.height,
    grid: { width, height },
  };
}

export interface QuantizedColor {
  hex: string;
  /** Share of sampled pixels (0–1). */
  share: number;
}

/** Most common colours of an image after snapping each channel to 16 levels. */
export function dominantColors(img: Raster, limit = 12): QuantizedColor[] {
  // Bucket by 16 levels per channel, then report the most common exact colour in each bucket so
  // flat UI colours come back exactly (anti-aliasing and gradients only add near-duplicates).
  const buckets = new Map<number, { n: number; exact: Map<number, number> }>();
  const step = Math.max(1, Math.floor(Math.sqrt((img.width * img.height) / 200_000)));
  let samples = 0;
  for (let y = 0; y < img.height; y += step) {
    for (let x = 0; x < img.width; x += step) {
      const i = (y * img.width + x) * 4;
      if ((img.data[i + 3] ?? 255) < 200) continue;
      const r = img.data[i] ?? 0;
      const g = img.data[i + 1] ?? 0;
      const b = img.data[i + 2] ?? 0;
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const bucket = buckets.get(key) ?? { n: 0, exact: new Map<number, number>() };
      bucket.n++;
      const exact = (r << 16) | (g << 8) | b;
      bucket.exact.set(exact, (bucket.exact.get(exact) ?? 0) + 1);
      buckets.set(key, bucket);
      samples++;
    }
  }
  return [...buckets.values()]
    .sort((p, q) => q.n - p.n)
    .slice(0, limit)
    .map((bucket) => {
      let best = 0;
      let bestCount = -1;
      for (const [value, count] of bucket.exact) {
        if (count > bestCount) {
          best = value;
          bestCount = count;
        }
      }
      return {
        hex: `#${best.toString(16).padStart(6, '0')}`,
        share: Math.round((bucket.n / Math.max(1, samples)) * 1000) / 1000,
      };
    });
}
