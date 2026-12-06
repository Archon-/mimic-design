# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Cross-origin stylesheets are read: the bundled runtime parses the stylesheet responses the
  browser already downloaded through the policy proxy, so their custom properties, breakpoints
  and state rules are no longer missing. No extra requests; URLs and CSS text are not stored.
  Sizes are checked while the body downloads, bodies still loading are waited for at most 2 s,
  and `@import` rules inside recovered sheets are followed (unreadable imports are reported).
  `analysis.json` stats gain `stylesheetsRecovered`.
- `analyze --probe-states`: measures hover, focus-visible and active styles of buttons, links and
  inputs by forcing pseudo-classes through DevTools (no events are dispatched). Elements are
  probed one at a time, transitions declared by the forced state are waited for, and waiting is
  capped at 20 s per capture. Measured states are marked `source: "probed"` and _(measured)_ in
  DESIGN.md.
- Per-component token sets: `component.<kind>.<variant>.*` in tokens.json for buttons, inputs,
  cards, badges, links and navigation (colours, border, radius, padding, type, height, shadow and
  per-state values), referencing primitives where they match, and `--<kind>-<variant>-*` in
  tokens.css. Component variants in `analysis.json` gain `states`.
- Better semantic inference: roles are inferred per page and voted when several URLs are
  analysed (text colours only among pages that agree on their base colour); the foreground is
  chosen from text on the page background; new `surface-foreground`
  and `brand` roles. `brand` is sampled from the logo area of the screenshot (only the colour is
  kept) or taken from a coloured text wordmark, and raises `primary` confidence when they match.

### Changed

- The shadcn/ui export uses the measured `surface` / `surface-foreground` pair for `--card` and
  `--card-foreground` when there is one.
- DESIGN.md labels component variants with the token-set names (`button.primary`) and lists
  states under the variant they apply to.

### Fixed

- Pages are loaded in full Chromium's new headless mode instead of the headless shell. On Linux
  the shell sent trusted hover events at (0, 0) after every navigation, so the top-left element
  (often the logo or a skip link) was measured in its `:hover` state.
- shadcn/ui export: `--primary-foreground` is always written with `--primary` (derived white or
  near-black when not measured), and `--font-sans` is the body font stack instead of a
  `var(--font-*)` that only tokens.css defined.
- Tokens Studio export: tokens that reference a rejected token (also inside composite values)
  are left out, so every reference in the file resolves.

## [0.3.0] - 2026-11-29

### Added

- `export --tailwind <path>`: Tailwind CSS v4 `@theme` file with dark overrides.
- `export --shadcn <path>`: shadcn/ui theme in OKLCH (`:root`, `.dark`, `@theme inline`). Roles
  the site doesn't show are derived or use shadcn's default, and are marked in comments.
- `export --tokens-studio <path>`: tokens for the Tokens Studio Figma plugin (not verified in
  Figma).
- Style Dictionary 5 configuration example in `examples/style-dictionary/`.
- `docs/integrations.md` and the skill reference `references/integrations.md`.
- `tailwindcss` 4.3.5 as a dev dependency, used by tests to compile the exports.

### Changed

- `tokens.css` generation shares its declaration logic with the new exports
  (`collectDeclarations`). The output is unchanged.

## [0.2.0] - 2026-11-29

### Added

- `compare <reference> <implementation>`: measured differences per section (colours,
  typography, spacing, shapes, layout, motion, components) and coarse screenshot similarity per
  viewport, with `--min` for CI use.
- `audit <implementation> --against <system>`: off-system colours, font families, font sizes,
  spacing values and radii against a DESIGN.md, `tokens.json`, `analysis.json` or output
  directory (rejected tokens excluded), with `--strict`.
- `blend <selection.json>`: one design system from sections of several analyses, with
  provenance in `blend.json` and in DESIGN.md.
- `screenshots <png…>`: colour estimate from PNG screenshots when no browser is available. Every
  token is `inferred` with confidence 0.4 or lower.
- `analyze --dark class`: renders a declared class-based dark theme by setting the conventional
  dark class and attributes on `<html>`, and captures it with `themeTrigger: "class"`.
- The collector reports `classDarkRules` (rules that target a conventional dark-theme selector),
  so `--dark class` also works for themes declared without custom properties.
- Built-in PNG decoder and similarity metric (no new dependency).
- Skill references `operations.md` (the new commands) and `untrusted-content.md`.
- Getting started guide (`docs/getting-started.md`) covering installation, first-run setup,
  reviewing results, exporting, using the tokens and common errors.
- Logo, dark-mode variant and social preview image in `docs/assets/`.
- `SECURITY.md`, `CODE_OF_CONDUCT.md`, issue forms, a pull request template and a Dependabot
  configuration.
- `author`, `homepage`, `repository` and `bugs` fields in `package.json`.

### Security

- Untrusted content protocol for agents (`references/untrusted-content.md`), referenced from
  the skill's ground rules. Screenshots are named as the one unreduced input.

### Changed

- Schema version 1.1.0: the `blend` and `screenshots` acquisition methods. Analyses from 0.1.0
  remain readable.
- `ingest` accepts only the browser methods (`playwright-mcp`, `chrome-devtools-mcp`,
  `other-browser`).
- README rewritten with the logo, badges, a short quick start and a documentation index. The
  README, CLI reference, planning and skill documents describe Compare, Audit and Blend as
  implemented.
- TASKS.md marks the CI workflow as done; it passes on GitHub Actions.

## [0.1.0] - 2026-11-29

Initial MVP (not yet published).

### Added

- Agent Skill `mimic-design` (Agent Skills specification) with progressive-disclosure references
  and templates.
- Self-contained bundled CLI `scripts/mimic.mjs` with `analyze`, `ingest`, `export`,
  `validate`, `inspect` and `doctor`; standalone in-page `scripts/collector.js` for Playwright
  MCP and Chrome DevTools MCP.
- Playwright acquisition: responsive viewports, viewport/full-page screenshots, automatic dark
  capture for `prefers-color-scheme`, isolated contexts, time/request/element/size limits.
- Collector isolation: measurements run in a CDP isolated world, unaffected by page scripts.
- Network policy: scheme and credential checks, DNS-based address classification, a local
  policy proxy for every browser connection (redirects included), blocked downloads, service
  workers, WebSockets, popups and media.
- Deterministic extraction: OKLab colour clustering and naming, semantic roles with confidence,
  typography roles and scale, spacing base unit, radii, borders, shadows, gradients, filters,
  motion, containers, grids, breakpoints, density, responsive comparison, components with
  stylesheet states, accessibility signals, light/dark themes.
- Artifacts: `manifest.json`, `analysis.json`, DTCG 2025.10 `tokens.json`, Tailwind-compatible
  `tokens.css`, design.md-format `DESIGN.md` draft with interpretation blocks, `.gitignore`.
- Guarded exports into a project (never overwrite without `--force`, refuse drafts).
- Optional Impeccable integration guidance and detection.
- Unit, integration (local fixtures), end-to-end and portability tests; CI workflow.
