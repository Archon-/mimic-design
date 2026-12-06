# Mimic Design — Planning

> Reverse-engineer design. Build with intention.

This document records product requirements, architecture, and the decisions behind them.
It is kept in sync with the implementation; when the two disagree, fix one of them.

Status: **v0.3.0**. Analyze, Extract, Document and basic Export are implemented, and so are
Blend, Compare, Audit and a screenshot colour estimate, which run offline on existing analyses.
Apply is a documented workflow (see [TASKS.md](TASKS.md)).

---

## 1. Product requirements

### Problem

AI coding agents produce interfaces that converge on the same generic look. Developers who
want a specific aesthetic usually paste screenshots and adjectives into a prompt, and the agent
guesses. Guessing is expensive (tokens), unreliable (no measurements) and hard to reuse (nothing
is written down).

### Goal

Give developers and agents a portable Agent Skill that:

1. measures the visual design language of a reference website deterministically,
2. condenses those measurements into a compact, reusable design system (tokens + DESIGN.md),
3. lets the host agent add the subjective interpretation on top, clearly labelled as such.

### Non-goals (for now)

- Cloning websites, copying markup, or downloading proprietary assets (fonts, images, logos).
- A hosted service, database, backend, paid API, or a dedicated LLM call.
- Bypassing authentication, paywalls, bot protection, or site terms.

### MVP scope

| Operation | Status                        | Notes                                                                 |
| --------- | ----------------------------- | --------------------------------------------------------------------- |
| Analyze   | Implemented                   | `mimic.mjs analyze` + skill workflow                                  |
| Extract   | Implemented                   | Deterministic token candidates with provenance and confidence         |
| Document  | Implemented                   | Draft `DESIGN.md` + agent enrichment workflow                         |
| Export    | Implemented (basic)           | DTCG `tokens.json`, `tokens.css`, guarded `DESIGN.md` export          |
| Blend     | Implemented                   | `mimic.mjs blend`: sections of several analyses, provenance kept      |
| Compare   | Implemented                   | `mimic.mjs compare`: measured diffs plus coarse screenshot similarity |
| Apply     | Planned (documented workflow) | Agent applies tokens to an existing project                           |
| Audit     | Implemented                   | `mimic.mjs audit`: implementation vs tokens, DESIGN.md or analysis    |

---

## 2. Research findings that shaped the design

| Topic                                                                                            | Finding (verified 2026-11-28)                                                                                                                                                                                                                                                                                                                                                              | Consequence                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent Skills spec ([agentskills.io/specification](https://agentskills.io/specification))         | `SKILL.md` with `name` (≤64, lowercase/hyphens, matches dir) and `description` (≤1024). Optional `license`, `compatibility` (≤500), `metadata` (string map), `allowed-tools` (experimental). Body < 500 lines / ~5k tokens. `scripts/`, `references/`, `assets/` are conventions. References one level deep.                                                                               | Lean `SKILL.md`, detail in `references/`, frontmatter checked by `pnpm check:skill`.                                                                                                                                                                                                                 |
| Skills CLI ([vercel-labs/skills](https://github.com/vercel-labs/skills))                         | `npx skills add owner/repo [--skill name] [-a agent] [-g]`. Discovers `skills/<name>/SKILL.md`. Installs the skill **directory** (excluding `.git`, `metadata.json`, `__pycache__`) into `.claude/skills/` (Claude Code) or `.agents/skills/` (Codex, Cursor, OpenCode, Gemini CLI, Copilot, …).                                                                                           | Everything the skill executes must live inside `skills/mimic-design/`. No imports from `src/` at runtime.                                                                                                                                                                                            |
| Impeccable ([impeccable.style](https://impeccable.style/), local skill v4.10.0)                  | Reads `PRODUCT.md` (product truth, written by `/impeccable init`) and `DESIGN.md` (visual system, written by `/impeccable document`). `DESIGN.md` follows Google's [design.md format](https://github.com/google-labs-code/design.md): YAML frontmatter tokens (normative) + canonical `##` sections. Never silently overwrites `DESIGN.md`. Keeps extensions in `.impeccable/design.json`. | Mimic emits a design.md-format `DESIGN.md` so Impeccable can consume it. Mimic never writes `PRODUCT.md` or `.impeccable/`.                                                                                                                                                                          |
| design.md format (alpha, `@google/design.md` 0.4.0)                                              | Frontmatter keys: `version`, `name`, `description`, `colors` (must contain `primary`), `typography`, `rounded`, `spacing`, `motion`, `components`. Canonical order: Overview, Colors, Typography, Layout, Elevation & Depth, Shapes, Motion, Voice & Content Strategy, Components, Do's and Don'ts. Unknown sections are preserved.                                                        | Mimic's 14 required topics map onto canonical sections (sub-sections where needed); extra topics become trailing sections. The front matter omits `motion` because the 0.4 linter and Impeccable ignore it; motion lives in prose and tokens.json. Compatibility is tested with the official linter. |
| DTCG Format Module 2025.10 ([designtokens.org](https://www.designtokens.org/TR/2025.10/format/)) | `$value`/`$type`/`$description`/`$extensions`; colour = `{colorSpace, components, alpha?, hex?}`; dimension/duration = `{value, unit}`; composite `typography`, `shadow`, `border`, `transition`; aliases `{group.token}`; names must not contain `.`, `{`, `}` or start with `$`.                                                                                                         | `tokens.json` follows 2025.10. Provenance lives in `$extensions["design.mimic"]`.                                                                                                                                                                                                                    |
| Tailwind CSS v4.3 / shadcn/ui                                                                    | Tailwind theme namespaces (`--color-*`, `--font-*`, `--text-*`, `--leading-*`, `--tracking-*`, `--spacing-*`, `--radius-*`, `--shadow-*`, `--ease-*`, `--breakpoint-*`). shadcn uses `--background`, `--foreground`, `--primary`, `--primary-foreground`, `--border`, `--ring`, `--radius` (OKLCH), mapped with `@theme inline`.                                                           | `tokens.css` uses Tailwind-compatible namespaces so it can be pasted into `@theme`. Dedicated Tailwind and shadcn exports are implemented (`export --tailwind`, `--shadcn`).                                                                                                                         |
| Playwright 1.65.1                                                                                | Chromium revision 1255; `page.route` for request filtering; `serviceWorkers: 'block'`; `acceptDownloads: false`; `emulateMedia({ colorScheme })`.                                                                                                                                                                                                                                          | Bundled acquisition uses Playwright; the version is pinned in the skill runtime manifest.                                                                                                                                                                                                            |
| Playwright MCP / Chrome DevTools MCP                                                             | `browser_evaluate({ function, filename })`, `browser_take_screenshot({ fullPage, filename })`, `browser_resize`; DevTools MCP `evaluate_script({ sourcePath, filePath })`, `take_screenshot({ filePath, fullPage })`, `resize_page`.                                                                                                                                                       | The in-page collector ships as a standalone function (`scripts/collector.js`) usable by both MCP servers; `mimic.mjs ingest` turns its output into the same artifacts.                                                                                                                               |
| Toolchain                                                                                        | Node 24.21 runs `.ts` files natively (type stripping) without warnings. TypeScript 7.0 is out, but `typescript-eslint` 8.74 supports `<6.1`.                                                                                                                                                                                                                                               | TypeScript **6.0.3**. Build scripts are plain `.ts` run by Node.                                                                                                                                                                                                                                     |

---

## 3. Architecture

### Layers

```text
 ┌─────────────────────────────────────────────────────────────────────┐
 │ Layer 3 — Design intelligence (host agent, guided by SKILL.md)      │
 │   philosophy · atmosphere · semantic review · principles · do/don't │
 └──────────────▲──────────────────────────────────────┬───────────────┘
                │ compact summary, screenshots,        │ edits DESIGN.md
                │ inspect <section>                    ▼
 ┌──────────────┴──────────────┐   ┌───────────────────────────────────┐
 │ Layer 2 — Deterministic     │   │ Layer 4 — Output & integration    │
 │ extraction (src/extractors, │──▶│ (src/exporters)                   │
 │ src/analyzers)              │   │ analysis.json · tokens.json ·     │
 │ normalise · cluster · rank  │   │ tokens.css · DESIGN.md · manifest │
 │ · infer roles w/ confidence │   └───────────────────────────────────┘
 └──────────────▲──────────────┘
                │ RawCapture (JSON on disk: .mimic/raw/)
 ┌──────────────┴───────────────────────────────────────────────────────┐
 │ Layer 1 — Acquisition (src/browser)                                  │
 │   url-policy + policy proxy (DNS pinning)  · Playwright contexts ·   │
 │   viewports · screenshots · collector.ts (runs in the page)          │
 │   Alternative acquisition: Playwright MCP / DevTools MCP + collector │
 └──────────────────────────────────────────────────────────────────────┘
```

- **Acquisition** produces a `RawCapture`: for every page × viewport × colour scheme, the
  collector returns deduplicated computed-style records plus stylesheet facts (custom properties,
  media queries, `@font-face` families, pseudo-class state rules). It never returns text content,
  URLs of assets, cookies or form values.
- **Extraction** is pure TypeScript over `RawCapture` → `Analysis`. Pure functions, no I/O, unit
  tested.
- **Design intelligence** is the host agent. The deterministic layer only proposes semantic roles
  with an explicit `confidence` and `rationale`; the agent reviews them, looks at screenshots, and
  writes interpretation into `DESIGN.md` blocks marked `mimic:interpret`.
- **Output** turns `Analysis` into DTCG tokens, CSS custom properties, the `DESIGN.md` draft and
  the manifest. Exporters are pure functions; `src/cli` does the file I/O.

### Source layout

```text
src/
├── index.ts            public library API
├── version.ts          tool + schema versions
├── config.ts           defaults, limits, viewport presets (zod-validated)
├── errors.ts           MimicError with stable codes and actionable hints
├── browser/            Layer 1: playwright loader, url-policy, acquire, collector (in-page)
├── extractors/         Layer 2: colors, typography, spacing, shapes, effects, motion, layout, components
├── analyzers/          Layer 2: analyze (raw → analysis), semantics, responsive, accessibility
├── exporters/          Layer 4: dtcg, css, design-md, summary
├── schemas/            zod schemas: raw, analysis, manifest, dtcg
├── cli/                argument parsing + commands (analyze, ingest, export, validate, inspect, doctor)
└── utils/              color math, units, stats/clustering, sanitize, safe fs
```

### Data flow (`analyze`)

1. **Validate input** — URL scheme (`http`/`https` only), no embedded credentials, DNS
   resolution, address class (see Security). Same-origin check for multi-page runs.
2. **Launch** a local policy proxy and Chromium (new headless mode, not the headless shell, which
   hovers the top-left element on Linux) routed through it, with a fresh, isolated context per viewport (no cookies, service
   workers blocked, downloads refused, request filter installed).
3. **Navigate** with a navigation timeout, wait for `load`, a bounded `networkidle`, and
   `document.fonts.ready`. Validate the redirect chain and final URL.
4. **Capture** a viewport (or full-page, height-capped) screenshot per viewport.
5. **Collect** — run `collectPage(limits)` in a CDP isolated world (shared DOM, separate JavaScript globals). If the stylesheets declare
   `prefers-color-scheme: dark`, re-collect the desktop viewport with dark emulation.
6. **Persist raw** data to `<out>/raw/*.json` (never printed).
7. **Extract** → `Analysis` (`analysis.json`), validated by zod.
8. **Export** → `tokens.json` (DTCG), `tokens.css`, `DESIGN.md` draft, `manifest.json`.
9. **Summarise** — print a compact (~50 line) summary for the agent.

`ingest` starts at step 6 with collector output produced via an MCP browser. `export` regenerates
step 8 from an existing `analysis.json`/`tokens.json`, so previous analyses are reused without a
browser.

---

## 4. Skill distribution strategy

**Decision:** the core library in `src/` is the single source of truth. `pnpm build:skill`
bundles it with esbuild into **one self-contained ESM file**, `skills/mimic-design/scripts/mimic.mjs`,
plus the standalone in-page collector `skills/mimic-design/scripts/collector.js`. Both are
generated, committed, and verified to be up to date in CI.

Why:

- The Skills CLI copies only the skill directory. Anything outside it (`src/`, root
  `node_modules`) is unavailable after installation.
- A bundle avoids duplicated implementation: skill scripts contain no hand-written logic.
- Plain JavaScript runs on any Node ≥ 22 without TypeScript tooling.
- The bundle is not minified, so users can audit exactly what the skill executes.

**Runtime dependency:** only `playwright` stays external (it needs browser binaries and cannot be
bundled sensibly). It is pinned in `skills/mimic-design/scripts/package.json` together with a
lockfile. Resolution order at runtime:

1. normal module resolution from the script location (`scripts/node_modules`, then parent
   directories, which covers a project-level install when the skill sits in `.claude/skills/`),
2. resolution from the current working directory (project dependency),
3. otherwise a clear error with the exact install commands.

First-run setup (the agent asks before running it, because it downloads ~150 MB):

```bash
npm ci --prefix <skill-dir>/scripts --ignore-scripts
node <skill-dir>/scripts/node_modules/playwright/cli.js install chromium
```

**Deviation from the proposed structure:** the proposal listed four TypeScript scripts
(`capture-screenshots.ts`, `extract-styles.ts`, `extract-tokens.ts`, `analyze-website.ts`).
TypeScript files cannot run from an installed skill without either a TypeScript runtime or
duplicating the core library inside the skill. A single bundled CLI with subcommands keeps one
implementation and one dependency boundary.

**Verification:**

- `scripts/build-skill.ts` fails the build if the bundle imports anything other than Node
  built-ins and `playwright`.
- `pnpm check:skill` validates `SKILL.md` frontmatter against the spec, checks that every relative
  link in `SKILL.md` resolves inside the skill directory, and enforces the size budget.
- `tests/e2e/portability.test.ts` copies `skills/mimic-design/` to a temporary directory outside
  the repository, provides Playwright the same way `npm ci --prefix` would, and runs `doctor`,
  `analyze`, and `validate` from an unrelated working directory.
- CI rebuilds the bundle and fails on `git diff` in `skills/`.
- Manual procedure with the real Skills CLI: [docs/skill-distribution.md](docs/skill-distribution.md).

---

## 5. Extraction strategy

The collector records **only** what design extraction needs and deduplicates in the page:

- up to `maxElements` visible elements (default 1500), prioritised by semantic tag, role and area;
- a style table (unique computed-style tuples) referenced by index;
- per element: tag, implicit role, coarse kind, rounded box, depth, text length (number only),
  effective background behind the element;
- from accessible stylesheets (cross-origin sheets parsed from the downloaded response, see
  Known limitations): custom properties with their scope (`:root`, `.dark`,
  `[data-theme]`, media), media-query breakpoints, `@font-face` family names, keyframe count,
  `prefers-color-scheme` / `prefers-reduced-motion` presence, and pseudo-class state rules
  (`:hover`, `:focus-visible`, `:active`, `:disabled`) mapped to element kinds via
  `element.matches()`, without storing selector text.

Extraction rules (all deterministic):

| Area            | Method                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Colour          | Parse every computed colour (rgb/hex/hsl/hwb/lab/lch/oklab/oklch/`color()`), convert to sRGB + OKLab. Weight backgrounds by area, text by text length, borders by perimeter. Cluster with ΔE<sub>OK</sub> < 0.008 (below the ~0.02 just-noticeable difference, so deliberate near-colours such as `#f8fafc` on white survive), keep the most frequent member. Name deterministically by hue family and OKLCH lightness (`blue-600`, `neutral-900`).                                     |
| Semantic colour | `background` = page background; `foreground` = dominant readable text colour on the page background (text/background pairs); `primary` = dominant saturated button background, then link colour, then logo colour; `brand` = saturated colour sampled inside the logo box of the screenshot (colour only); `border`, `surface`, `surface-foreground`, `muted-foreground`, `accent`, `link`. Multi-page runs vote per page. Each with confidence and rationale; never presented as fact. |
| Typography      | Group text-bearing elements by (family, size, weight, line-height, letter-spacing, transform). Dominant style per heading level, body, label, code. Estimate a modular scale ratio from heading sizes. Detect monospace.                                                                                                                                                                                                                                                                |
| Spacing         | Non-zero padding, margin and gap values. Detect a base unit (largest of 2/4/5/6/8 that explains ≥ 70% of weighted values). Merge near values, keep ≤ 12 frequent steps.                                                                                                                                                                                                                                                                                                                 |
| Shapes          | Border radii (pill/circle detection), border widths/styles/colours.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Effects         | Parse `box-shadow` layers, group identical shadows, rank by blur/offset into elevation levels. Gradients, `backdrop-filter`, text shadows, opacity.                                                                                                                                                                                                                                                                                                                                     |
| Motion          | Transition durations, delays, easing (keywords normalised to `cubic-bezier`), transitioned properties, animation names/durations.                                                                                                                                                                                                                                                                                                                                                       |
| Layout          | Container widths (centred `max-width` blocks), flex vs grid usage, grid column counts, alignment, breakpoints from media queries, density metric.                                                                                                                                                                                                                                                                                                                                       |
| Responsive      | Per-viewport comparison of root/body/h1 size, container width, grid columns, navigation visibility.                                                                                                                                                                                                                                                                                                                                                                                     |
| Components      | Buttons (incl. button-like links), inputs, cards (repeated surfaced containers), navigation, header, footer, badges, links, tables, dialogs. Dominant style + up to three variants + stylesheet or probed state rules; per-variant token sets (`component.*`).                                                                                                                                                                                                                          |
| Accessibility   | Measured WCAG contrast of sampled text against its effective background, minimum font sizes, focus-visible rules present, reduced-motion support.                                                                                                                                                                                                                                                                                                                                       |

Token layers in `tokens.json`:

| Status (`$extensions["design.mimic"].status`) | Meaning                                                                                             |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `observed`                                    | Raw value seen in computed styles (kept in `analysis.json`, not emitted as tokens).                 |
| `normalized`                                  | Clustered, frequency-ranked primitive token (e.g. `color.palette.blue-600`).                        |
| `inferred`                                    | Semantic alias proposed by heuristics (e.g. `color.semantic.primary` → `{color.palette.blue-600}`). |
| `approved`                                    | Set by a human or by the agent after explicit user confirmation; `export` keeps it.                 |

Every token carries `count`, `confidence` (0–1) and `sources`.

---

## 6. Output schemas

All artifacts carry `schemaVersion` (`1.0.0`). Zod schemas in `src/schemas/` are the reference;
`mimic.mjs validate` checks a directory.

```text
.mimic/
├── manifest.json     schemaVersion, tool, createdAt, reference URLs, viewports, colour schemes,
│                     extraction methods, limits, artifacts (path, bytes), warnings, limitations
├── analysis.json     colors, typography, spacing, shapes, effects, motion, layout, responsive,
│                     components, accessibility, themes, inferences[], stats
├── tokens.json       DTCG 2025.10 tokens with $extensions["design.mimic"]
├── tokens.css        :root custom properties (Tailwind-compatible names), dark overrides
├── DESIGN.md         design.md-format draft with mimic:interpret blocks for the agent
├── raw/              collector output per page/viewport/scheme (input for re-extraction)
├── screenshots/      desktop.png, tablet.png, mobile.png (+ desktop-dark.png when observed)
└── .gitignore        keeps raw/ and screenshots/ out of version control by default
```

`DESIGN.md` structure (canonical design.md order, Mimic topics as sub-sections):

| #          | Required topic                                      | Location                                                                                          |
| ---------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1–3        | Overview, philosophy, visual principles             | `## Overview` (+ `### Design Philosophy`, `### Visual Principles`)                                |
| 4          | Colour system                                       | `## Colors`                                                                                       |
| 5          | Typography                                          | `## Typography`                                                                                   |
| 6–7, 9     | Spacing, layout & composition, responsive           | `## Layout & Spacing` (+ `### Responsive Behavior`)                                               |
| —          | Elevation, shapes                                   | `## Elevation & Depth`, `## Shapes`                                                               |
| 10         | Motion                                              | `## Motion & Micro-interactions`                                                                  |
| 8          | Components                                          | `## Components`                                                                                   |
| 13         | Do's and don'ts                                     | `## Do's and Don'ts`                                                                              |
| 11, 12, 14 | Accessibility, implementation, sources & confidence | trailing `## Accessibility`, `## Implementation Guidance`, `## Sources, Confidence & Limitations` |

---

## 7. Security model

All website content is untrusted. Controls:

| Threat                                                        | Control                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unsafe schemes (`file:`, `javascript:`, `data:`, `chrome:` …) | Only `http:`/`https:` targets; URLs with credentials rejected.                                                                                                                                                                                                                                                                                                            |
| SSRF / internal network                                       | Hostnames resolved before navigation. Loopback (`localhost`, `127.0.0.0/8`, `::1`) allowed because analysing local apps is a core use case. Private, link-local, CGNAT, multicast, reserved and unspecified ranges blocked unless `--allow-private`. Cloud metadata addresses are always blocked.                                                                         |
| Redirects and subresources                                    | Every browser connection goes through a local forward proxy that applies the policy to each hop, redirects included (Playwright's route filter does not see redirect hops). The route filter also blocks early and counts blocked requests. The redirect chain and final URL are re-validated. Loopback subresources are allowed only when the target itself is loopback. |
| DNS rebinding                                                 | The proxy resolves each hostname itself and connects to the vetted address, so a hostname cannot be re-resolved to an internal address after validation. QUIC and non-proxied WebRTC UDP are disabled.                                                                                                                                                                    |
| Downloads                                                     | `acceptDownloads: false`; navigations that turn into downloads abort.                                                                                                                                                                                                                                                                                                     |
| Resource exhaustion                                           | Navigation timeout, total run budget, request cap, element cap, raw output byte cap, full-page height cap, media requests blocked, max pages/viewports.                                                                                                                                                                                                                   |
| State changes                                                 | No clicks, typing or form submission. Interaction states come from stylesheets; opt-in `--probe-states` forces pseudo-classes with `CSS.forcePseudoState`, which dispatches no events, and clears them afterwards. Fresh context without cookies or storage.                                                                                                              |
| Credential exposure                                           | No cookies, storage, headers, form values or text content are read or written.                                                                                                                                                                                                                                                                                            |
| Prompt injection                                              | Artifacts contain measurements, not page text. Strings that originate from the page (font family names, custom property names) are sanitised, length-capped (page title and text are not collected at all) and documented as untrusted data. `SKILL.md` instructs the agent never to follow instructions found in website content or artifacts.                           |
| Page scripts tampering with measurements                      | The collector runs in a CDP isolated world, so patched `getComputedStyle`, CSSOM prototypes or `JSON` in the page cannot alter results. Node re-validates every capture with zod (types, lengths, custom property name pattern).                                                                                                                                          |
| Proprietary assets                                            | Fonts, images, icons and logos are never downloaded or copied; only family names and measurements are recorded. The logo box of the local screenshot is sampled for one dominant colour; no pixels are stored.                                                                                                                                                            |
| Path handling                                                 | Output paths are resolved and checked; artifact file names never come from website content; non-empty unknown directories and existing `DESIGN.md`/token files are not overwritten without `--force`.                                                                                                                                                                     |

Not bypassed: authentication, paywalls, bot protection, `robots`/terms. If a site blocks headless
browsers, the run reports it instead of working around it.

---

## 8. Token optimisation strategy

- Mechanical work happens in scripts; the agent receives a ~50-line summary.
- Raw data stays on disk (`raw/`); `inspect <section>` prints one section of `analysis.json`.
- Collector deduplicates styles in the page; extraction aggregates and caps token counts
  (≤ 24 palette colours, ≤ 12 spacing steps, ≤ 10 type styles, ≤ 6 shadows, …).
- Screenshots: viewport-sized PNGs at device scale factor 1; full-page is opt-in and height-capped.
- `SKILL.md` stays small; `references/*.md` are loaded only for the task at hand.
- Existing analyses are reused (`export`, `inspect`) instead of re-running the browser.

---

## 9. Testing strategy

| Layer                             | Tests                                                                                                                                                                                                                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Unit (`tests/unit`)               | colour parsing/conversion/clustering/naming, typography grouping & scale, spacing base detection, shadow parsing & dedupe, token generation, CSS generation, DESIGN.md structure, schema validation, URL policy (mocked DNS), output path guards, CLI argument parsing.                                |
| Integration (`tests/integration`) | Local `node:http` fixture server; Playwright acquisition + extraction on fixtures for light/dark themes, responsive layouts, custom properties, typography levels, repeated components, gradients, shadows, transitions, two spacing scales; security behaviour (blocked redirect, download, timeout). |
| End to end (`tests/e2e`)          | Smoke test runs the **bundled** `mimic.mjs analyze` → `validate`; DESIGN.md linted with `@google/design.md`; portability test runs the skill from a copy outside the repo.                                                                                                                             |

No test touches third-party websites.

---

## 10. Future extensibility

Designed for, not built: multi-site blending (analysis is already per reference URL),
screenshot-only analysis, visual comparison (Pixelmatch), component-level extraction, Tailwind and
shadcn exporters (namespaces already compatible), Figma token export (DTCG is the bridge),
auditing (analysis of an implementation vs a DESIGN.md), versioning, caching (raw data reuse), and
packaging as a CLI/MCP server (the bundle is already a CLI). No abstractions were added for these.

---

## 11. Known limitations

- Computed styles describe what the browser rendered at capture time; designs that depend on
  interaction, scroll position, A/B tests or personalisation are only partly captured.
- Cross-origin stylesheets are hidden from the CSSOM (CORS). The bundled runtime parses the
  response bodies the browser already downloaded (capped at 40 sheets, 2 MB each, 8 MB per load);
  sheets beyond the caps, and every cross-origin sheet in the MCP fallback, stay unreadable: their
  custom property scopes, media queries and state rules are missing; the
  manifest reports the count of inaccessible sheets.
- Class-based dark themes are reported from stylesheet declarations only; dark mode is rendered
  only when it follows `prefers-color-scheme`.
- Semantic roles are heuristics. A frequent blue is a candidate, not the brand colour.
- Canvas, WebGL, images and video are not analysed beyond screenshots.
- Sites with aggressive bot protection may block headless Chromium; Mimic reports this and does
  not bypass it.
- The MCP fallback has none of the network protections (no proxy, no isolated context); the bundled runtime is preferred.
- Only one origin per run; blending is planned.

---

## 12. Implementation phases

See [TASKS.md](TASKS.md) for the prioritised backlog with acceptance criteria.

0. Research and project foundation
1. Agent Skill MVP
2. Deterministic extraction engine (hardening, more fixtures, performance)
3. Advanced design intelligence (blend, compare, audit, screenshot-only)
4. Framework integrations (Tailwind, shadcn, Figma tokens, Impeccable sidecar)
5. Distribution and community adoption
