# Mimic Design

**Reverse-engineer design. Build with intention.**

Mimic Design is an open-source [Agent Skill](https://agentskills.io/) that measures the visual
design language of a reference website and turns it into a structured, reusable design system:
W3C DTCG design tokens, CSS custom properties and an implementation-ready `DESIGN.md`. It works
with Claude Code, Codex, Cursor and any other agent that supports Agent Skills.

> Status: **v0.1.0 (MVP)**. Analyze, Extract, Document and basic Export are implemented and
> tested. Blend, Compare, Apply and Audit are planned; see [Roadmap](#roadmap).

## Why

Ask an AI coding agent for "a clean interface like Linear" and you get its average idea of
clean. Screenshots help, but the agent still guesses colours, sizes and spacing, spends many
tokens doing it, and writes nothing down for next time.

Mimic Design splits the job:

1. **Deterministic scripts measure.** A headless browser reads computed styles and stylesheets
   at several viewports, then fixed algorithms cluster colours, recover the type hierarchy,
   detect the spacing grid, radii, shadows, motion, breakpoints and components.
2. **The agent interprets.** It receives a compact summary and screenshots and writes the parts
   that need judgement (philosophy, atmosphere, principles, do's and don'ts) into a DESIGN.md
   draft, labelling every claim as measured, observed or inferred.

The goal is design language, not cloning: no assets are downloaded or copied, and page text is
never collected.

## What it produces

```text
.mimic/
├── manifest.json     sources, viewports, method, limits, warnings, limitations
├── analysis.json     the structured deterministic analysis
├── tokens.json       W3C DTCG 2025.10 tokens with status + confidence per token
├── tokens.css        CSS custom properties (Tailwind CSS v4 namespaces)
├── DESIGN.md         design.md-format draft for the agent to complete
├── raw/              collector output (reused by `export --regenerate`)
└── screenshots/      mobile.png, tablet.png, desktop.png (+ desktop-dark.png)
```

See [examples/basic-fixture](examples/basic-fixture): the raw draft
([DESIGN.draft.md](examples/basic-fixture/DESIGN.draft.md)), the version completed by an agent
([DESIGN.md](examples/basic-fixture/DESIGN.md)), tokens and screenshots.

Excerpt of a generated `tokens.css`:

```css
:root {
  /* color.palette */
  --color-blue-600: #2563eb;
  /* color.semantic */
  --color-primary: var(--color-blue-600); /* inferred, confidence 0.85 */
  /* typography */
  --text-h1: 56px;
  --text-h1--line-height: 1.1;
  --text-h1--letter-spacing: -1.68px;
  --text-h1--font-weight: 800;
  /* spacing */
  --spacing-md: 24px;
  /* radius */
  --radius-md: 8px;
}
```

## Key capabilities

| Capability                                                                                                                         | Status                                                    |
| ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Responsive capture (mobile 390×844, tablet 768×1024, desktop 1440×900, custom) with viewport or full-page screenshots              | Implemented                                               |
| Computed-style extraction with deduplication and element caps                                                                      | Implemented                                               |
| Stylesheet inspection: custom properties (incl. shadcn HSL channels), media queries, `@font-face`, `:hover`/`:focus-visible` rules | Implemented                                               |
| Colour clustering in OKLab, deterministic naming, semantic roles with confidence                                                   | Implemented                                               |
| Typography roles (h1–h6, body, label, code), scale ratio, monospace, web font detection                                            | Implemented                                               |
| Spacing base unit and scale, radii, borders, shadows, gradients, filters, motion                                                   | Implemented                                               |
| Layout: containers, grid columns, breakpoints, density, responsive comparison                                                      | Implemented                                               |
| Components: buttons, inputs, cards, navigation, header, footer, badges, links, tables, dialogs                                     | Implemented                                               |
| Light/dark: rendered `prefers-color-scheme` themes, declared `.dark` class themes                                                  | Implemented                                               |
| Accessibility signals: WCAG contrast, small text, focus rules, reduced motion                                                      | Implemented                                               |
| Exports: DTCG `tokens.json`, `tokens.css`, design.md-format `DESIGN.md`, guarded copy into a project                               | Implemented                                               |
| MCP fallback: run `collector.js` in Playwright MCP / Chrome DevTools MCP, then `ingest`                                            | Implemented                                               |
| Screenshot-only workflow                                                                                                           | Guided (template + instructions, no automatic extraction) |
| Blend, Compare, Audit, Tailwind/shadcn/Figma exporters                                                                             | Planned                                                   |

## Installation

### As an Agent Skill (recommended)

With the [Skills CLI](https://github.com/vercel-labs/skills) (Node.js 22.20+):

```bash
# into the current project
npx skills add Archon-/mimic-design --skill mimic-design

# for one agent, or globally
npx skills add Archon-/mimic-design --skill mimic-design -a claude-code
npx skills add Archon-/mimic-design --skill mimic-design -a codex -g
```

> The repository path comes from this clone's `origin` remote and assumes the repository is
> published there. For a fork, replace `Archon-` with its owner, or install from a local clone:
> `npx skills add ./path/to/mimic-design --skill mimic-design`.

The skill is self-contained: `scripts/mimic.mjs` is a single bundled file. On first use the
agent runs `doctor`, which prints two setup commands for the pinned Playwright runtime. The
agent asks you before running them, because they download Chromium (~150 MB):

```bash
npm ci --prefix "<skill-dir>/scripts" --ignore-scripts --no-audit --no-fund
node "<skill-dir>/scripts/node_modules/playwright/cli.js" install chromium
```

Use the paths exactly as `doctor` prints them; they are resolved real paths.

Manual install: copy `skills/mimic-design/` into `.claude/skills/` (Claude Code) or
`.agents/skills/` (Codex, Cursor, OpenCode, Gemini CLI, GitHub Copilot).

### For development

Requires Node.js 24 and pnpm (the pinned version is selected automatically via `packageManager`).

```bash
pnpm install
pnpm browsers:install   # Chromium for Playwright
pnpm verify             # lint, format check, typecheck, build, skill checks, all tests
```

## Quick start

Ask your agent:

> Analyze the design of https://example.com and create a DESIGN.md I can use for my app.

Or run the bundled CLI yourself:

```bash
node skills/mimic-design/scripts/mimic.mjs doctor
node skills/mimic-design/scripts/mimic.mjs analyze https://example.com
node skills/mimic-design/scripts/mimic.mjs inspect typography.roles
node skills/mimic-design/scripts/mimic.mjs validate
node skills/mimic-design/scripts/mimic.mjs export --design-md ./DESIGN.md
```

Try it on the bundled fixture sites:

```bash
PORT=4173 pnpm fixtures:serve &
pnpm analyze http://127.0.0.1:4173/basic/ --out .mimic/basic
```

Full command reference: [docs/cli.md](docs/cli.md).

## Example prompts

| Agent       | Prompt                                                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Claude Code | "Use mimic-design to extract the design system from https://example.com and write DESIGN.md for this repo."                    |
| Codex       | "Run the mimic-design skill on http://localhost:3000 and tell me which colours and spacing values are inconsistent."           |
| Cursor      | "With mimic-design, analyze https://example.com/pricing at mobile and desktop and generate tokens.css for our Tailwind setup." |
| Any         | "Reproduce the aesthetic of https://example.com in our landing page without copying its branding."                             |
| Any         | "Combine the typography of site A with the colour system of site B." (manual blend, see the skill)                             |

More in [examples/prompts.md](examples/prompts.md).

## Supported agents

Any agent that reads Agent Skills (`SKILL.md` + `scripts/` + `references/`) and can run Node.js:
Claude Code, Codex, Cursor, OpenCode, Gemini CLI, GitHub Copilot and others supported by the
Skills CLI. The skill uses no agent-specific features. Agents without shell access can still use
the screenshot-only workflow.

## Impeccable integration

[Impeccable](https://impeccable.style/) is an optional, complementary design skill. Mimic's
DESIGN.md follows the same [design.md format](https://github.com/google-labs-code/design.md)
that Impeccable reads (YAML token front matter + canonical sections), and tests run it through
the official `@google/design.md` linter. Mimic never installs or invokes Impeccable, never writes
`PRODUCT.md` or `.impeccable/`, and works fully without it. Recommended workflow: analyze a
reference with Mimic → export DESIGN.md → `/impeccable init` for product context → build and
polish with Impeccable. Details: [skills/mimic-design/references/impeccable.md](skills/mimic-design/references/impeccable.md).

## Architecture

```text
Layer 1  Acquisition        src/browser     URL policy · policy proxy · Playwright · in-page collector
Layer 2  Extraction         src/extractors  colours · type · spacing · shapes · effects · motion · layout · components
                            src/analyzers   raw → analysis.json, semantic inference with confidence
Layer 3  Interpretation     host agent      guided by SKILL.md + references/
Layer 4  Output             src/exporters   DTCG tokens · CSS · DESIGN.md · summary
```

The library in `src/` is the single source of truth. `pnpm build:skill` bundles it with esbuild
into `skills/mimic-design/scripts/mimic.mjs` (Playwright stays external) and emits the
standalone `collector.js`. Both are committed, and CI fails when they are stale. Decisions and
data flow: [PLANNING.md](PLANNING.md). Distribution: [docs/skill-distribution.md](docs/skill-distribution.md).

## Security and responsible use

- Website content is treated as untrusted. Artifacts contain measurements, never page text,
  cookies, storage, form values or asset URLs. Site-controlled strings (font names, custom
  property names) are sanitised and length-capped.
- Only `http(s)` URLs without credentials. Loopback is allowed when you target a local app.
  Private, link-local and CGNAT ranges need `--allow-private`. Cloud metadata, multicast and
  reserved ranges are always blocked.
- The collector runs in an isolated JavaScript world, so page scripts cannot tamper with the
  measurements.
- All browser traffic, including redirects, goes through a local policy proxy that resolves DNS
  itself and connects only to vetted addresses (protection against SSRF and DNS rebinding).
  WebSockets, service workers, downloads, popups and media are blocked.
- No clicks, typing or form submission: interaction states come from stylesheets.
- Limits on time, requests, elements, output size, pages and full-page height.
- Logins, paywalls and bot protection are not bypassed. Fonts, images and logos are not copied.
- Existing `DESIGN.md` or token files are never overwritten without `--force`; screenshots and
  raw captures are git-ignored by default.

Threat model: [PLANNING.md § Security model](PLANNING.md#7-security-model).

## Current limitations

- Styles are captured at load time. Scroll-, hover- and JavaScript-driven states are only
  partly visible (stylesheet state rules only).
- Cross-origin stylesheets cannot be read, so their custom properties, media queries and
  state rules are missing (computed styles are still measured).
- Semantic roles are heuristics with confidence scores. The agent and the user confirm them.
- Class-based dark themes are reported from declarations, not rendered.
- One origin per run (up to 10 pages). No crawling.
- The MCP fallback cannot isolate the browser context or enforce the network policy.
- Canvas, WebGL, images and video are only visible in screenshots.

## Roadmap

See [TASKS.md](TASKS.md). Next milestones: Compare (screenshot similarity + token diff), Audit
(implementation vs DESIGN.md), Blend (multiple references), Tailwind/shadcn/Figma exporters,
opt-in interaction-state probing, and a published release.

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and
[AGENTS.md](AGENTS.md) (also the instructions for AI coding agents working on this repo).

## License

[MIT](LICENSE)
