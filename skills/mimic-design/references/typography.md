# Typography

## What is measured

- Text-bearing elements are grouped by family, size, weight, line height, letter spacing,
  transform and style; each group's share is by characters rendered.
- Roles: `h1`…`h6` (dominant style of each heading level, measured), `body` (most text in
  paragraphs/lists/cells, inferred), `body-sm` (most common smaller text, inferred), `label`
  (buttons and form labels, measured), `code` (code/pre/kbd, measured), `display` (largest text
  when it exceeds the h1 style, inferred).
- Line height as a unitless ratio (`normal` stays `normal`), letter spacing in em.
- Families: primary family of each stack, generic fallback, monospace detection, whether a web
  font was declared or loaded (`@font-face` / `document.fonts`). Font files are never fetched.
- Scale: sizes in use and a modular ratio estimated from role sizes, with a confidence.

## Interpreting

- **Pairing**: one family for everything, a display/text pair, or a serif/sans contrast? Which
  roles use which family?
- **Hierarchy mechanics**: size jumps, weight contrast, case (uppercase labels), tracking
  (negative tracking on large headings is a strong signature), colour.
- **Scale**: a ratio around 1.2 is calm and dense; 1.333–1.5 is editorial and dramatic. Low
  ratio confidence means the sizes are hand-picked; describe them as a set rather than a ratio.
- **Responsiveness**: compare `h1FontSize` across viewports (`inspect responsive`).
- Buttons and inputs that report `Arial` or another system font often use the browser default
  because the site did not set `font-family: inherit`. Mention it; usually do not copy it.

## Fonts and licensing

Families are recorded by name only. Many brand fonts are proprietary. In DESIGN.md:

- name the measured family and its role;
- recommend a licensed or open alternative with similar metrics (for example a neo-grotesque
  for Helvetica-like stacks, a humanist sans for Verdana-like stacks) and label it a
  recommendation;
- never instruct the user to download font files from the reference site.
