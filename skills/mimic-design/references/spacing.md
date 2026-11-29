# Spacing

## What is measured

- Non-zero `padding`, `margin` (excluding symmetric auto-centering margins and values > 400px)
  and `gap` of flex/grid containers.
- **Base unit**: the largest of 8, 6, 5, 4, 2 px whose multiples explain ≥ 75 % of values and are
  within 10 points of the 2 px coverage. `null` means no consistent grid.
- **Scale**: near values merged (±1 px up to 24 px, ±5 % above), the 12 most frequent steps.
  Names in tokens are relative t-shirt sizes centred on `md`.
- **Density** (derived): `compact`, `comfortable` or `spacious` from median padding, median gap
  and body line height.

## Interpreting

- A clean 8 px base with large steps (48, 64, 96) reads as calm and generous; a 4 px base with
  many small steps reads as dense and utilitarian.
- Distinguish component spacing (padding 8–24) from section rhythm (margins/padding 48–128).
  Screenshots show which steps separate sections.
- Off-grid values (13px, 15px) usually come from line-height or third-party widgets; mention them
  only when they are frequent.
- If `baseUnit` is `null`, describe the most frequent steps instead of inventing a grid.

## Writing guidance

State the base unit, the steps that matter, and rules such as "sections are separated by 64px on
desktop and 32px on mobile" only when the screenshots or responsive data support them.
