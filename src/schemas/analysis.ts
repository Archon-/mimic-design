import * as z from 'zod';

/**
 * `analysis.json`: the deterministic, structured design analysis.
 *
 * Everything here is measured or derived by fixed rules. Semantic roles live in `inferences`
 * with an explicit confidence and rationale; they are proposals, not facts.
 */

const Hex = z.string().regex(/^#[0-9a-f]{6}$/);
const Confidence = z.number().min(0).max(1);

export const EvidenceSchema = z.object({
  /** Number of element observations. */
  count: z.number().int().min(0),
  /** Share of the category's total weight (0–1). */
  share: z.number().min(0).max(1),
});

export const PaletteColorSchema = z.object({
  name: z.string(),
  hex: Hex,
  /** Most common alpha among merged observations. */
  alpha: z.number().min(0).max(1),
  oklch: z.tuple([z.number(), z.number(), z.number()]),
  chromatic: z.boolean(),
  count: z.number().int().min(0),
  share: z.number().min(0).max(1),
  usage: z.object({
    background: z.number().min(0),
    text: z.number().min(0),
    border: z.number().min(0),
    other: z.number().min(0),
  }),
  /** Number of distinct raw values merged into this colour. */
  merged: z.number().int().min(1),
  /** Custom properties that resolve to this colour (names only). */
  customProperties: z.array(z.string()),
});
export type PaletteColor = z.infer<typeof PaletteColorSchema>;

export const TypeStyleSchema = z.object({
  id: z.string(),
  family: z.string(),
  stack: z.string(),
  fontSize: z.number(),
  fontWeight: z.number(),
  /** Unitless multiplier, `null` for `normal`. */
  lineHeight: z.number().nullable(),
  /** In em. */
  letterSpacing: z.number(),
  textTransform: z.string(),
  fontStyle: z.string(),
  count: z.number().int().min(0),
  /** Characters of text rendered with this style. */
  textLength: z.number().int().min(0),
  share: z.number().min(0).max(1),
  /** Most common tags/kinds using this style. */
  usedBy: z.array(z.string()),
});
export type TypeStyle = z.infer<typeof TypeStyleSchema>;

export const TypeRoleSchema = z.object({
  role: z.string(),
  styleId: z.string(),
  basis: z.enum(['measured', 'inferred']),
  confidence: Confidence,
  rationale: z.string(),
});
export type TypeRole = z.infer<typeof TypeRoleSchema>;

export const FontFamilySchema = z.object({
  family: z.string(),
  stack: z.string(),
  generic: z.string().nullable(),
  monospace: z.boolean(),
  count: z.number().int().min(0),
  share: z.number().min(0).max(1),
  usedFor: z.array(z.enum(['headings', 'body', 'ui', 'code'])),
  /** Loaded through @font-face / FontFace (web font); no font files are downloaded. */
  webfont: z.boolean(),
  weights: z.array(z.number()),
});

export const ScaleStepSchema = z.object({
  value: z.number(),
  count: z.number().int().min(0),
  share: z.number().min(0).max(1),
});

export const ShadowLayerSchema = z.object({
  offsetX: z.number(),
  offsetY: z.number(),
  blur: z.number(),
  spread: z.number(),
  color: z.string(),
  inset: z.boolean(),
});
export type ShadowLayer = z.infer<typeof ShadowLayerSchema>;

export const ShadowSchema = z.object({
  css: z.string(),
  layers: z.array(ShadowLayerSchema),
  count: z.number().int().min(0),
  share: z.number().min(0).max(1),
  usedBy: z.array(z.string()),
});
export type Shadow = z.infer<typeof ShadowSchema>;

export const ValueCountSchema = z.object({
  value: z.string(),
  count: z.number().int().min(0),
});

export const ComponentStateSchema = z.object({
  state: z.string(),
  declarations: z.record(z.string(), z.string()),
  /** `probed`: measured with `--probe-states`; otherwise read from a stylesheet rule. */
  source: z.enum(['stylesheet', 'probed']).optional(),
});
export type ComponentState = z.infer<typeof ComponentStateSchema>;

export const ComponentVariantSchema = z.object({
  count: z.number().int().min(1),
  style: z.object({
    backgroundColor: z.string().nullable(),
    color: z.string().nullable(),
    borderColor: z.string().nullable(),
    borderWidth: z.number().nullable(),
    borderRadius: z.string().nullable(),
    padding: z.string().nullable(),
    fontFamily: z.string().nullable(),
    fontSize: z.number().nullable(),
    fontWeight: z.number().nullable(),
    textTransform: z.string().nullable(),
    letterSpacing: z.number().nullable(),
    height: z.number().nullable(),
    boxShadow: z.string().nullable(),
    backgroundImage: z.string().nullable(),
    transition: z.string().nullable(),
  }),
  /** States whose rule (or probe) matched elements with this variant's style. */
  states: z.array(ComponentStateSchema).optional(),
});
export type ComponentVariant = z.infer<typeof ComponentVariantSchema>;

export const COMPONENT_KINDS = [
  'button',
  'input',
  'card',
  'navigation',
  'header',
  'footer',
  'badge',
  'link',
  'table',
  'dialog',
] as const;
export type ComponentKind = (typeof COMPONENT_KINDS)[number];

export const ComponentSchema = z.object({
  kind: z.enum(COMPONENT_KINDS),
  count: z.number().int().min(0),
  detection: z.string(),
  variants: z.array(ComponentVariantSchema),
  states: z.array(ComponentStateSchema),
});
export type Component = z.infer<typeof ComponentSchema>;

export const InferenceSchema = z.object({
  /** Dot path of the semantic token, e.g. `color.semantic.primary`. */
  token: z.string(),
  /** Hex colour, number, or reference to a primitive (`{color.palette.blue-600}`). */
  value: z.string(),
  confidence: Confidence,
  rationale: z.string(),
  basis: z.literal('heuristic'),
  scheme: z.enum(['light', 'dark']).optional(),
});
export type Inference = z.infer<typeof InferenceSchema>;

export const ViewportSummarySchema = z.object({
  name: z.string(),
  width: z.number(),
  height: z.number(),
  scrollHeight: z.number(),
  rootFontSize: z.number(),
  bodyFontSize: z.number().nullable(),
  h1FontSize: z.number().nullable(),
  maxContainerWidth: z.number().nullable(),
  maxGridColumns: z.number().nullable(),
  navigationVisible: z.boolean(),
  visibleElements: z.number().int(),
  horizontalOverflow: z.boolean(),
});

export const AnalysisSchema = z.object({
  schemaVersion: z.string(),
  reference: z.object({
    urls: z.array(z.string()),
    primaryViewport: z.string(),
    lang: z.string(),
  }),
  stats: z.object({
    pages: z.number().int(),
    captures: z.number().int(),
    elementsAnalyzed: z.number().int(),
    uniqueStyles: z.number().int(),
    stylesheetsAccessible: z.number().int(),
    stylesheetsInaccessible: z.number().int(),
    /** Cross-origin sheets read from the downloaded response (included in `stylesheetsAccessible`). */
    stylesheetsRecovered: z.number().int().default(0),
  }),
  colors: z.object({
    palette: z.array(PaletteColorSchema),
    gradients: z.array(ValueCountSchema),
    customProperties: z.array(
      z.object({ name: z.string(), hex: Hex, alpha: z.number(), scope: z.string() }),
    ),
    themeColorMeta: Hex.nullable(),
  }),
  typography: z.object({
    rootFontSize: z.number(),
    families: z.array(FontFamilySchema),
    styles: z.array(TypeStyleSchema),
    roles: z.array(TypeRoleSchema),
    scale: z.object({
      sizes: z.array(z.number()),
      ratio: z.number().nullable(),
      ratioConfidence: Confidence,
    }),
  }),
  spacing: z.object({
    baseUnit: z.number().nullable(),
    baseCoverage: z.number().min(0).max(1),
    scale: z.array(ScaleStepSchema),
    byProperty: z.object({
      padding: z.array(ScaleStepSchema),
      margin: z.array(ScaleStepSchema),
      gap: z.array(ScaleStepSchema),
    }),
  }),
  shapes: z.object({
    radii: z.array(
      z.object({
        value: z.string(),
        px: z.number().nullable(),
        count: z.number().int(),
        share: z.number(),
        usedBy: z.array(z.string()),
      }),
    ),
    borders: z.array(
      z.object({
        width: z.number(),
        style: z.string(),
        color: Hex,
        count: z.number().int(),
        share: z.number(),
      }),
    ),
  }),
  effects: z.object({
    shadows: z.array(ShadowSchema),
    textShadows: z.array(ValueCountSchema),
    backdropFilters: z.array(ValueCountSchema),
    filters: z.array(ValueCountSchema),
    opacities: z.array(z.object({ value: z.number(), count: z.number().int() })),
  }),
  motion: z.object({
    durations: z.array(z.object({ ms: z.number(), count: z.number().int() })),
    delays: z.array(z.object({ ms: z.number(), count: z.number().int() })),
    easings: z.array(
      z.object({
        css: z.string(),
        keyword: z.string().nullable(),
        cubicBezier: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullable(),
        count: z.number().int(),
      }),
    ),
    properties: z.array(ValueCountSchema),
    /** Most common duration + easing combinations actually used together. */
    transitions: z.array(z.object({ ms: z.number(), easing: z.string(), count: z.number().int() })),
    animatedElements: z.number().int(),
    keyframes: z.number().int(),
    reducedMotionSupport: z.boolean(),
  }),
  layout: z.object({
    containerWidths: z.array(z.object({ px: z.number(), count: z.number().int() })),
    display: z.record(z.string(), z.number()),
    gridColumns: z.array(z.object({ columns: z.number().int(), count: z.number().int() })),
    textAlign: z.record(z.string(), z.number()),
    justifyContent: z.record(z.string(), z.number()),
    breakpoints: z.array(
      z.object({ px: z.number(), kind: z.enum(['min', 'max']), count: z.number().int() }),
    ),
    density: z.object({
      label: z.enum(['compact', 'comfortable', 'spacious']),
      medianPadding: z.number().nullable(),
      medianGap: z.number().nullable(),
      medianBodyLineHeight: z.number().nullable(),
      elementsPerViewport: z.number(),
    }),
  }),
  responsive: z.object({
    viewports: z.array(ViewportSummarySchema),
    observations: z.array(z.string()),
  }),
  components: z.array(ComponentSchema),
  accessibility: z.object({
    contrastSamples: z.number().int(),
    lowContrast: z.array(
      z.object({
        foreground: z.string(),
        background: z.string(),
        ratio: z.number(),
        count: z.number().int(),
        largeText: z.boolean(),
      }),
    ),
    medianBodyContrast: z.number().nullable(),
    minFontSize: z.number().nullable(),
    smallTextShare: z.number().min(0).max(1),
    focusVisibleRules: z.number().int(),
    focusRules: z.number().int(),
    reducedMotionSupport: z.boolean(),
    lang: z.string(),
  }),
  themes: z.object({
    schemes: z.array(
      z.object({
        scheme: z.enum(['light', 'dark']),
        source: z.enum(['rendered', 'declared']),
        background: Hex.nullable(),
        foreground: Hex.nullable(),
        primary: Hex.nullable(),
      }),
    ),
    darkMode: z.enum(['prefers-color-scheme', 'class', 'none']),
  }),
  inferences: z.array(InferenceSchema),
  warnings: z.array(z.string()),
});
export type Analysis = z.infer<typeof AnalysisSchema>;
