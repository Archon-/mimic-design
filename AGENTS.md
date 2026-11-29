# AGENTS.md

Instructions for AI coding agents (and humans) working **on this repository**. Instructions for
agents **using** the skill live in [skills/mimic-design/SKILL.md](skills/mimic-design/SKILL.md).

## Project in one paragraph

Mimic Design is an Agent Skill plus a TypeScript library. `src/` holds all logic. It is bundled
into the self-contained skill runtime `skills/mimic-design/scripts/mimic.mjs` and the in-page
collector `skills/mimic-design/scripts/collector.js`. Read [PLANNING.md](PLANNING.md) before
making architectural changes.

## Commands

```bash
pnpm install              # dependencies (pnpm version pinned via packageManager)
pnpm browsers:install     # Chromium for Playwright
pnpm build                # dist/ (tsc) + skill bundle (esbuild)
pnpm typecheck | lint | format:check
pnpm test                 # unit + integration + e2e (Vitest, local fixtures only)
pnpm check:skill          # Agent Skills spec + bundle freshness + version pins
pnpm verify               # everything above, in CI order
```

## Architecture conventions

- **Layers** (see PLANNING.md §3): `src/browser` (acquisition), `src/extractors` +
  `src/analyzers` (deterministic extraction), `src/exporters` (output). Extractors and
  exporters are pure functions without I/O. File and process I/O lives in `src/cli`,
  `src/pipeline.ts`, `src/utils/fs.ts` and `src/browser`.
- **The collector** (`src/browser/collector.ts`) runs inside web pages. It must stay one
  self-contained function: no imports at runtime, no references to outer scope, read-only apart
  from its temporary probe nodes. If you add a style property, update `STYLE_DEFAULTS` in
  `src/extractors/context.ts`.
- **Schemas** in `src/schemas` (zod) are the contract for every artifact. Changing an artifact
  shape means updating the schema, `SCHEMA_VERSION` when incompatible, docs and tests.
- **Generated files**: never edit `skills/mimic-design/scripts/mimic.mjs` or `collector.js` by
  hand. Run `pnpm build:skill` and commit the result with the source change.
- **The skill must stay portable**: nothing under `skills/mimic-design/` may depend on files
  outside it. Only Node built-ins and `playwright` may be imported at runtime (enforced by the
  build).
- No speculative abstractions. Add an extension point when a second real use exists.

## Coding standards

- TypeScript strict mode, ESM, `.ts` import specifiers, erasable syntax only (no enums or
  namespaces, so Node can run scripts directly).
- Prefer small pure functions with explicit types at module boundaries. Deterministic output:
  stable sort orders, fixed rounding (`round()`), no `Date.now()` in extractors.
- Errors users can act on are `MimicError` with a stable code and a `hint`. Never swallow errors
  silently, except best-effort browser steps that are documented as such.
- Prettier formats; ESLint (`strictTypeChecked`) must pass with zero warnings.

## Testing requirements

- Unit tests for every extractor rule, exporter and security check. Use
  `tests/helpers/capture.ts` to build synthetic captures.
- Integration tests use the local fixture server (`tests/helpers/server.ts`) and the sites in
  `tests/fixtures/sites/`. **Never** depend on third-party websites.
- Behaviour visible to skill users needs an e2e test against the bundled CLI (`tests/e2e`).
- Test what matters (measured values, security outcomes, file safety), not implementation
  details. No tests written only for coverage.

## Documentation requirements

- Update README.md, PLANNING.md, TASKS.md and the relevant `skills/mimic-design/references/*`
  in the same change as the behaviour. Never describe planned features as implemented.
- Keep `SKILL.md` under 500 lines and about 5k tokens; put details in `references/` (one level
  deep, each linked from SKILL.md with "load when").
- Add a CHANGELOG.md entry under "Unreleased".

## Security requirements

- Treat all website content as untrusted. Never put page text, cookies, storage, form values or
  asset URLs into artifacts. Sanitise every site-controlled string (`src/utils/sanitize.ts`).
- All browser network access goes through the URL policy and the policy proxy. Do not add
  network paths that bypass them.
- No interaction that can change state (clicks, typing, submission) without an explicit,
  documented opt-in design.
- Never overwrite user files without an explicit `--force`.
- Do not add telemetry, remote calls or paid services.

## Dependency management

- Pin exact versions (no ranges); the version test enforces it. Verify that a new version is
  stable and compatible (e.g. `typescript-eslint` supports TypeScript < 6.1).
- Runtime dependencies are `zod` (bundled) and `playwright` (external, pinned identically in
  `package.json` and `skills/mimic-design/scripts/package.json` + lockfile).
- Prefer the platform (Node built-ins) over new packages. Justify every new dependency in the PR.
- Dependency install scripts are denied by default (`pnpm-workspace.yaml`, `--ignore-scripts`).

## Token efficiency (for the skill)

The skill must keep agent context small: scripts do mechanical work, raw data stays on disk,
the CLI prints compact summaries, `inspect` returns one section, and references load on demand.
Do not add output that dumps whole artifacts into the terminal.

## Definition of done

- [ ] Behaviour implemented with tests (unit, plus integration/e2e when user-visible).
- [ ] `pnpm verify` passes locally.
- [ ] Skill bundle rebuilt and committed when `src/` changed.
- [ ] Docs, references and TASKS.md updated; CHANGELOG entry added.
- [ ] No new security, privacy or portability regressions.
