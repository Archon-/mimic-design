# Example prompts

The skill picks up ordinary requests about a site's design. Mention it by name ("use
mimic-design") when you have several design skills installed.

## Claude Code

- "Analyze the design of https://example.com and write a DESIGN.md for this project."
- "Use mimic-design on http://localhost:5173 and create design tokens from our current app."
- "Extract the design system from https://example.com and https://example.com/pricing, then map
  the tokens onto our Tailwind v4 `@theme`."

## Codex

- "Run the mimic-design skill on https://example.com at mobile and desktop only, and summarise
  the typography and spacing system."
- "Use mimic-design to document our staging site's visual language. It runs on our LAN at
  http://192.168.1.20:3000 and you may use --allow-private."

## Cursor

- "With mimic-design, reproduce the aesthetic of https://example.com in `app/page.tsx` without
  copying its logo, images or copy."
- "Generate tokens.css from https://example.com with mimic-design and wire it into our shadcn/ui
  theme variables."

## Any agent

- "I can't give you browser access. Here are two screenshots; use mimic-design's screenshot-only
  workflow to draft a DESIGN.md."
- "Compare our implementation at http://localhost:3000 with the reference https://example.com
  using mimic-design (manual compare procedure)."
- "Take the colour system from site A and the typography from site B and blend them into one
  DESIGN.md with provenance for every decision."
- "Mimic-design found the primary colour with low confidence. Ask me to confirm it, then approve
  the tokens and regenerate tokens.css."
