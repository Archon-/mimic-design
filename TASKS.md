# Mimic Design — Tasks

Prioritised backlog. A task is checked only after it was implemented **and** verified
(tests, or the verification step named in its acceptance criteria).

Legend: **AC** = acceptance criteria.

---

## Phase 0 — Research and project foundation

- [x] Research Agent Skills spec, Skills CLI, Impeccable, design.md, DTCG 2025.10, Tailwind v4, shadcn, Playwright, browser MCP servers.
  - AC: findings and decisions recorded in PLANNING.md §2 with sources.
- [x] Scaffold repository (pnpm, TypeScript strict, ESLint, Prettier, Vitest, EditorConfig).
  - AC: `pnpm install`, `pnpm lint`, `pnpm format:check`, `pnpm typecheck` pass on a clean clone.
- [x] Pin toolchain (`packageManager`, exact dependency versions, Node engine).
  - AC: `package.json` has no ranges; versions verified as current stable and compatible.
- [x] CI workflow (install, browsers, lint, format, typecheck, build, bundle freshness, tests, skill runtime).
  - AC: `.github/workflows/ci.yml` runs every check `pnpm verify` runs locally.
  - Status: passing on GitHub Actions since the first push to `main` (2026-11-29).
- [x] Repository documentation (README, PLANNING, TASKS, AGENTS, CLAUDE, CONTRIBUTING, CHANGELOG, LICENSE).
  - AC: docs describe only implemented behaviour as implemented; planned work is labelled.

## Phase 1 — Agent Skill MVP

- [x] `SKILL.md` following the Agent Skills spec with progressive disclosure.
  - AC: `pnpm check:skill` passes (name, description, compatibility limits, links resolve, < 500 lines).
- [x] Reference documents (`analysis-workflow`, `typography`, `colors`, `spacing`, `layout`, `components`, `animations`, `design-tokens`, `impeccable`, `browser-fallbacks`).
  - AC: each is linked from `SKILL.md` with a "when to load" hint; none links further than one level.
- [x] Browser capability detection and fallback order (bundled Playwright → Playwright MCP → DevTools MCP → screenshots).
  - AC: `mimic.mjs doctor` reports Node, Playwright, Chromium, Impeccable; SKILL.md decision rules documented.
- [x] Self-contained skill bundle (`scripts/mimic.mjs`, `scripts/collector.js`, `scripts/package.json`).
  - AC: build fails on non-builtin imports other than `playwright`; portability e2e test passes from a copy outside the repo.
- [x] Assets: `DESIGN.template.md`, `tokens.template.json`.
  - AC: template follows the generated DESIGN.md structure; token template validates against the DTCG schema.

## Phase 2 — Deterministic extraction engine

- [x] URL policy (schemes, credentials, DNS, private ranges, metadata, redirects, subresources).
  - AC: unit tests for each address class; integration test blocks a redirect to a link-local address.
- [x] Policy proxy for all browser traffic (redirect hops, DNS pinning against rebinding).
  - AC: integration tests: redirect to 169.254.169.254 → `URL_BLOCKED`; hostname resolving to a metadata IP → 403 from the proxy.
- [x] Acquisition with limits (viewports, timeouts, request cap, element cap, raw byte cap, full-page height cap).
  - AC: integration tests on fixtures; timeout and download cases fail with actionable errors.
- [x] In-page collector (style table, elements, stylesheet facts, state rules, fonts, custom properties).
  - AC: collector is a single self-contained function; runs via Playwright and as `collector.js`.
- [x] Colour extraction (parse, normalise, cluster, name, roles, contrast).
  - AC: unit tests for all supported syntaxes and clustering; fixture colours recovered exactly.
- [x] Typography extraction (families, styles, hierarchy, scale ratio, monospace).
  - AC: fixture heading levels and body style recovered; unit tests for grouping and ratio.
- [x] Spacing extraction (base unit, scale) for different spacing scales.
  - AC: 8 px fixture → base 8; 4 px-based fixture → base 4.
- [x] Shapes, shadows, gradients, filters, motion, layout, breakpoints, responsive comparison.
  - AC: fixture values recovered; unit tests for shadow parsing and easing normalisation.
- [x] Component detection (buttons, inputs, cards, nav, header, footer, badges, links, tables, dialogs) with state rules.
  - AC: fixture components detected with dominant style and hover/focus rules.
- [x] Semantic inference with confidence and rationale.
  - AC: inferred tokens are marked `inferred`; `primary` on the fixture resolves to the button colour.
- [x] Theme observation (prefers-color-scheme dark rendering, class-based theme declarations).
  - AC: dark fixture yields dark semantic colours and `desktop-dark.png`.
- [x] Artifacts: `manifest.json`, `analysis.json`, `tokens.json` (DTCG 2025.10), `tokens.css`, `DESIGN.md` draft, screenshots.
  - AC: `mimic.mjs validate` passes; DESIGN.md passes `@google/design.md` lint without errors.
- [x] CLI commands `analyze`, `ingest`, `export`, `validate`, `inspect`, `doctor`.
  - AC: e2e smoke test exercises analyze → validate → inspect → export.
- [x] Guarded export of `DESIGN.md` to a project root.
  - AC: refuses to overwrite an existing file without `--force` (unit + e2e).
- [x] Skills CLI installation verified manually (`skills@1.9.1 add <local path> --skill mimic-design -a claude-code`), followed by `doctor` → setup → `analyze` → `validate` from the installed copy.
  - AC: procedure documented in docs/skill-distribution.md.
- [x] Example output with a completed DESIGN.md (examples/basic-fixture).

## Phase 3 — Advanced design intelligence

- [x] Blend: combine selected characteristics from multiple analyses into one system.
  - AC: `blend` takes ≥ 2 analysis directories plus a selection file; provenance kept per token.
  - Done in 0.2.0: provenance is kept per section (`blend.json`, Blend Provenance in DESIGN.md); tokens inherit their section's source. Per-token overrides are not supported.
- [x] Compare: implementation vs reference (screenshot similarity + measured token diffs).
  - AC: report with per-viewport similarity and token deltas; tests on fixture pairs.
  - Done in 0.2.0. Similarity uses a built-in PNG decoder and a pixelmatch-style YIQ metric on a coarse grid (no extra dependency), so it is a rough signal, not a visual regression tool.
- [x] Audit: implementation vs DESIGN.md (off-system colours, spacing, radii, type styles).
  - AC: findings with element counts; no false positives on the fixture that defines the system.
  - Done in 0.2.0. Against its own `analysis.json` the fixture audits at 100%. Against its `tokens.json` one finding remains (a 12px style that is not a type role); that is intended, because only roles are tokens.
- [~] Screenshot-only analysis (palette quantisation, layout estimates) when no browser is available.
  - AC: all values labelled `visually-estimated`; works offline.
  - Done in 0.2.0 for colours (`mimic.mjs screenshots`): tokens are `inferred`, confidence ≤ 0.4, noted as visually estimated. Layout, type and spacing estimates are not implemented.
- [x] Interaction-state probing (opt-in hover/focus on non-submitting elements).
  - Done as `analyze --probe-states`: `CSS.forcePseudoState` on up to 24 buttons, links and inputs of the primary viewport (hover, focus-visible, active); changed computed values are stored as `source: "probed"` state rules. No events are dispatched; an integration test uses an event tripwire fixture.
- [x] Render class-based dark themes (opt-in: toggle `.dark` / `data-theme` on `<html>` in an isolated context) instead of only reporting declarations.
  - Done in 0.2.0 as `analyze --dark class`; integration tests on the class-theme fixture. Only the conventional class and attribute names are toggled.
- [x] Read cross-origin stylesheets through the policy proxy (fetch CSS text server-side) to recover their custom properties, media queries and state rules.
  - AC: never clicks, types or submits; documented safety rules.
  - Done without a new fetch: the bodies of stylesheet responses the browser already loaded through the proxy are parsed in a detached `CSSStyleSheet` (40 sheets / 2 MB each / 8 MB per load). Bundled runtime only; URLs and text are never stored.
- [x] Component-level extraction (per-component token sets and HTML-free specs).
  - Done as `component.<kind>.<variant>.*` in tokens.json (references to primitives where values match, per-variant states) and `--<kind>-<variant>-*` in tokens.css. Variant names (button primary/secondary by the inferred primary colour) are shared with DESIGN.md. States are attached to the variants whose elements they matched.
- [x] Better semantic inference (role voting across pages, text/background pairs, brand colour from logo area without copying the logo).
  - Roles are inferred per page and voted (agreement scales confidence). Foreground comes from text on the page background; `surface-foreground` pairs text with the card surface (used for shadcn `card`). `brand` is the dominant saturated colour inside the logo box of the screenshot (located from element boxes; only the colour is kept), or a coloured text wordmark; it backs up and confirms `primary`.

## Phase 4 — Framework integrations

- [x] Tailwind CSS v4 `@theme` export.
  - AC: generated CSS compiles with Tailwind 4 in a test project.
  - Done in 0.3.0 as `export --tailwind`. Unit tests compile the output with `tailwindcss` 4.3.5 and check the generated utilities.
- [x] shadcn/ui theme export (`--background`, `--primary`, … in OKLCH, `@theme inline` mapping).
  - Done in 0.3.0 as `export --shadcn`. Roles the site doesn't show are derived or use shadcn's default and are marked in comments. Not run inside a shadcn project.
- [~] Figma-compatible tokens (DTCG import path verified with a Figma plugin or Tokens Studio).
  - Done in 0.3.0 as `export --tokens-studio`: hex and `"16px"` string values, references kept. The structure follows the plugin documentation; it has not been imported into Figma.
- [ ] Optional Impeccable sidecar (`.impeccable/design.json`) export, only if its schema is stable and the user asks.
- [x] Style Dictionary configuration example.
  - `examples/style-dictionary/config.mjs`, run by hand with Style Dictionary 5.8.0 against a Mimic `tokens.json`. CI does not run it.

- [ ] Motion tokens in DESIGN.md front matter once the design.md linter and Impeccable support a `motion` group.

## Phase 5 — Distribution and community adoption

- [ ] Publish the repository and verify `npx skills add Archon-/mimic-design` end to end on Claude Code, Codex and Cursor.
  - AC: install + first-run setup + analysis succeed in each agent; README commands confirmed.
  - Status: repository is public. Verified for the Claude Code target with `skills@1.9.1` (install from GitHub, `doctor`, setup, `analyze`, `validate`, draft refusal on `export`). Codex and Cursor not yet verified.
- [ ] Release process (CHANGELOG, tags, bundle provenance).
- [ ] Optional npm package / standalone CLI (`npx mimic-design analyze`).
- [ ] MCP server exposing analyze/inspect.
- [ ] Example gallery of analyses of the project's own fixture sites.
- [ ] Contributor guides for new extractors and exporters with templates.
