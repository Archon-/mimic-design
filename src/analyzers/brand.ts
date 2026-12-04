import {
  color,
  isTransparent,
  px,
  styledElements,
  type StyledElement,
} from '../extractors/context.ts';
import type { RawCapture } from '../schemas/raw.ts';
import { deltaE, isChromatic, parseColor } from '../utils/color.ts';
import { dominantColors, type Raster } from '../utils/png.ts';
import type { BrandColor } from './semantics.ts';

/**
 * Brand colour from the logo area, without copying the logo.
 *
 * The logo is located from captured element boxes only (no text, no image URLs): the top-left
 * image or SVG in the header/navigation, or a short, large text link there (a wordmark). For an
 * image logo the caller samples the pixels inside that box from the screenshot it already has and
 * keeps only the dominant saturated colour. Nothing is downloaded, and no pixels are stored.
 */

export type LogoCandidate =
  | { kind: 'image'; box: { x: number; y: number; w: number; h: number }; behind: string }
  | { kind: 'text'; color: string };

const IMAGE_TAGS = new Set(['img', 'svg', 'picture']);

function inMasthead(e: StyledElement, byIndex: StyledElement[]): boolean {
  for (let p = e.el.p, hops = 0; p >= 0 && hops < 30; hops++) {
    const parent = byIndex[p];
    if (!parent) return false;
    if (parent.el.k === 'header' || parent.el.k === 'nav') return true;
    p = parent.el.p;
  }
  return false;
}

/** Logo candidate on the first page's light capture at `viewport`, or `null`. */
export function findLogo(raw: RawCapture, viewport: string): LogoCandidate | null {
  const capture = raw.pages[0]?.captures.find(
    (c) => c.viewport.name === viewport && c.colorScheme === 'light',
  );
  if (!capture) return null;
  const elements = styledElements(capture, 0);
  const vw = capture.viewport.width;

  const images = elements
    .filter(
      (e) =>
        e.el.k === 'media' &&
        IMAGE_TAGS.has(e.el.t) &&
        e.el.x < vw * 0.45 &&
        e.el.y < 200 &&
        e.el.w >= 16 &&
        e.el.w <= 480 &&
        e.el.h >= 12 &&
        e.el.h <= 160 &&
        (inMasthead(e, elements) || e.el.y < 120),
    )
    .sort((a, b) => a.el.x + a.el.y - (b.el.x + b.el.y));
  const image = images[0];
  if (image) {
    return {
      kind: 'image',
      box: { x: image.el.x, y: image.el.y, w: image.el.w, h: image.el.h },
      behind: image.el.bg,
    };
  }

  const wordmark = elements.find(
    (e) =>
      (e.el.k === 'link' || e.el.k === 'heading' || e.el.k === 'text') &&
      e.el.tl > 0 &&
      e.el.tl <= 30 &&
      e.el.x < vw * 0.3 &&
      e.el.y < 120 &&
      (px(e, 'font-size') ?? 0) >= 18 &&
      inMasthead(e, elements),
  );
  const c = wordmark ? color(wordmark, 'color') : null;
  if (c && !isTransparent(c) && isChromatic(c)) {
    return {
      kind: 'text',
      color: `rgb(${[c.r, c.g, c.b].map((v) => Math.round(v * 255)).join(', ')})`,
    };
  }
  return null;
}

/** Brand colour of a text wordmark, or `null` for image logos and pages without a logo. */
export function brandFromText(logo: LogoCandidate | null): BrandColor | null {
  if (logo?.kind !== 'text') return null;
  const c = parseColor(logo.color);
  return c ? { color: c, source: 'logo-text' } : null;
}

/**
 * Dominant saturated colour inside the logo box of a screenshot, ignoring the background behind
 * the logo and colours covering less than 5% of the box.
 */
export function brandFromRaster(
  raster: Raster,
  logo: Extract<LogoCandidate, { kind: 'image' }>,
): BrandColor | null {
  const x0 = Math.max(0, Math.floor(logo.box.x));
  const y0 = Math.max(0, Math.floor(logo.box.y));
  const x1 = Math.min(raster.width, Math.ceil(logo.box.x + logo.box.w));
  const y1 = Math.min(raster.height, Math.ceil(logo.box.y + logo.box.h));
  if (x1 - x0 < 4 || y1 - y0 < 4) return null;
  const width = x1 - x0;
  const height = y1 - y0;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const start = ((y0 + y) * raster.width + x0) * 4;
    data.set(raster.data.subarray(start, start + width * 4), y * width * 4);
  }
  const behind = parseColor(logo.behind);
  for (const q of dominantColors({ width, height, data }, 8)) {
    if (q.share < 0.05) continue;
    const c = parseColor(q.hex);
    if (!c || !isChromatic(c)) continue;
    if (behind && deltaE(c, behind) < 0.05) continue;
    return { color: c, source: 'logo-image' };
  }
  return null;
}
