---
version: 'alpha'
name: '<reference> design language (reference)'
description: 'Design language of <reference>. Values are <measured | estimated from screenshots>; semantic roles are inferred.'
colors:
  primary: '#000000'
  primary-foreground: '#ffffff'
  background: '#ffffff'
  foreground: '#000000'
typography:
  h1:
    fontFamily: '<family>, <generic>'
    fontSize: '48px'
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: '0em'
  body:
    fontFamily: '<family>, <generic>'
    fontSize: '16px'
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: '0em'
rounded:
  md: '8px'
spacing:
  md: '16px'
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.primary-foreground}'
    rounded: '{rounded.md}'
    padding: '12px 24px'
---

<!-- Template for manual or screenshot-only work (see references/browser-fallbacks.md).
     The bundled analyzer generates the same structure with measured values. Replace every
     placeholder, label each claim measured / observed / inferred, and delete this comment. -->

# Design System: <reference> (reference)

> Reference: <url or "screenshots provided by the user"> · captured <date> · <viewports>.
> Provenance: **measured** (computed styles), **observed** (screenshots), **inferred** (heuristics or interpretation).

## Overview

<!-- mimic:interpret overview -->

_Interpretation needed:_ 2–3 paragraphs on character, mood, density and what makes it recognisable. End with **Key Characteristics:**.
<!-- /mimic:interpret -->

### Design Philosophy

<!-- mimic:interpret philosophy -->

_Interpretation needed:_ The design thesis and the evidence for it.
<!-- /mimic:interpret -->

### Visual Principles

<!-- mimic:interpret principles -->

_Interpretation needed:_ 3–5 named principles, each tied to evidence.
<!-- /mimic:interpret -->

## Colors

| Role       | Value     | Basis               |
| ---------- | --------- | ------------------- |
| primary    | `#000000` | observed / inferred |
| background | `#ffffff` | observed            |
| foreground | `#000000` | observed            |

<!-- mimic:interpret colors -->

_Interpretation needed:_ Palette character, descriptive colour names, how the accent is rationed.
<!-- /mimic:interpret -->

## Typography

| Role | Family   | Size  | Weight | Line height | Basis     |
| ---- | -------- | ----- | ------ | ----------- | --------- |
| h1   | <family> | ~48px | 700    | ~1.1        | estimated |
| body | <family> | ~16px | 400    | ~1.5        | estimated |

<!-- mimic:interpret typography -->

_Interpretation needed:_ Personality, pairing, hierarchy rules, licensed font alternatives.
<!-- /mimic:interpret -->

## Layout & Spacing

- **Base unit:** <value or "not determinable from screenshots">
- **Containers / grid:** <observations>

### Responsive Behavior

- <how the layout changes between the provided viewports>

<!-- mimic:interpret layout -->

_Interpretation needed:_ Composition, rhythm, grid strategy and responsive adaptation.
<!-- /mimic:interpret -->

## Elevation & Depth

<!-- mimic:interpret elevation -->

_Interpretation needed:_ Shadows, tonal layering or flat; when each level is used.
<!-- /mimic:interpret -->

## Shapes

<!-- mimic:interpret shapes -->

_Interpretation needed:_ Corner radii, borders and recurring geometry.
<!-- /mimic:interpret -->

## Motion & Micro-interactions

<!-- mimic:interpret motion -->

_Interpretation needed:_ Motion personality, or "not observable from static screenshots".
<!-- /mimic:interpret -->

## Components

<!-- mimic:interpret components -->

_Interpretation needed:_ Buttons, inputs, cards, navigation and signature components: character, styles and states that are visible.
<!-- /mimic:interpret -->

## Do's and Don'ts

<!-- mimic:interpret dos-donts -->

_Interpretation needed:_ Concrete guardrails with values. Always include: **Don't** copy logos, imagery, icons, copywriting or font files.
<!-- /mimic:interpret -->

## Accessibility

<!-- mimic:interpret accessibility -->

_Interpretation needed:_ Contrast and legibility observations, weaknesses not to copy.
<!-- /mimic:interpret -->

## Implementation Guidance

<!-- mimic:interpret implementation -->

_Interpretation needed:_ How to apply the system in the user's stack (CSS variables, Tailwind `@theme`, shadcn mapping).
<!-- /mimic:interpret -->

## Sources, Confidence & Limitations

- **References:** <urls or screenshot file names>
- **Method:** <bundled Playwright | Playwright MCP | Chrome DevTools MCP | screenshots only>
- **Limitations:** <for screenshots: all values are estimates; no computed styles, states or motion were measured>
