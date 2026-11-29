# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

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

- README rewritten with the logo, badges, a short quick start and a documentation index.
- Clearer wording across the docs. The skill distribution notes now cover installing from
  GitHub.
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
