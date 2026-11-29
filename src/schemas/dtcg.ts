import * as z from 'zod';
import { DTCG_EXTENSION_KEY } from '../version.ts';

/**
 * Validation for DTCG 2025.10 token files as produced (or hand-edited) for Mimic Design.
 * Structural rules come from the Format Module; value formats from the Color Module.
 */

export const TOKEN_STATUSES = ['normalized', 'inferred', 'approved', 'rejected'] as const;
export type TokenStatus = (typeof TOKEN_STATUSES)[number];

export const MimicExtensionSchema = z.object({
  status: z.enum(TOKEN_STATUSES),
  confidence: z.number().min(0).max(1),
  count: z.number().int().min(0).optional(),
  share: z.number().min(0).max(1).optional(),
  sources: z.array(z.string()).optional(),
  rationale: z.string().optional(),
  notes: z.array(z.string()).optional(),
});
export type MimicExtension = z.infer<typeof MimicExtensionSchema>;

const Dimension = z.object({ value: z.number(), unit: z.enum(['px', 'rem']) });
const Duration = z.object({ value: z.number(), unit: z.enum(['ms', 's']) });
const Reference = z.string().regex(/^\{[^{}]+\}$/);
const ColorValue = z.object({
  colorSpace: z.enum([
    'srgb',
    'srgb-linear',
    'hsl',
    'hwb',
    'lab',
    'lch',
    'oklab',
    'oklch',
    'display-p3',
    'a98-rgb',
    'prophoto-rgb',
    'rec2020',
    'xyz-d65',
    'xyz-d50',
  ]),
  components: z.array(z.union([z.number(), z.literal('none')])).length(3),
  alpha: z.number().min(0).max(1).optional(),
  hex: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
});
const FontWeight = z.union([
  z.number().min(1).max(1000),
  z.enum([
    'thin',
    'hairline',
    'extra-light',
    'ultra-light',
    'light',
    'normal',
    'regular',
    'book',
    'medium',
    'semi-bold',
    'demi-bold',
    'bold',
    'extra-bold',
    'ultra-bold',
    'black',
    'heavy',
    'extra-black',
    'ultra-black',
  ]),
]);
const or = <T extends z.ZodType>(schema: T) => z.union([schema, Reference]);
const StrokeStyle = z.union([
  z.enum(['solid', 'dashed', 'dotted', 'double', 'groove', 'ridge', 'outset', 'inset']),
  z.object({ dashArray: z.array(or(Dimension)), lineCap: z.enum(['round', 'butt', 'square']) }),
]);
const ShadowObject = z.object({
  color: or(ColorValue),
  offsetX: or(Dimension),
  offsetY: or(Dimension),
  blur: or(Dimension),
  spread: or(Dimension),
  inset: z.boolean().optional(),
});

export const VALUE_SCHEMAS: Record<string, z.ZodType> = {
  color: or(ColorValue),
  dimension: or(Dimension),
  fontFamily: or(z.union([z.string(), z.array(z.string()).min(1)])),
  fontWeight: or(FontWeight),
  duration: or(Duration),
  cubicBezier: or(
    z
      .tuple([z.number().min(0).max(1), z.number(), z.number().min(0).max(1), z.number()])
      .readonly(),
  ),
  number: or(z.number()),
  strokeStyle: or(StrokeStyle),
  border: or(z.object({ color: or(ColorValue), width: or(Dimension), style: or(StrokeStyle) })),
  transition: or(
    z.object({
      duration: or(Duration),
      delay: or(Duration),
      timingFunction: or(z.tuple([z.number(), z.number(), z.number(), z.number()])),
    }),
  ),
  shadow: or(z.union([ShadowObject, z.array(z.union([ShadowObject, Reference])).min(1)])),
  gradient: or(z.array(z.object({ color: or(ColorValue), position: or(z.number()) })).min(1)),
  typography: or(
    z.object({
      fontFamily: or(z.union([z.string(), z.array(z.string())])),
      fontSize: or(Dimension),
      fontWeight: or(FontWeight),
      letterSpacing: or(Dimension),
      lineHeight: or(z.number()),
    }),
  ),
};

export interface TokenIssue {
  path: string;
  message: string;
}

export interface FlatToken {
  path: string;
  type: string | undefined;
  value: unknown;
  description: string | undefined;
  extension: MimicExtension | undefined;
}

const INVALID_NAME = /[{}.]|^\$/;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Flatten a DTCG tree, resolving inherited `$type`. Reports structural problems. */
export function flattenTokens(tree: unknown): { tokens: FlatToken[]; issues: TokenIssue[] } {
  const tokens: FlatToken[] = [];
  const issues: TokenIssue[] = [];
  if (!isObject(tree)) return { tokens, issues: [{ path: '', message: 'root must be an object' }] };

  const walk = (
    node: Record<string, unknown>,
    path: string[],
    inherited: string | undefined,
  ): void => {
    const groupType = typeof node.$type === 'string' ? node.$type : inherited;
    for (const [name, child] of Object.entries(node)) {
      if (name.startsWith('$')) continue;
      const childPath = [...path, name];
      const p = childPath.join('.');
      if (INVALID_NAME.test(name))
        issues.push({ path: p, message: `invalid token or group name "${name}"` });
      if (!isObject(child)) {
        issues.push({ path: p, message: 'tokens and groups must be objects' });
        continue;
      }
      if ('$value' in child) {
        const extra = Object.keys(child).filter((k) => !k.startsWith('$'));
        if (extra.length > 0)
          issues.push({ path: p, message: 'a token must not contain child tokens or groups' });
        const type = typeof child.$type === 'string' ? child.$type : groupType;
        const rawExt = isObject(child.$extensions)
          ? child.$extensions[DTCG_EXTENSION_KEY]
          : undefined;
        let extension: MimicExtension | undefined;
        if (rawExt !== undefined) {
          const parsed = MimicExtensionSchema.safeParse(rawExt);
          if (parsed.success) extension = parsed.data;
          else issues.push({ path: p, message: `invalid $extensions["${DTCG_EXTENSION_KEY}"]` });
        }
        tokens.push({
          path: p,
          type,
          value: child.$value,
          description: typeof child.$description === 'string' ? child.$description : undefined,
          extension,
        });
      } else {
        walk(child, childPath, groupType);
      }
    }
  };
  walk(tree, [], undefined);
  return { tokens, issues };
}

/** Validate values against their `$type` and check that every `{reference}` resolves. */
export function validateTokens(tree: unknown): TokenIssue[] {
  const { tokens, issues } = flattenTokens(tree);
  const byPath = new Map(tokens.map((t) => [t.path, t]));
  for (const t of tokens) {
    if (!t.type) {
      issues.push({ path: t.path, message: 'missing $type (on the token or a parent group)' });
      continue;
    }
    const schema = VALUE_SCHEMAS[t.type];
    if (!schema) {
      issues.push({ path: t.path, message: `unknown $type "${t.type}"` });
      continue;
    }
    const result = schema.safeParse(t.value);
    if (!result.success) {
      issues.push({
        path: t.path,
        message: `invalid ${t.type} value: ${result.error.issues[0]?.message ?? ''}`,
      });
    }
    for (const ref of JSON.stringify(t.value).matchAll(/\{([^{}"]+)\}/g)) {
      const target = ref[1] ?? '';
      if (!byPath.has(target))
        issues.push({ path: t.path, message: `unresolved reference {${target}}` });
    }
  }
  return issues;
}
