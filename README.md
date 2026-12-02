<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg">
    <img alt="Mimic Design" src="docs/assets/logo-light.svg" width="440">
  </picture>
</p>

<p align="center"><strong>Reverse-engineer design. Build with intention.</strong></p>

<p align="center">
  <a href="https://github.com/Archon-/mimic-design/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/Archon-/mimic-design/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-6B6B76"></a>
  <a href="CHANGELOG.md"><img alt="Version 0.3.0" src="https://img.shields.io/badge/version-0.3.0-F2452B"></a>
  <img alt="Node.js 22 or newer" src="https://img.shields.io/badge/node-%E2%89%A5%2022-5FA04E?logo=nodedotjs&logoColor=white">
  <a href="https://agentskills.io/"><img alt="Agent Skill" src="https://img.shields.io/badge/Agent%20Skill-agentskills.io-6B6B76"></a>
  <a href="https://www.designtokens.org/TR/2025.10/format/"><img alt="Design tokens: DTCG 2025.10" src="https://img.shields.io/badge/tokens-DTCG%202025.10-6B6B76"></a>
</p>

<p align="center">
  <a href="docs/getting-started.md">Getting started</a> ·
  <a href="docs/cli.md">CLI reference</a> ·
  <a href="examples/basic-fixture">Example output</a> ·
  <a href="TASKS.md">Roadmap</a>
</p>

Mimic Design is an open-source [Agent Skill](https://agentskills.io/) for Claude Code, Codex,
Cursor and other coding agents. Give it a website and it measures the visual design: colours,
type scale, spacing, radii, shadows, motion, layout and components. You get W3C design tokens,
CSS custom properties and a `DESIGN.md` that your agent can build from.

> [!NOTE]
> Mimic Design is at version 0.3.0. Analyze, Extract, Document, Export, Compare, Audit and Blend
> are implemented and tested, plus a colour estimate from screenshots and exports for Tailwind CSS
> v4, shadcn/ui and Tokens Studio. A few extraction improvements are still planned (see
> [TASKS.md](TASKS.md)).

## 🤔 Why

Ask a coding agent for "a clean interface like Linear" and you get its average idea of clean.
Screenshots help, but the agent still guesses colours, sizes and spacing, spends a lot of tokens
doing it, and writes nothing down for next time.

Mimic splits the job in two. Scripts do the measuring: a headless browser reads computed styles
and stylesheets at several screen sizes, and fixed algorithms cluster the colours, recover the
type hierarchy and find the spacing grid, radii, shadows, motion, breakpoints and components.
The agent then reads a compact summary and the screenshots and writes the parts that need
judgement (philosophy, atmosphere, principles, do's and don'ts) into `DESIGN.md`. Every claim
is labelled as measured, observed or inferred, so you can tell a number from an opinion.

Mimic is for learning a design language. It doesn't download the site's assets or extract its
text. The screenshots are the only picture of the page it keeps, and they stay on your machine.

## 🚀 Quick start

1. Install the skill in the project you are building:

   ```bash
   npx skills add Archon-/mimic-design --skill mimic-design -a claude-code
   ```

2. Open your agent in that project and ask:

   > Analyze the design of https://example.com and create a DESIGN.md for this project.

3. On the first run, the agent asks to install its browser runtime (Playwright and Chromium,
   about 150 MB). Approve it once.

The agent measures the site, finishes `DESIGN.md` with you and copies it into your project when
you say so. The **[getting started guide](docs/getting-started.md)** walks through each step,
including what to check in the results and how to use the tokens with plain CSS, Tailwind or
shadcn/ui.

## 📦 What you get

```text
.mimic/
├── DESIGN.md         design.md-format document, finished by your agent
├── tokens.json       W3C DTCG 2025.10 tokens with a status and confidence per token
├── tokens.css        CSS custom properties (Tailwind CSS v4 namespaces)
├── analysis.json     the full structured analysis
├── manifest.json     sources, viewports, method, limits and warnings
├── raw/              browser captures, reused by `export --regenerate`
└── screenshots/      mobile.png, tablet.png, desktop.png (+ desktop-dark.png)
```

A slice of a generated `tokens.css`:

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

The [basic-fixture example](examples/basic-fixture) has a complete run: the generated draft
([DESIGN.draft.md](examples/basic-fixture/DESIGN.draft.md)), the version an agent finished
([DESIGN.md](examples/basic-fixture/DESIGN.md)), the tokens and the screenshots.

## ✨ Features

| Capability                                                                                                                                   | Status                   |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Responsive capture at mobile 390×844, tablet 768×1024, desktop 1440×900 or custom sizes, with viewport or full-page screenshots              | ✅ Implemented           |
| Computed-style extraction with deduplication and element caps                                                                                | ✅ Implemented           |
| Stylesheet facts: custom properties (including shadcn HSL channels), media queries, `@font-face`, `:hover` and `:focus-visible` rules        | ✅ Implemented           |
| Colour clustering in OKLab, deterministic names, semantic roles with confidence                                                              | ✅ Implemented           |
| Typography roles (h1 to h6, body, label, code), scale ratio, monospace and web font detection                                                | ✅ Implemented           |
| Spacing base unit and scale, radii, borders, shadows, gradients, filters, motion                                                             | ✅ Implemented           |
| Layout: containers, grid columns, breakpoints, density, comparison across viewports                                                          | ✅ Implemented           |
| Components: buttons, inputs, cards, navigation, header, footer, badges, links, tables, dialogs                                               | ✅ Implemented           |
| Light and dark: rendered `prefers-color-scheme` themes, declared `.dark` class themes, and class themes rendered on request (`--dark class`) | ✅ Implemented           |
| Accessibility signals: WCAG contrast, small text, focus rules, reduced motion                                                                | ✅ Implemented           |
| Exports: DTCG `tokens.json`, `tokens.css`, design.md-format `DESIGN.md`, guarded copy into your project                                      | ✅ Implemented           |
| Fallback through Playwright MCP or Chrome DevTools MCP (`collector.js` + `ingest`)                                                           | ✅ Implemented           |
| Compare an implementation with a reference: measured differences per section, plus coarse screenshot similarity                              | ✅ Implemented           |
| Audit an implementation against `DESIGN.md`, `tokens.json` or an analysis: off-system colours, fonts, sizes, spacing and radii               | ✅ Implemented           |
| Blend sections of several analyses into one system, with provenance per section                                                              | ✅ Implemented           |
| Colour estimate from PNG screenshots when no browser is available (colours only, labelled as estimated)                                      | ✅ Implemented           |
| Screenshot-only workflow for everything else (template and instructions)                                                                     | 🧭 Guided                |
| Tailwind CSS v4 `@theme` and shadcn/ui theme exports (compiled with Tailwind 4 in tests)                                                     | ✅ Implemented           |
| Tokens Studio (Figma) tokens export; Style Dictionary configuration example                                                                  | 🧪 Not verified in Figma |

## 💬 Example prompts

| Agent       | Prompt                                                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Claude Code | "Use mimic-design to extract the design system from https://example.com and write DESIGN.md for this repo."                    |
| Codex       | "Run the mimic-design skill on http://localhost:3000 and tell me which colours and spacing values are inconsistent."           |
| Cursor      | "With mimic-design, analyze https://example.com/pricing at mobile and desktop and generate tokens.css for our Tailwind setup." |
| Any         | "Reproduce the aesthetic of https://example.com in our landing page without copying its branding."                             |
| Any         | "Combine the typography of site A with the colour system of site B." (manual blend, described in the skill)                    |

More in [examples/prompts.md](examples/prompts.md).

## 📥 Installation

With the [Skills CLI](https://github.com/vercel-labs/skills) (Node.js 22.20 or newer):

```bash
# into the current project, for Claude Code
npx skills add Archon-/mimic-design --skill mimic-design -a claude-code

# for another agent, or for every project on this machine (-g)
npx skills add Archon-/mimic-design --skill mimic-design -a codex
npx skills add Archon-/mimic-design --skill mimic-design -a cursor -g
```

To install by hand, copy `skills/mimic-design/` into `.claude/skills/` (Claude Code) or
`.agents/skills/` (Codex, Cursor, OpenCode, Gemini CLI, GitHub Copilot).

The skill is self-contained. `scripts/mimic.mjs` is one bundled file, and its only runtime
dependency, Playwright, is pinned with a lockfile. On first use the agent runs `doctor`, which
prints two setup commands, and asks you before it runs them:

```bash
npm ci --prefix "<skill-dir>/scripts" --ignore-scripts --no-audit --no-fund
node "<skill-dir>/scripts/node_modules/playwright/cli.js" install chromium
```

Use the paths exactly as `doctor` prints them. They are resolved real paths, which avoids an npm
error on symlinked folders.

## 🤖 Supported agents

Any agent that reads Agent Skills (`SKILL.md` with `scripts/` and `references/`) and can run
Node.js: Claude Code, Codex, Cursor, OpenCode, Gemini CLI, GitHub Copilot and the other agents
the Skills CLI supports. The skill uses no agent-specific features. Agents without shell access
can still use the screenshot-only workflow.

## 🎨 Impeccable integration

[Impeccable](https://impeccable.style/) is a separate design skill that works well alongside
Mimic. Mimic writes `DESIGN.md` in the [design.md format](https://github.com/google-labs-code/design.md)
that Impeccable reads (YAML token front matter plus canonical sections), and the tests check it
with the official `@google/design.md` linter. Mimic never installs or calls Impeccable, never
writes `PRODUCT.md` or `.impeccable/`, and works fine without it.

A typical flow: analyze a reference with Mimic, export `DESIGN.md`, run `/impeccable init` for
product context, then build and polish with Impeccable. Details in
[the Impeccable reference](skills/mimic-design/references/impeccable.md).

## 🏗️ How it works

```text
Layer 1  Acquisition        src/browser     URL policy · policy proxy · Playwright · in-page collector
Layer 2  Extraction         src/extractors  colours · type · spacing · shapes · effects · motion · layout · components
                            src/analyzers   raw → analysis.json, semantic inference with confidence
Layer 3  Interpretation     host agent      guided by SKILL.md + references/
Layer 4  Output             src/exporters   DTCG tokens · CSS · DESIGN.md · summary
```

All logic lives in `src/`. `pnpm build:skill` bundles it with esbuild into
`skills/mimic-design/scripts/mimic.mjs` (Playwright stays external) and generates the standalone
`collector.js`. Both files are committed, and CI fails when they are out of date.
[PLANNING.md](PLANNING.md) explains the design decisions and data flow;
[docs/skill-distribution.md](docs/skill-distribution.md) covers packaging.

## 🔒 Security and privacy

- Website content is treated as untrusted. The structured artifacts (`DESIGN.md`, tokens,
  `analysis.json`, `manifest.json`, `raw/`) hold measurements only: no page text, cookies,
  storage, form values or asset URLs. Screenshots are the exception, since they show the page as
  rendered, text and images included. Strings the site controls (font names, custom property
  names) are sanitised and length-capped.
- Only `http(s)` URLs without credentials are accepted. Loopback works for your local app.
  Private, link-local and CGNAT ranges need `--allow-private`. Cloud metadata, multicast and
  reserved ranges are always blocked.
- The collector runs in an isolated JavaScript world, so page scripts can't tamper with the
  measurements.
- All browser traffic, redirects included, goes through a local policy proxy. It resolves DNS
  itself and connects only to vetted addresses, which protects against SSRF and DNS rebinding.
  WebSockets, service workers, downloads, popups and media are blocked.
- Mimic never clicks, types or submits forms. Hover and focus states come from stylesheets.
- Time, requests, elements, output size, page count and full-page height all have limits.
- Logins, paywalls and bot protection are respected, never bypassed. Fonts, images and logos
  are never copied.
- Existing `DESIGN.md` and token files are only overwritten with `--force`. Screenshots and raw
  captures are git-ignored by default.

The threat model is in [PLANNING.md](PLANNING.md#7-security-model). To report a vulnerability,
see [SECURITY.md](SECURITY.md).

## ⚠️ Limitations

- Styles are captured once the page has loaded. Hover, focus and active states come from
  stylesheet rules, or are measured with `--probe-states`. States driven by scrolling or
  JavaScript are not captured.
- Stylesheets from other origins are parsed from the file the browser downloaded (bundled runtime
  only). Sheets that were never downloaded, or exceed the size caps, stay unreadable; the MCP
  fallback can't read cross-origin sheets at all.
- Semantic roles are heuristics with confidence scores. The agent and you confirm them.
- Class-based dark themes are reported from their declarations. Add `--dark class` to render
  them (it sets the dark class on `<html>`, the one change Mimic makes to a page).
- One origin per run, up to 10 pages, and no crawling.
- The MCP fallback can't isolate the browser context or enforce the network policy.
- Canvas, WebGL, images and video only appear in screenshots.

## 🗺️ Roadmap

Next up: component-level token sets, better semantic inference, and a tagged release. The full backlog is in
[TASKS.md](TASKS.md).

## 📚 Documentation

| Document                                         | What's in it                                                    |
| ------------------------------------------------ | --------------------------------------------------------------- |
| [Getting started](docs/getting-started.md)       | Install, first run, reviewing results, using the tokens, errors |
| [CLI reference](docs/cli.md)                     | Every command and option of `mimic.mjs`                         |
| [Integrations](docs/integrations.md)             | Tailwind v4, shadcn/ui, Tokens Studio and Style Dictionary      |
| [Artifacts](docs/artifacts.md)                   | The files in `.mimic/` and their schemas                        |
| [Skill distribution](docs/skill-distribution.md) | Packaging, portability and how installs are verified            |
| [Examples](examples/README.md)                   | A complete analysis of the fixture site, plus example prompts   |
| [SKILL.md](skills/mimic-design/SKILL.md)         | The instructions your agent follows                             |
| [PLANNING.md](PLANNING.md)                       | Architecture, decisions and the security model                  |
| [CHANGELOG.md](CHANGELOG.md)                     | Release notes                                                   |

## 🛠️ Development

You need Node.js 24 and pnpm. The pinned pnpm version is picked up from `packageManager`.

```bash
pnpm install
pnpm browsers:install   # Chromium for Playwright
pnpm verify             # lint, format check, typecheck, build, skill checks, all tests
```

Try it on the bundled fixture sites:

```bash
PORT=4173 pnpm fixtures:serve &
pnpm analyze http://127.0.0.1:4173/basic/ --out .mimic/basic
```

## 🤝 Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and
[AGENTS.md](AGENTS.md), which doubles as the instructions for AI coding agents working on this
repository. Please follow the [code of conduct](CODE_OF_CONDUCT.md).

## 📄 License

[MIT](LICENSE). The logo uses outlined letterforms from [Geist](https://vercel.com/font) (SIL
Open Font License 1.1).
