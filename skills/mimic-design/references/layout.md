# Layout and responsive behaviour

## What is measured

- **Containers**: centred blocks with a pixel `max-width` ≥ 320 px, by frequency.
- **Layout systems**: counts of flex and grid containers, grid column counts from computed
  `grid-template-columns`, `justify-content` values, text alignment weighted by characters.
- **Breakpoints**: `min-width`/`max-width` (and range syntax) values from readable media
  queries, by frequency. Cross-origin sheets count when the bundled runtime parsed them; sheets
  reported as unreadable in the summary are missing.
- **Responsive table** (first URL, every viewport): root/body/h1 font sizes, widest container,
  maximum grid columns, whether navigation links are visible, horizontal overflow.
- **Observations**: deterministic sentences such as "Max grid columns: 1 (mobile) → 3 (desktop)".

## Interpreting

- Composition: symmetric/centred vs asymmetric, single column vs multi-column, content width,
  edge-to-edge sections vs contained cards. Use the screenshots.
- Rhythm: how sections are separated (spacing, background bands, borders).
- Responsive strategy: column collapse points, navigation collapse ("links hidden on mobile"
  usually means a menu button), typographic scaling, hidden content. Treat the reason as
  inferred unless visible in screenshots.
- Horizontal overflow at a viewport is a defect to avoid, not a pattern to copy.

## Breakpoint tokens

Breakpoints become `breakpoint.sm/md/…` tokens (`--breakpoint-*` in CSS, Tailwind-compatible)
when there are five or fewer distinct widths; otherwise `bp-<px>`. Note whether the site is
mobile-first (`min-width`) or desktop-first (`max-width`).
