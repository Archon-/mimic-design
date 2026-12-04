# Colours

## What is measured

- Every computed `color`, `background-color`, border colour and gradient stop of the analysed
  elements, parsed from any CSS colour syntax and converted to sRGB + OKLab.
- Weights: backgrounds by painted area (only where an element repaints), text by characters,
  borders by length, gradient stops by area. Shares in the palette table use these weights.
- Clustering merges colours closer than ΔE_OK 0.008 (rounding noise). Deliberate near-colours
  (a `#f8fafc` surface on `#ffffff`) stay separate. Up to 24 colours are kept.
- Translucent colours are separate tokens named with their alpha (`black-a10` = black at 10 %).
- Custom properties in theme scopes (`:root`, `.dark`, `[data-theme]`, `prefers-color-scheme`)
  are resolved by the browser, including shadcn-style HSL channel values (`222 47% 11%`).
- `<meta name="theme-color">`, a strong brand hint when present.

Palette names are deterministic (`blue-600`, `neutral-100`) from OKLCH hue and lightness. They
are descriptive, not the site's own token names; custom property names are listed next to them.

## Inferred roles

| Role               | Heuristic                                                                                                                                                                               | Typical confidence |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| background         | effective background of `<body>`                                                                                                                                                        | 0.9                |
| foreground         | most common readable text colour on the page background (text/background pairs; all text when little sits on the page background)                                                       | 0.5–0.95           |
| muted-foreground   | secondary neutral text on the page background, ≥ 2:1 contrast                                                                                                                           | 0.45               |
| primary            | most frequent saturated button background → saturated link colour → logo colour → most prominent saturated palette colour → filled neutral button; +0.1 when it matches the logo colour | 0.2–0.95           |
| primary-foreground | text colour on primary buttons                                                                                                                                                          | 0.6                |
| accent             | second saturated hue ≥ 30° away from primary                                                                                                                                            | 0.3                |
| surface            | most common card background different from the page                                                                                                                                     | 0.5                |
| surface-foreground | most common readable (≥ 3:1) text colour on the surface                                                                                                                                 | 0.45               |
| border             | most frequent border colour                                                                                                                                                             | 0.6                |
| link               | most common link text colour                                                                                                                                                            | 0.7                |
| ring               | outline colour of `:focus-visible` rules                                                                                                                                                | 0.5                |
| brand              | dominant saturated colour inside the logo box of the screenshot (only the colour is kept), or a coloured text wordmark                                                                  | 0.4–0.45           |

With several URLs, roles are inferred per page and voted: the rationale ends with "Chosen on k
of n page(s)", and confidence drops when pages disagree. Text colours (`foreground`,
`muted-foreground`, `<role>-foreground`) are voted only among pages that chose the same base
colour, so a pair never mixes two pages; if none of those pages has one, it is left out.

Verify against screenshots. Common traps:

- A frequent blue in body links is not necessarily the brand colour; check the main CTA.
- Monochrome sites: primary may be the near-black button colour. That is a valid answer.
- Promotional banners can dominate one page; analyse a second page if in doubt.
- Hover colours are in the component states, not the palette (they are not rendered at load).

## Dark mode

- `darkMode: prefers-color-scheme` — rendered: `color.dark.*` tokens, `desktop-dark.png`.
- `darkMode: class` — declared only (`.dark { --background: … }`), not rendered. Treat values as
  measured declarations, but their visual use is unknown.
- `none` — no dark theme observed. Do not invent one unless the user asks; then label it
  interpretation.

## Writing the Colors section

- One sentence of palette character (temperature, saturation, contrast, how many accents).
- Descriptive names for key colours ("Signal Blue", "Ink Navy") next to their tokens.
- How colour is rationed: where the accent appears and what stays neutral, with shares.
- Contrast notes: measured low-contrast pairs are weaknesses not to copy.
