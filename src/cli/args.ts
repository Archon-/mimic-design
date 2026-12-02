import { parseArgs, type ParseArgsConfig } from 'node:util';
import {
  DEFAULT_LIMITS,
  DEFAULT_VIEWPORTS,
  LimitsSchema,
  parseViewports,
  type Limits,
  type ScreenshotMode,
  type Viewport,
} from '../config.ts';
import { MimicError } from '../errors.ts';

type Options = NonNullable<ParseArgsConfig['options']>;

export const COMMON_OPTIONS = {
  out: { type: 'string', short: 'o', default: '.mimic' },
  json: { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h', default: false },
} as const satisfies Options;

export const ANALYZE_OPTIONS = {
  ...COMMON_OPTIONS,
  viewports: { type: 'string', default: DEFAULT_VIEWPORTS.join(',') },
  screenshots: { type: 'string', default: 'viewport' },
  dark: { type: 'string', default: 'auto' },
  'probe-states': { type: 'boolean', default: false },
  'max-elements': { type: 'string' },
  'max-pages': { type: 'string' },
  'max-requests': { type: 'string' },
  timeout: { type: 'string' },
  'total-timeout': { type: 'string' },
  'allow-private': { type: 'boolean', default: false },
  force: { type: 'boolean', default: false },
  quiet: { type: 'boolean', short: 'q', default: false },
} as const satisfies Options;

export function parse<T extends Options>(argv: string[], options: T, allowPositionals = true) {
  try {
    return parseArgs({ args: argv, options, allowPositionals, strict: true });
  } catch (error) {
    throw new MimicError(
      'INVALID_ARGUMENT',
      error instanceof Error ? error.message : String(error),
      'Run `mimic.mjs help` for usage.',
    );
  }
}

function intOption(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n))
    throw new MimicError('INVALID_ARGUMENT', `--${name} must be an integer, got "${value}".`);
  return n;
}

export interface AnalyzeArgs {
  urls: string[];
  outDir: string;
  viewports: Viewport[];
  screenshotMode: ScreenshotMode;
  darkMode: 'auto' | 'never' | 'always' | 'class';
  probeStates: boolean;
  limits: Limits;
  allowPrivate: boolean;
  force: boolean;
  json: boolean;
  quiet: boolean;
}

export function analyzeArgs(argv: string[]): AnalyzeArgs & { help: boolean } {
  const { values, positionals } = parse(argv, ANALYZE_OPTIONS);
  const overrides = {
    maxElements: intOption(values['max-elements'], 'max-elements'),
    maxPages: intOption(values['max-pages'], 'max-pages'),
    maxRequests: intOption(values['max-requests'], 'max-requests'),
    navigationTimeoutMs: intOption(values.timeout, 'timeout'),
    totalTimeoutMs: intOption(values['total-timeout'], 'total-timeout'),
  };
  const limitsResult = LimitsSchema.safeParse({
    ...DEFAULT_LIMITS,
    ...Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== undefined)),
  });
  if (!limitsResult.success) {
    const issue = limitsResult.error.issues[0];
    throw new MimicError(
      'INVALID_ARGUMENT',
      `Invalid limit ${issue?.path.join('.') ?? ''}: ${issue?.message ?? ''}.`,
    );
  }
  const limits = limitsResult.data;
  const screenshotMode = values.screenshots;
  if (!['viewport', 'full', 'none'].includes(screenshotMode)) {
    throw new MimicError('INVALID_ARGUMENT', '--screenshots must be viewport, full or none.');
  }
  const darkMode = values.dark;
  if (!['auto', 'never', 'always', 'class'].includes(darkMode)) {
    throw new MimicError('INVALID_ARGUMENT', '--dark must be auto, never, always or class.');
  }
  return {
    urls: positionals,
    outDir: values.out,
    viewports: parseViewports(
      values.viewports.split(',').filter((s) => s.trim() !== ''),
      limits,
    ),
    screenshotMode: screenshotMode as ScreenshotMode,
    darkMode: darkMode as AnalyzeArgs['darkMode'],
    probeStates: values['probe-states'],
    limits,
    allowPrivate: values['allow-private'],
    force: values.force,
    json: values.json,
    quiet: values.quiet,
    help: values.help,
  };
}
