/**
 * Mimic Design — public library API.
 *
 * The Agent Skill uses the bundled CLI (skills/mimic-design/scripts/mimic.mjs); this module
 * exposes the same layers for programmatic use and tests.
 */

// Layer 1 — acquisition
export { acquire, type AcquireOptions, type AcquireResult } from './browser/acquire.ts';
export { collectPage } from './browser/collector.ts';
export { loadPlaywright, PLAYWRIGHT_VERSION } from './browser/playwright.ts';
export {
  classifyIp,
  createRequestGuard,
  validateTargetUrl,
  type AddressClass,
  type Resolver,
} from './browser/url-policy.ts';

// Layer 2 — deterministic extraction
export { buildAnalysis, type AnalyzeOptions } from './analyzers/analyze.ts';

// Layer 4 — output
export { buildCss } from './exporters/css.ts';
export { buildDesignMd, pendingInterpretations } from './exporters/design-md.ts';
export { buildTokens } from './exporters/dtcg.ts';
export { runAnalysis, writeArtifacts, type ArtifactResult } from './pipeline.ts';
export { validateArtifacts, checkDesignMd, type ValidationReport } from './validate.ts';

// Schemas and configuration
export { AnalysisSchema, type Analysis } from './schemas/analysis.ts';
export { ManifestSchema, type Manifest } from './schemas/manifest.ts';
export { CollectorResultSchema, RawCaptureSchema, type RawCapture } from './schemas/raw.ts';
export { validateTokens, flattenTokens } from './schemas/dtcg.ts';
export {
  DEFAULT_LIMITS,
  VIEWPORT_PRESETS,
  parseViewport,
  type Limits,
  type Viewport,
} from './config.ts';
export { MimicError, type MimicErrorCode } from './errors.ts';
export { SCHEMA_VERSION, TOOL_VERSION } from './version.ts';
