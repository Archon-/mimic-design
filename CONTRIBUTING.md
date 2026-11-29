# Contributing to Mimic Design

Thanks for helping. This guide covers the usual kinds of contributions. [AGENTS.md](AGENTS.md)
has the conventions and the definition of done, and it applies to people as well as agents.
Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Setup

```bash
pnpm install
pnpm browsers:install
pnpm verify
```

`pnpm verify` must pass before you open a pull request. Tests use local fixture sites only.

## Workflow

1. Open an issue first for anything larger than a small fix, using the bug or feature template.
   For small fixes, explain the problem and your approach in the pull request.
2. Make the change with tests. Keep pull requests focused on one thing.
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

## Updating Playwright

Playwright is pinned in three places that must stay identical: the root `package.json`,
`skills/mimic-design/scripts/package.json` with its lockfile, and the `PLAYWRIGHT_VERSION`
constant in `src/browser/playwright.ts`, which `doctor` reports. `tests/unit/versions.test.ts`
fails when they differ, and Dependabot skips Playwright for that reason. To update it:

```bash
# 1. Set the new version in both package.json files and in PLAYWRIGHT_VERSION, then:
pnpm install
npm install --prefix skills/mimic-design/scripts --package-lock-only --ignore-scripts
pnpm browsers:install
pnpm verify   # also rebuilds skills/mimic-design/scripts/mimic.mjs
```

Commit the regenerated `mimic.mjs` together with the version change.

## Bug fixes

Add a failing test first (unit or fixture-based), then fix. For extraction bugs on a public
site, reproduce the relevant CSS in a fixture instead of testing against the site.

## Security issues

Please don't open a public issue for a vulnerability, such as an SSRF bypass or a prompt-injection
vector. [SECURITY.md](SECURITY.md) explains how to report it privately.
