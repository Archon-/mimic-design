import * as z from 'zod';
import { ACQUISITION_METHODS } from './raw.ts';

export const ARTIFACT_KINDS = [
  'manifest',
  'analysis',
  'tokens',
  'css',
  'design-md',
  'raw',
  'screenshot',
  'gitignore',
] as const;

export const ManifestSchema = z.object({
  schemaVersion: z.string(),
  tool: z.object({ name: z.string(), version: z.string() }),
  createdAt: z.string(),
  acquisition: z.enum(ACQUISITION_METHODS),
  reference: z.object({
    urls: z.array(
      z.object({
        requested: z.string(),
        final: z.string(),
        status: z.number().int().nullable(),
      }),
    ),
  }),
  viewports: z.array(
    z.object({
      name: z.string(),
      width: z.number().int(),
      height: z.number().int(),
      isMobile: z.boolean(),
    }),
  ),
  colorSchemes: z.array(z.enum(['light', 'dark'])),
  primaryViewport: z.string(),
  methods: z.array(z.string()),
  limits: z.record(z.string(), z.number()),
  artifacts: z.array(
    z.object({
      path: z.string(),
      kind: z.enum(ARTIFACT_KINDS),
      bytes: z.number().int().min(0),
    }),
  ),
  screenshots: z.array(
    z.object({
      path: z.string(),
      page: z.number().int().min(0),
      viewport: z.string(),
      colorScheme: z.enum(['light', 'dark']),
    }),
  ),
  warnings: z.array(z.string()),
  limitations: z.array(z.string()),
});
export type Manifest = z.infer<typeof ManifestSchema>;

/** Limitations that always apply to a computed-style analysis. */
export const STANDARD_LIMITATIONS = [
  'Values describe the page as rendered at load time; scroll-, interaction- and personalisation-dependent styles are only partly captured.',
  'Interaction states come from readable stylesheet rules; no element was hovered, clicked or focused.',
  'Cross-origin stylesheets cannot be read; their custom properties, media queries and state rules are missing.',
  'Semantic roles (primary, surface, …) are heuristics with a confidence score, not facts.',
  'Images, video, canvas and icons are not analysed beyond the screenshots; no assets were downloaded.',
];
