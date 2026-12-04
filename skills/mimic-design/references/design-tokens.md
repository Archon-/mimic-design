# Design tokens

## tokens.json (W3C DTCG Format Module 2025.10)

```text
color.palette.*     normalized colours  {colorSpace: "srgb", components, alpha?, hex}
color.semantic.*    inferred aliases    "{color.palette.blue-600}"
color.dark.*        inferred, rendered with prefers-color-scheme: dark
font.family.*       fontFamily arrays;  font.weight.* fontWeight numbers
typography.*        composite {fontFamily, fontSize, fontWeight, letterSpacing, lineHeight}
spacing.*           dimension {value, unit: "px"}; spacing.base = detected base unit
radius.*            dimension; radius.full = 9999px
border.*            composite {color, width, style}
shadow.*            array of {color, offsetX, offsetY, blur, spread, inset?}
duration.*          {value, unit: "ms"};  easing.* cubicBezier [x1, y1, x2, y2]
breakpoint.*        dimension from media queries
size.container*     dimension from centred max-width containers
component.<kind>.<variant>.*  per-component set (button, input, card, badge, link,
                    navigation): background, foreground, border-color, border-width, radius,
                    padding-block/-inline, font-family, font-size, font-weight, height, shadow,
                    and <state>.* (hover, focus-visible, …) colours and outline dimensions.
                    Values reference primitives when they match exactly. Buttons: primary
                    (background = semantic primary), secondary, variant-3; others: default, …
```

Every token carries `$extensions["design.mimic"]`:

```json
{
  "status": "normalized | inferred | approved | rejected",
  "confidence": 0.85,
  "count": 12,
  "share": 0.04,
  "sources": ["computed-style"],
  "rationale": "…"
}
```

- `normalized`: clustered, frequency-ranked observation (a fact about the reference).
- `inferred`: heuristic semantic role; needs review.
- `approved`: confirmed by the user. `rejected`: excluded from tokens.css.

After editing tokens.json run `node <skill-dir>/scripts/mimic.mjs export` to regenerate
tokens.css, and `validate` to check names, types and references.

## tokens.css

`:root` custom properties named with Tailwind CSS v4 theme namespaces:

| Token group                  | CSS                                                                                                          | Tailwind utility              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------- |
| color.*                      | `--color-<name>`                                                                                             | `bg-primary`, `text-blue-600` |
| font.family.*                | `--font-<name>`                                                                                              | `font-inter`                  |
| font.weight.*                | `--font-weight-<name>`                                                                                       | `font-semibold`               |
| typography.<role>            | `--text-<role>`, `--text-<role>--line-height`, `--text-<role>--letter-spacing`, `--text-<role>--font-weight` | `text-h1`                     |
| spacing.*                    | `--spacing-<name>`                                                                                           | `p-md`, `gap-lg`              |
| radius.*                     | `--radius-<name>`                                                                                            | `rounded-md`                  |
| shadow.*                     | `--shadow-<name>`                                                                                            | `shadow-md`                   |
| easing.*                     | `--ease-<name>` (`out`, `in-out`, `default`, `curve-1`)                                                      | `ease-out`                    |
| breakpoint.*                 | `--breakpoint-<name>`                                                                                        | `md:`                         |
| duration._, border._, size.* | `--duration-*`, `--border-*`, `--size-*`                                                                     | (no namespace)                |
| component.<kind>.<variant>.* | `--<kind>-<variant>-<prop>`, e.g. `--button-primary-background`, `--button-primary-hover-background`         | (not in the Tailwind export)  |

Dark tokens are emitted in `@media (prefers-color-scheme: dark) { :root { … } }`.

## Applying tokens to a project

1. Inspect the project's existing styling (CSS variables, Tailwind config or `@theme`, theme
   files, component library). Never overwrite an existing design system without permission.
2. Export with permission: `mimic.mjs export --css <path> --tokens <path>`.
3. Map rather than replace:
   - **Plain CSS**: import tokens.css once, replace hard-coded values with `var(--…)`.
   - **Tailwind v4**: move the declarations into `@theme { … }` (use `@theme inline` for values
     that reference other variables).
   - **shadcn/ui**: map semantic tokens, e.g. `--background: var(--color-background)`,
     `--primary: var(--color-primary)`, `--primary-foreground: var(--color-primary-foreground)`,
     `--border: var(--color-border)`, `--ring: var(--color-ring)`, `--radius: var(--radius-md)`.
   - **CSS-in-JS / design-token pipelines**: consume tokens.json (DTCG) with Style Dictionary or
     similar tools.
4. Apply component styles from DESIGN.md Components, starting with buttons, inputs and cards.
5. Re-analyze the implementation (`--out .mimic/implementation`) and compare (see
   analysis-workflow.md § Planned operations).
