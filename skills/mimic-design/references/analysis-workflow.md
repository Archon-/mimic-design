# Analysis workflow

Detailed procedure behind SKILL.md steps 2–5. Load when writing or reviewing a DESIGN.md.

## Provenance labels

Every statement in DESIGN.md belongs to one of these classes. Say which.

| Label                | Source                                                  | Example                                   |
| -------------------- | ------------------------------------------------------- | ----------------------------------------- |
| measured             | Computed styles or readable stylesheets, via the script | "h1: 56px / 800 / line-height 1.1"        |
| derived              | Fixed rule over measurements                            | "density: spacious (median padding 24px)" |
| inferred (heuristic) | Script heuristic with a confidence 0–1                  | "primary = #2563eb (0.85)"                |
| observed             | You saw it in a screenshot                              | "hero uses a large left-aligned headline" |
| interpretation       | Your judgement from the above                           | "restrained, editorial, product-led"      |
| unavailable          | Not captured                                            | "hover states from cross-origin CSS"      |

Never upgrade a label: a heuristic is not a measurement, a screenshot impression is not a fact.

## Artifacts

```text
.mimic/
├── manifest.json     what ran: URLs, viewports, method, limits, warnings, limitations
├── analysis.json     deterministic analysis (inspect sections, don't print it whole)
├── tokens.json       DTCG 2025.10 tokens with status/confidence in $extensions["design.mimic"]
├── tokens.css        CSS custom properties generated from tokens.json
├── DESIGN.md         draft with mimic:interpret blocks
├── raw/capture.json  collector output (input for `export --regenerate`), never read it
└── screenshots/      <viewport>.png, desktop-dark.png when rendered
```

Multi-page runs (same origin) aggregate tokens from all pages at the primary viewport. Responsive
measurements describe the first URL. Screenshots for later pages are `page-2-desktop.png`, …

## Reading order

1. Command summary (already in context).
2. `screenshots/desktop.png`, then `mobile.png`. Note composition, imagery style, density,
   hierarchy, iconography and anything the numbers cannot express.
3. `inspect inferences` before writing the Colors section.
4. `inspect components` before writing Components.
5. Other sections only if the summary leaves a question open.

## Filling the interpretation blocks

| Block          | Write                                                                                      | Evidence to cite                                |
| -------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| overview       | 2–3 paragraphs of character, then **Key Characteristics:** bullets                         | palette share, type scale, density, screenshots |
| philosophy     | The design thesis in 2–4 sentences, labelled as interpretation                             | how decisions repeat across sections            |
| principles     | 3–5 named principles, each with a measurement                                              | e.g. accent share, radius set, spacing grid     |
| colors         | Palette character, descriptive names, how the accent is rationed; confirm or correct roles | inferences, usage shares, screenshots           |
| typography     | Personality, pairing, hierarchy mechanics, usage rules, licensed substitutes               | roles table, families, scale ratio              |
| layout         | Grid strategy, alignment, whitespace rhythm, section structure, responsive adaptation      | containers, grid columns, responsive table      |
| elevation      | Depth strategy (shadow, tone, border, flat) and when each level is used                    | shadow list, card styles                        |
| shapes         | Corner and border language                                                                 | radii and borders                               |
| motion         | Motion personality and rules for feedback/state changes                                    | durations, easing, state rules                  |
| components     | One line of character per component, primary vs secondary, signature patterns              | variants, states, screenshots                   |
| dos-donts      | Concrete guardrails with exact values; keep or edit the seed rules                         | all of the above                                |
| accessibility  | Strengths to keep, weaknesses not to copy, fixes that preserve the look                    | contrast, focus rules, reduced motion           |
| implementation | Project-specific mapping and migration notes                                               | the user's codebase                             |

Style: specific over generic ("12px radius, two-layer soft shadow" beats "modern cards"), short
paragraphs, exact values in code spans, no marketing language. Do not invent tokens that were not
measured; if something matters but was not captured, say so.

## Confirming semantic roles

Ask the user when any of these is true:

- `primary` confidence < 0.5, or the summary warned "No buttons were detected";
- two saturated colours compete (similar usage) and the screenshots do not settle it;
- dark mode is only _declared_ (`darkMode: class`) and the user needs a dark theme.

Then update `tokens.json` (`status: approved`/`rejected`, or change the alias), the DESIGN.md
front matter and the Colors section together, and run `mimic.mjs export`.

## Validation

`mimic.mjs validate` checks the manifest, analysis and token schemas, DTCG references, the
DESIGN.md front matter (`name`, `colors.primary`), section order and pending placeholders.
Exit code 1 means errors; warnings for a finished document should be zero.

## Planned operations (manual procedure for now)

- **Compare** an implementation with a reference: analyze both into separate directories
  (`--out .mimic/reference`, `--out .mimic/implementation`), then compare
  `inspect colors.palette`, `typography.roles`, `spacing`, `shapes` and the screenshots side by
  side. Report measured differences first, visual impressions second.
- **Audit** an implementation against its DESIGN.md: analyze the implementation and list values
  that are not in the documented tokens (off-palette colours, radii, spacing steps, type styles).
- **Blend** several references: analyze each into its own directory, let the user choose which
  characteristics come from which reference (for example colour from A, typography from B), and
  write one DESIGN.md that records the provenance of every choice. Check that the combination is
  coherent (contrast, type pairing, density).
