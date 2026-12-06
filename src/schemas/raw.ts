import * as z from 'zod';

/**
 * Raw collector output. Produced in the page by `collectPage()` (src/browser/collector.ts) or by
 * the standalone `collector.js` through an MCP browser. Treated as untrusted input: every string
 * is length-capped and validated before extraction.
 */

export const COLLECTOR_VERSION = 1;

export const ELEMENT_KINDS = [
  'heading',
  'text',
  'link',
  'button',
  'input',
  'control',
  'label',
  'nav',
  'header',
  'footer',
  'main',
  'section',
  'list',
  'list-item',
  'table',
  'table-cell',
  'dialog',
  'code',
  'media',
  'container',
] as const;
export type ElementKind = (typeof ELEMENT_KINDS)[number];

const short = (max: number) => z.string().max(max);

/** Computed style values that differ from the collector's defaults, keyed by CSS property. */
export const StyleRecordSchema = z.record(short(40), short(600));
export type StyleRecord = z.infer<typeof StyleRecordSchema>;

/** One captured element. Short keys keep large captures compact on disk. */
export const ElementRecordSchema = z.object({
  /** Tag name (lowercase). */
  t: short(24),
  /** Coarse kind. */
  k: z.enum(ELEMENT_KINDS),
  /** Heading level 1–6. */
  l: z.number().int().min(1).max(6).optional(),
  /** Explicit ARIA role. */
  r: short(32).optional(),
  /** Input type for inputs and controls. */
  it: short(24).optional(),
  /** Index into `styles`. */
  s: z.number().int().min(0),
  x: z.number(),
  y: z.number(),
  w: z.number().min(0),
  h: z.number().min(0),
  /** DOM depth. */
  d: z.number().int().min(0),
  /** Length of direct text content (characters). The text itself is never collected. */
  tl: z.number().int().min(0),
  /** Child element count. */
  c: z.number().int().min(0),
  /** Index of the nearest captured ancestor, -1 for none. */
  p: z.number().int().min(-1),
  /** Effective background colour behind the element (nearest opaque-ish background). */
  bg: short(120),
  /** 1 when a background image or gradient sits between the element and `bg`. */
  bi: z.literal(1).optional(),
});
export type ElementRecord = z.infer<typeof ElementRecordSchema>;

export const CustomPropertySchema = z.object({
  name: z.string().regex(/^--[A-Za-z0-9_-]{1,80}$/),
  value: short(240),
  scope: z.enum(['root', 'media-dark', 'class-dark', 'class-theme', 'component']),
  /** Resolved colour when the property holds a colour (computed by the browser). */
  color: short(120).optional(),
});
export type CustomProperty = z.infer<typeof CustomPropertySchema>;

export const StateRuleSchema = z.object({
  state: z.enum(['hover', 'focus', 'focus-visible', 'active', 'disabled']),
  kinds: z.array(z.enum(ELEMENT_KINDS)).max(20),
  /** Indices of captured elements the rule's base selector matched. */
  elements: z.array(z.number().int().min(0)).max(50),
  declarations: z.record(short(40), short(240)),
  /**
   * `stylesheet` (default): read from a pseudo-class rule. `probed`: measured by forcing the
   * pseudo-class on the element with `--probe-states`; declarations are the computed values that
   * changed.
   */
  source: z.enum(['stylesheet', 'probed']).optional(),
});
export type StateRule = z.infer<typeof StateRuleSchema>;

export const CollectorResultSchema = z.object({
  collectorVersion: z.literal(COLLECTOR_VERSION),
  url: short(2048),
  colorScheme: z.enum(['light', 'dark']),
  viewport: z.object({
    width: z.number().int().min(1),
    height: z.number().int().min(1),
    devicePixelRatio: z.number().min(0),
  }),
  document: z.object({
    scrollWidth: z.number().min(0),
    scrollHeight: z.number().min(0),
    rootFontSize: z.number().min(0),
    lang: short(35),
    colorSchemeMeta: short(60),
    themeColor: short(120),
    rootColorScheme: short(60),
  }),
  styles: z.array(StyleRecordSchema).max(50_000),
  elements: z.array(ElementRecordSchema).max(10_000),
  totals: z.object({
    seen: z.number().int().min(0),
    visible: z.number().int().min(0),
    captured: z.number().int().min(0),
    truncated: z.boolean(),
  }),
  stylesheets: z.object({
    total: z.number().int().min(0),
    accessible: z.number().int().min(0),
    inaccessible: z.number().int().min(0),
    /**
     * Cross-origin sheets the CSSOM refused to expose but that were parsed from the response the
     * browser had already downloaded (bundled runtime only). Counted in `accessible`, not
     * `inaccessible`.
     */
    recovered: z.number().int().min(0).default(0),
    rulesScanned: z.number().int().min(0),
    truncated: z.boolean(),
    prefersDark: z.boolean(),
    /** Rules whose selector targets a conventional dark-theme class or attribute. */
    classDarkRules: z.number().int().min(0).default(0),
    prefersReducedMotion: z.boolean(),
    keyframes: z.number().int().min(0),
  }),
  breakpoints: z
    .array(
      z.object({
        px: z.number().min(0),
        kind: z.enum(['min', 'max']),
        count: z.number().int().min(1),
      }),
    )
    .max(200),
  customProperties: z.array(CustomPropertySchema).max(2000),
  fontFaces: z
    .array(
      z.object({
        family: short(80),
        weight: short(20),
        style: short(20),
        status: short(20),
      }),
    )
    .max(200),
  stateRules: z.array(StateRuleSchema).max(500),
});
export type CollectorResult = z.infer<typeof CollectorResultSchema>;

export const CollectorOptionsSchema = z.object({
  maxElements: z.number().int().min(1),
  maxStyleRules: z.number().int().min(1),
  maxCustomProperties: z.number().int().min(0),
  /**
   * Text of cross-origin stylesheets the browser downloaded, keyed by URL. Used only for sheets
   * whose `cssRules` are not readable; the URLs and text are never returned.
   */
  externalSheets: z.array(z.object({ href: z.string(), text: z.string() })).optional(),
  /**
   * When set, the captured DOM elements are kept on `globalThis[exposeElements]` (isolated world
   * only) so acquisition can force pseudo-states on them by index.
   */
  exposeElements: z.string().optional(),
});
export type CollectorOptions = z.infer<typeof CollectorOptionsSchema>;

export const CaptureSchema = z.object({
  viewport: z.object({
    name: short(32),
    width: z.number().int(),
    height: z.number().int(),
    isMobile: z.boolean(),
  }),
  colorScheme: z.enum(['light', 'dark']),
  /** How a dark capture was produced: media emulation (default) or a toggled theme class. */
  themeTrigger: z.enum(['media', 'class']).optional(),
  screenshot: short(200).nullable(),
  data: CollectorResultSchema,
});
export type Capture = z.infer<typeof CaptureSchema>;

export const ACQUISITION_METHODS = [
  'playwright',
  'playwright-mcp',
  'chrome-devtools-mcp',
  'other-browser',
  /** Derived without a browser: a blend of analyses or an estimate from screenshots. */
  'blend',
  'screenshots',
] as const;
export type AcquisitionMethod = (typeof ACQUISITION_METHODS)[number];

export const RawCaptureSchema = z.object({
  schemaVersion: z.string(),
  acquisition: z.enum(ACQUISITION_METHODS),
  createdAt: z.string(),
  pages: z
    .array(
      z.object({
        requestedUrl: short(2048),
        finalUrl: short(2048),
        status: z.number().int().nullable(),
        captures: z.array(CaptureSchema).min(1),
      }),
    )
    .min(1),
  blockedRequests: z.number().int().min(0),
  warnings: z.array(short(500)),
});
export type RawCapture = z.infer<typeof RawCaptureSchema>;
