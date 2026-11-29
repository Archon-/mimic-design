# Artifacts

An analysis writes these files to `.mimic/` (or the folder passed with `--out`). Screenshots are
skipped with `--screenshots none`; the `-dark` and `page-<n>` variants only appear for dark
captures and multi-page runs. Each JSON artifact has a `schemaVersion`, currently `1.0.0`. The zod schemas in `src/schemas/` define the
formats, and `mimic.mjs validate` checks a run against them.

| File                | Schema                               | Notes                                                                                                                                                                                                                    |
| ------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `manifest.json`     | `src/schemas/manifest.ts`            | tool, `createdAt`, acquisition method, reference URLs (requested, final, status), viewports, colour schemes, primary viewport, extraction methods, limits, artifacts with sizes, screenshots, warnings, limitations      |
| `analysis.json`     | `src/schemas/analysis.ts`            | `colors`, `typography`, `spacing`, `shapes`, `effects`, `motion`, `layout`, `responsive`, `components`, `accessibility`, `themes`, `inferences`, `warnings`, `stats`                                                     |
| `tokens.json`       | DTCG 2025.10 + `src/schemas/dtcg.ts` | `$extensions["design.mimic"]`: `status` (`normalized`, `inferred`, `approved`, `rejected`), `confidence`, `count`, `share`, `sources`, `rationale`, `notes`                                                              |
| `tokens.css`        | generated from tokens.json           | `:root` custom properties, `@media (prefers-color-scheme: dark)` overrides                                                                                                                                               |
| `DESIGN.md`         | design.md (alpha)                    | front matter `version`, `name`, `description`, `colors`, `typography`, `rounded`, `spacing`, `components`; sections in canonical order plus Accessibility, Implementation Guidance and Sources, Confidence & Limitations |
| `raw/capture.json`  | `src/schemas/raw.ts`                 | collector output per page × viewport × scheme; deduplicated style table + compact element records (short keys documented in the schema)                                                                                  |
| `screenshots/*.png` | —                                    | `<viewport>.png`, `<viewport>-dark.png`, `page-<n>-<viewport>.png`                                                                                                                                                       |
| `.gitignore`        | —                                    | keeps `raw/` and `screenshots/` local                                                                                                                                                                                    |

## Provenance in analysis.json

- Measured values have no extra marker. They are counts, shares and normalised values.
- Derived values (density, scale ratio, base unit) carry a coverage or confidence where useful.
- Heuristic roles live only in `inferences[]` (`token`, `value`, `confidence`, `rationale`,
  `basis: "heuristic"`) and in `typography.roles[].basis` (`measured` or `inferred`).

## What is never stored

Page text, the page title, cookies, local/session storage, form values, asset URLs (`url()` is
replaced by `url(…)`), keyframe names and selector text.
