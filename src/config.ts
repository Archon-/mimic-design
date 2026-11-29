import * as z from 'zod';
import { MimicError } from './errors.ts';

export const ViewportSchema = z.object({
  name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/, 'viewport names use a-z, 0-9 and -'),
  width: z.number().int().min(240).max(3840),
  height: z.number().int().min(240).max(4320),
  isMobile: z.boolean().default(false),
});
export type Viewport = z.infer<typeof ViewportSchema>;

export const VIEWPORT_PRESETS: Record<string, Viewport> = {
  mobile: { name: 'mobile', width: 390, height: 844, isMobile: true },
  tablet: { name: 'tablet', width: 768, height: 1024, isMobile: false },
  desktop: { name: 'desktop', width: 1440, height: 900, isMobile: false },
};

export const DEFAULT_VIEWPORTS = ['mobile', 'tablet', 'desktop'] as const;

export const LimitsSchema = z.object({
  /** Elements captured per page and viewport. */
  maxElements: z.number().int().min(50).max(10_000).default(1500),
  /** URLs analysed in one run (same origin). Mimic never follows links on its own. */
  maxPages: z.number().int().min(1).max(10).default(3),
  maxViewports: z.number().int().min(1).max(6).default(6),
  navigationTimeoutMs: z.number().int().min(1000).max(120_000).default(30_000),
  networkIdleTimeoutMs: z.number().int().min(0).max(30_000).default(4000),
  /** Wall-clock budget for the whole browser session. */
  totalTimeoutMs: z.number().int().min(5000).max(900_000).default(180_000),
  /** Network requests per page load; further requests are aborted. */
  maxRequests: z.number().int().min(10).max(5000).default(500),
  /** Serialized collector output per capture; elements beyond the cap are dropped. */
  maxRawBytes: z.number().int().min(100_000).max(50_000_000).default(6_000_000),
  /** Full-page screenshots are clipped to this height (CSS px). */
  maxFullPageHeight: z.number().int().min(500).max(30_000).default(8000),
  maxCustomProperties: z.number().int().min(0).max(2000).default(400),
  maxStyleRules: z.number().int().min(100).max(200_000).default(25_000),
});
export type Limits = z.infer<typeof LimitsSchema>;

export const DEFAULT_LIMITS: Limits = LimitsSchema.parse({});

export type ScreenshotMode = 'viewport' | 'full' | 'none';

/** Parse `mobile`, `desktop`, `wide:1920x1080` or `1280x800` into a viewport. */
export function parseViewport(spec: string): Viewport {
  const trimmed = spec.trim().toLowerCase();
  const preset = VIEWPORT_PRESETS[trimmed];
  if (preset) return { ...preset };
  const m = /^(?:([a-z0-9][a-z0-9-]{0,31}):)?(\d{3,4})x(\d{3,4})$/.exec(trimmed);
  if (!m) {
    throw new MimicError(
      'INVALID_ARGUMENT',
      `Invalid viewport "${spec}".`,
      'Use a preset (mobile, tablet, desktop), "WIDTHxHEIGHT" or "name:WIDTHxHEIGHT".',
    );
  }
  const width = Number(m[2]);
  const height = Number(m[3]);
  const result = ViewportSchema.safeParse({
    name: m[1] ?? `w${width}`,
    width,
    height,
    isMobile: width < 600,
  });
  if (!result.success) {
    throw new MimicError(
      'INVALID_ARGUMENT',
      `Invalid viewport "${spec}": ${result.error.issues[0]?.message ?? 'out of range'}.`,
      'Width must be 240–3840 and height 240–4320 CSS pixels.',
    );
  }
  return result.data;
}

export function parseViewports(specs: string[], limits: Limits = DEFAULT_LIMITS): Viewport[] {
  const viewports = specs.map(parseViewport);
  const names = new Set<string>();
  for (const v of viewports) {
    if (names.has(v.name)) {
      throw new MimicError('INVALID_ARGUMENT', `Duplicate viewport name "${v.name}".`);
    }
    names.add(v.name);
  }
  if (viewports.length === 0 || viewports.length > limits.maxViewports) {
    throw new MimicError(
      'INVALID_ARGUMENT',
      `Expected 1–${limits.maxViewports} viewports, got ${viewports.length}.`,
    );
  }
  return viewports;
}

/** The viewport used for token extraction: `desktop` if present, otherwise the widest. */
export function primaryViewport(viewports: Viewport[]): Viewport {
  const desktop = viewports.find((v) => v.name === 'desktop');
  if (desktop) return desktop;
  const widest = [...viewports].sort((a, b) => b.width - a.width)[0];
  if (!widest) throw new MimicError('INVALID_ARGUMENT', 'No viewports configured.');
  return widest;
}
