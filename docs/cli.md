# CLI reference

Your agent normally runs these commands for you (see [Getting started](getting-started.md)). You
can also run them yourself. The whole runtime is one file, `skills/mimic-design/scripts/mimic.mjs`,
and needs Node.js 22 or newer. In an installed skill the path is `<skill-dir>/scripts/mimic.mjs`.
In this repository, `pnpm analyze`, `pnpm validate:artifacts` and `pnpm doctor` are shortcuts.

Exit codes: `0` success, `1` failure (error code printed), `2` usage error. Errors print as
`error [CODE]: message` followed by `hint: …`.

## doctor

```bash
node mimic.mjs doctor [--json]
```

Shows the Node.js version, the Playwright version it found and where (`script` means next to the
skill, `cwd` means in the project), whether Chromium is installed, and the setup commands when
something is missing. It also reports whether Impeccable is installed and whether the project has
`PRODUCT.md`, `DESIGN.md` or `.impeccable/`.

## analyze

```bash
node mimic.mjs analyze <url> [url…] [options]
```

| Option                 | Default                 | Description                                                                                                                |
| ---------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `--out, -o <dir>`      | `.mimic`                | Output directory. Must be new, empty, or contain only Mimic files.                                                         |
| `--viewports <list>`   | `mobile,tablet,desktop` | Presets or `name:WxH` / `WxH` (240–3840 × 240–4320).                                                                       |
| `--screenshots <mode>` | `viewport`              | `viewport`, `full` (height-capped at 8000px) or `none`.                                                                    |
| `--dark <mode>`        | `auto`                  | Extra dark capture: `auto` (when stylesheets use `prefers-color-scheme: dark`), `always`, `never`, or `class` (see below). |
| `--probe-states`       | off                     | Measure hover, focus-visible and active styles of buttons, links and inputs (see below).                                   |
| `--max-elements <n>`   | `1500`                  | Elements per capture (50–10000), prioritised by semantics and area.                                                        |
| `--max-pages <n>`      | `3`                     | URLs per run (1–10), same origin. No crawling.                                                                             |
| `--max-requests <n>`   | `500`                   | Network requests per page load.                                                                                            |
| `--timeout <ms>`       | `30000`                 | Navigation timeout.                                                                                                        |
| `--total-timeout <ms>` | `180000`                | Budget for the whole browser session.                                                                                      |
| `--allow-private`      | off                     | Allow private/LAN/link-local destinations (never cloud metadata).                                                          |
| `--force`              | off                     | Replace an existing analysis in `--out`.                                                                                   |
| `--json`               | off                     | Print the manifest instead of the summary.                                                                                 |
| `--quiet, -q`          | off                     | No progress lines on stderr.                                                                                               |

### Rendering a class-based dark theme

Many sites switch themes with a class or attribute on `<html>` (`.dark`, `data-theme="dark"`)
instead of `prefers-color-scheme`. By default Mimic only reports such a theme from its CSS
declarations. With `--dark class` it also renders it: after the light capture it sets the
conventional dark class and attributes (`dark`, `theme-dark`, `data-theme`, `data-mode`,
`data-color-scheme` and `data-bs-theme`) on `<html>`, waits briefly, and captures again. This is
the one change Mimic makes to a page, it uses a fixed script, and nothing is clicked or typed.
Page scripts that watch the DOM can react to it, so use it deliberately. If no class-based dark
theme is declared in the readable stylesheets, the run warns and captures nothing extra.

### Measuring interaction states

Without options, hover, focus and active styles come from stylesheet rules whose selectors match
captured elements. `--probe-states` measures them as rendered instead: on the primary viewport's
light capture, Mimic picks one button, link and input per distinct computed style (up to 24),
forces `:hover`, `:focus` + `:focus-visible` and `:hover` + `:active` on them through the DevTools
protocol (`CSS.forcePseudoState`, the mechanism behind the DevTools `:hov` panel), waits for
transitions (at most 1 s, using the timing the forced state declares), and records the computed
values that changed. Active is reported as the change from hover. Elements are forced one at a
time, so a rule like `.a:hover + .b` is not recorded as a state of `.b`. Waiting is capped at
20 s per capture; elements left over are skipped with a warning.

Forcing a pseudo-class only changes which CSS selectors match. No mouse, pointer, focus or
keyboard events are dispatched, so page scripts are not notified, menus that open on
`mouseenter` stay closed, and nothing is clicked, typed or submitted. Every forced state is
cleared before the next capture. Measured states are marked _(measured)_ in `DESIGN.md` and take
precedence over stylesheet rules for the same pseudo-class.

### Cross-origin stylesheets

Browsers hide the rules of stylesheets from other origins (a CDN, a font service) from scripts.
The bundled runtime keeps the bodies of those stylesheet responses, which the browser already
downloaded through the policy proxy, and the collector parses them in a detached
`CSSStyleSheet` that is never attached to the page. Their custom properties, breakpoints and
state rules are then read like any other sheet. No extra request is made, and the URLs and CSS
text are never written to disk. Caps: 40 sheets, 2 MB each, 8 MB per page load; a sheet's size is
checked while it downloads, so an oversized one is never copied into the analysis process.
Bodies still downloading when the page is measured are waited for at most 2 s, then skipped.
`@import` rules inside a recovered sheet are followed through their own downloaded bodies; an
import that cannot be read counts as an unreadable sheet. The summary reports recovered and
unreadable sheets.

## ingest

```bash
node mimic.mjs ingest <collector-output.json…> [--out <dir>] [--method playwright-mcp|chrome-devtools-mcp|other-browser] [--force]
```

Builds the usual artifacts from `collector.js` output that an MCP browser captured. The files may
wrap the JSON in prose or code fences. Viewport names come from the captured width. Screenshots
saved to `<out>/screenshots/` beforehand are added to the manifest.

## inspect

```bash
node mimic.mjs inspect --list
node mimic.mjs inspect colors.palette
node mimic.mjs inspect manifest.warnings
```

Prints one section of `analysis.json` (or of `manifest` or `tokens`) as JSON, so an agent can
read what it needs without loading the whole file.

## compare

```bash
node mimic.mjs compare <reference-dir> <implementation-dir> [--no-screenshots] [--min <0-1>] [--json]
```

Diffs two analyses (output directories or `analysis.json` files) without opening a browser:
colours, typography, spacing, shapes, layout, motion and components. Each section gets a score
from 0 to 1 and a list of concrete differences. When both directories have screenshots, it adds a
coarse similarity per viewport and colour scheme. `--min` exits 1 when the overall match is
below the value. Analyze the implementation first, for example with `--out .mimic/implementation`.

## audit

```bash
node mimic.mjs audit <implementation-dir> --against <system> [--strict] [--json]
```

Lists colours, font families, font sizes, spacing values and radii that the implementation uses
and the design system does not define. `--against` accepts a `DESIGN.md`, a `tokens.json`, an
`analysis.json` or an output directory (read from its `tokens.json`, so rejected tokens are
excluded). Each category reports the share of usage that sits on the system. `--strict` exits 1
when any value breaks it. Tune matching with `--color-tolerance` (OKLab distance, default
0.025), `--px-tolerance` (default 0.5) and `--max-findings` (default 10 per category).

## blend

```bash
node mimic.mjs blend <selection.json> [--out <dir>] [--force] [--json]
```

Builds one design system from sections of several analyses. The selection file names the
sources and assigns each section (`colors`, `typography`, `spacing`, `shapes`, `effects`,
`motion`, `layout`, `components`) to one of them:

```json
{
  "name": "Site A colours, Site B type",
  "sources": { "a": "./.mimic/a", "b": "./.mimic/b" },
  "default": "a",
  "use": { "typography": "b" }
}
```

Paths are relative to the selection file. Every section needs a source and at least two sources
must be used. Nothing is re-measured. The output (default `.mimic-blend`) has the usual
artifacts plus `blend.json` and a Blend Provenance section in `DESIGN.md`.

## screenshots

```bash
node mimic.mjs screenshots <file.png…> [--out <dir>] [--force] [--json]
```

Estimates a colour system from 1 to 8 PNG screenshots when no browser can be used. Only colours
are estimated, from pixels; typography, spacing, shapes and layout are not analysed. Every token
is marked `inferred` with a confidence of 0.4 or lower, and the manifest records `screenshots`
as the acquisition method. PNG files must be non-interlaced with 8 bits per channel, which is
what browsers and screenshot tools write.

## validate

```bash
node mimic.mjs validate [--out <dir>] [--json]
```

Checks `manifest.json` and `analysis.json` against their schemas and `tokens.json` against DTCG
2025.10 (names, types, values, references). It also checks `tokens.css` and `DESIGN.md`: front
matter with `name` and `colors.primary`, duplicate keys or sections, section order and
unfinished interpretation blocks. Exits with 1 when it finds errors.

## export

```bash
node mimic.mjs export [--out <dir>] [--design-md <path>] [--css <path>] [--tokens <path>] [--tailwind <path>] [--shadcn <path>] [--tokens-studio <path>] [--allow-draft] [--force]
node mimic.mjs export --regenerate --force
```

- Always regenerates `<out>/tokens.css` from `<out>/tokens.json`. Tokens marked `approved` are
  annotated, and tokens marked `rejected` are left out.
- `--tailwind`, `--shadcn` and `--tokens-studio` write framework files (see
  [integrations](integrations.md)). Like the other targets they never overwrite without `--force`.
- `--design-md`, `--css`, `--tokens` copy artifacts into the project. Existing files are never
  overwritten without `--force`; DESIGN.md drafts are refused without `--allow-draft`.
- `--regenerate` rebuilds every artifact from `raw/capture.json` (for example after upgrading
  Mimic Design). It replaces manual edits, so it requires `--force`.
