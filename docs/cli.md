# CLI reference

The skill runtime is one file: `skills/mimic-design/scripts/mimic.mjs` (Node.js 22+). Inside an
installed skill, replace the path with `<skill-dir>/scripts/mimic.mjs`. In this repository,
`pnpm analyze`, `pnpm validate:artifacts` and `pnpm doctor` are shortcuts.

Exit codes: `0` success, `1` failure (error code printed), `2` usage error. Errors print as
`error [CODE]: message` followed by `hint: …`.

## doctor

```bash
node mimic.mjs doctor [--json]
```

Reports Node.js, the resolved Playwright version and where it came from (`script` = next to the
skill, `cwd` = the project), whether Chromium is installed, the setup commands, Impeccable
presence and project files (`PRODUCT.md`, `DESIGN.md`, `.impeccable/`).

## analyze

```bash
node mimic.mjs analyze <url> [url…] [options]
```

| Option                 | Default                 | Description                                                                                        |
| ---------------------- | ----------------------- | -------------------------------------------------------------------------------------------------- |
| `--out, -o <dir>`      | `.mimic`                | Output directory. Must be new, empty, or contain only Mimic files.                                 |
| `--viewports <list>`   | `mobile,tablet,desktop` | Presets or `name:WxH` / `WxH` (240–3840 × 240–4320).                                               |
| `--screenshots <mode>` | `viewport`              | `viewport`, `full` (height-capped at 8000px) or `none`.                                            |
| `--dark <mode>`        | `auto`                  | Extra dark capture: `auto` (when stylesheets use `prefers-color-scheme: dark`), `always`, `never`. |
| `--max-elements <n>`   | `1500`                  | Elements per capture (50–10000), prioritised by semantics and area.                                |
| `--max-pages <n>`      | `3`                     | URLs per run (1–10), same origin. No crawling.                                                     |
| `--max-requests <n>`   | `500`                   | Network requests per page load.                                                                    |
| `--timeout <ms>`       | `30000`                 | Navigation timeout.                                                                                |
| `--total-timeout <ms>` | `180000`                | Budget for the whole browser session.                                                              |
| `--allow-private`      | off                     | Allow private/LAN/link-local destinations (never cloud metadata).                                  |
| `--force`              | off                     | Replace an existing analysis in `--out`.                                                           |
| `--json`               | off                     | Print the manifest instead of the summary.                                                         |
| `--quiet, -q`          | off                     | No progress lines on stderr.                                                                       |

## ingest

```bash
node mimic.mjs ingest <collector-output.json…> [--out <dir>] [--method playwright-mcp|chrome-devtools-mcp|other-browser] [--force]
```

Builds the same artifacts from `collector.js` output captured by an MCP browser. Files may wrap
the JSON in prose or code fences. Viewport names come from the captured width. Screenshots saved
beforehand to `<out>/screenshots/` are registered in the manifest.

## inspect

```bash
node mimic.mjs inspect --list
node mimic.mjs inspect colors.palette
node mimic.mjs inspect manifest.warnings
```

Prints one section of `analysis.json` (or `manifest`, `tokens`) as JSON.

## validate

```bash
node mimic.mjs validate [--out <dir>] [--json]
```

Checks `manifest.json` and `analysis.json` against their schemas, `tokens.json` against DTCG
2025.10 (names, types, values, references), `tokens.css`, and DESIGN.md (front matter with
`name` and `colors.primary`, duplicate keys/sections, section order, pending interpretation
blocks). Exit 1 on errors.

## export

```bash
node mimic.mjs export [--out <dir>] [--design-md <path>] [--css <path>] [--tokens <path>] [--allow-draft] [--force]
node mimic.mjs export --regenerate --force
```

- Always regenerates `<out>/tokens.css` from `<out>/tokens.json`, honouring
  `approved` / `rejected` statuses.
- `--design-md`, `--css`, `--tokens` copy artifacts into the project. Existing files are never
  overwritten without `--force`; DESIGN.md drafts are refused without `--allow-draft`.
- `--regenerate` rebuilds every artifact from `raw/capture.json` (for example after upgrading
  Mimic Design). It replaces manual edits, so it requires `--force`.
