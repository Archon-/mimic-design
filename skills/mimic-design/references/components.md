# Components

## Detection rules (deterministic)

| Component                  | Rule                                                                                                                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| button                     | `<button>`, button-type inputs, `role=button`/`tab`, and links with a surface (background or full border), ≥ 8px horizontal padding, 24–80px tall, ≤ 40 characters     |
| input                      | text-like `<input>`, `<textarea>`, `<select>`, textbox/searchbox/combobox roles                                                                                        |
| card                       | repeated (≥ 2 identical styles) containers ≥ 120×80px with a surface (background differing from what is behind, full border or shadow) and rounded corners or a shadow |
| badge                      | ≤ 24 characters, ≤ 32px tall, ≤ 14px text, with a surface and rounded corners                                                                                          |
| link                       | text links not styled as buttons                                                                                                                                       |
| navigation, header, footer | `<nav>`/`<header>`/`<footer>` and their landmark roles                                                                                                                 |
| table, dialog              | `<table>`/grid roles; open `<dialog>`/dialog roles                                                                                                                     |

Each component lists up to three **variants** (distinct style signatures, most frequent first)
with background, text colour, border, radius, padding, font, case, tracking, height, shadow,
gradient and transition. Buttons, inputs, links and badges keep single-use variants (a lone
secondary button is meaningful); cards must repeat.

## States

`:hover`, `:focus`, `:focus-visible`, `:active` and `:disabled` come from **stylesheet rules**
whose selectors matched the component's elements (cross-origin sheets included when the bundled
runtime could parse them). With `--probe-states`, hover, focus-visible and active are also
**measured**: the pseudo-class was forced through DevTools and the changed computed values were
recorded. These are marked `source: "probed"` in `analysis.json` and _(measured)_ in DESIGN.md,
and replace stylesheet rules for the same pseudo-class. No events were dispatched; nothing was
hovered, clicked, focused or submitted. JavaScript-driven states are unavailable.

## Token sets

Buttons, inputs, cards, badges, links and navigation get a token set per variant in tokens.json
(`component.button.primary.background`, `component.button.primary.hover.background`, …) and
tokens.css (`--button-primary-background`). The variant names are the ones in DESIGN.md
(`button.primary`, front matter `button-primary`). Use these sets as the HTML-free spec when
building the component: they say what each variant and state looks like, not how to mark it up.
If you decide the roles differ (the "primary" is really secondary), say so in DESIGN.md; renaming
tokens is the user's call.

## Interpreting

- Decide which button variant is primary and which is secondary from the screenshots; the front
  matter assumes the variant whose background equals `primary` is `button-primary`.
- Describe the character in one line ("flat, pill-shaped, high-contrast CTA").
- Note signature patterns the rules cannot detect (icon buttons, segmented controls, hero
  media, testimonial blocks) as _observed_.
- Navigation and table variants often have no surface styling; describe them from screenshots.

## Limits

Detection is heuristic. Elements inside iframes, canvas-drawn UI, and components that only appear
after interaction (menus, modals) are not captured.
