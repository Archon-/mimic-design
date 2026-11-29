# Contributing to Mimic Design

Thanks for helping. This guide covers the common kinds of contributions. Read
[AGENTS.md](AGENTS.md) for conventions and the definition of done; it applies to humans too.

## Setup

```bash
pnpm install
pnpm browsers:install
pnpm verify
```

`pnpm verify` must pass before you open a pull request. Tests use local fixture sites only.

## Workflow

1. Open an issue or describe the change in the PR: problem, approach, trade-offs.
2. Make the change with tests. Keep PRs focused.
3. If you touched `src/`, run `pnpm build:skill` and commit the regenerated
   `skills/mimic-design/scripts/mimic.mjs` / `collector.js`.
4. Update docs (README, PLANNING, TASKS, skill references) and add a CHANGELOG entry.

## New extractors

Extractors live in `src/extractors/` and are pure functions over `StyledElement[]` (see
`context.ts`).

1. If you need a new computed property, add it to `PROPS` in `src/browser/collector.ts` **and**
   its default to `STYLE_DEFAULTS` in `src/extractors/context.ts`. Keep the collector
   self-contained.
2. Add the output shape to `src/schemas/analysis.ts`.
3. Wire it into `src/analyzers/analyze.ts`.
4. Expose it where useful: tokens (`src/exporters/dtcg.ts`), CSS (`css.ts`), DESIGN.md
   (`design-md.ts`), summary (`summary.ts`).
5. Unit-test the rule with synthetic captures (`tests/helpers/capture.ts`) and add or extend a
   fixture in `tests/fixtures/sites/` with an integration assertion.

Rules: deterministic, aggregated (no per-element dumps), capped output, and website strings
sanitised.

## Export formats

Exporters are pure functions from `Analysis` or the DTCG tree to text. Framework exports
(Tailwind `@theme`, shadcn, Figma) should read `tokens.json` so user approvals are respected,
live in `src/exporters/`, be selectable through `mimic.mjs export`, and ship with a test that
checks the output in the target tool where feasible.

## Agent integrations

Agent-specific behaviour belongs in documentation, not code. The skill must work with any agent
that supports Agent Skills. To document a new agent or MCP browser: verify the tool names and
parameters against official docs, then update `references/browser-fallbacks.md` or the README.

## Design analysis references

`skills/mimic-design/references/*.md` teach the host agent how to interpret measurements. Keep
them short, factual about what the scripts measure, and explicit about provenance (measured,
observed, inferred). Link every reference from SKILL.md with a "load when" hint; do not chain
references.

## Test fixtures

Fixtures in `tests/fixtures/sites/<name>/` are small static pages with **known** values. Write
them so every interesting value is intentional (colours, spacing scale, type levels), document
the intent in a comment, avoid external resources (except deliberate security cases), and
assert the measured values in `tests/integration/`.

## Bug fixes

Add a failing test first (unit or fixture-based), then fix. For extraction bugs on a public
site, reproduce the relevant CSS in a fixture instead of testing against the site.

## Security issues

Do not open a public issue for vulnerabilities (for example SSRF bypasses or prompt-injection
vectors). Contact the maintainers privately through the repository's security advisory feature.
