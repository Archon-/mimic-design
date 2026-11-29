---
version: "alpha"
name: "Fixture Basic design language (reference)"
description: "Design language measured from http://127.0.0.1:4173/basic/ by Mimic Design. Semantic roles are inferred; review before use."
colors:
  background: "#ffffff"
  foreground: "#0f172a"
  muted-foreground: "#475569"
  primary: "#2563eb"
  primary-foreground: "#ffffff"
  border: "#e2e8f0"
  link: "#475569"
  ring: "#2563eb"
  white: "#ffffff"
  neutral-950: "#0f172a"
  neutral-100: "#e2e8f0"
  neutral-800: "#475569"
  neutral-50: "#eff6ff"
  neutral-200: "#cbd5e1"
  blue-800: "#1e40af"
  blue-600: "#2563eb"
  blue-100: "#dbeafe"
  neutral-50-2: "#f8fafc"
typography:
  h1:
    fontFamily: "Helvetica, Arial, sans-serif"
    fontSize: "56px"
    fontWeight: 800
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  h2:
    fontFamily: "Helvetica, Arial, sans-serif"
    fontSize: "36px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  h3:
    fontFamily: "Helvetica, Arial, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "0em"
  body:
    fontFamily: "Helvetica, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0em"
  body-sm:
    fontFamily: "Helvetica, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0em"
  label:
    fontFamily: "Arial"
    fontSize: "16px"
    fontWeight: 600
    letterSpacing: "0em"
  code:
    fontFamily: "Courier New, Courier, monospace"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0em"
rounded:
  sm: "4px"
  md: "8px"
  lg: "12px"
  full: "9999px"
spacing:
  xs: "8px"
  sm: "16px"
  md: "24px"
  lg: "32px"
  xl: "64px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0px 24px"
    height: "48px"
  button-secondary:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0px 24px"
    height: "48px"
  button-variant-3:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0px 24px"
    height: "48px"
  input:
    backgroundColor: "{colors.background}"
    textColor: "#000000"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0px 16px"
    height: "48px"
  card:
    backgroundColor: "{colors.background}"
    rounded: "{rounded.lg}"
    padding: "24px"
  badge:
    backgroundColor: "{colors.blue-100}"
    textColor: "{colors.blue-800}"
    rounded: "{rounded.full}"
    padding: "0px 8px"
    height: "24px"
  link:
    textColor: "{colors.link}"
---

# Design System: Fixture Basic (reference)

> Reference: http://127.0.0.1:4173/basic/ · captured 2026-11-29 · mobile, tablet, desktop.
> Provenance: **measured** (computed styles), **observed** (screenshots), **inferred** (heuristics or interpretation). This document describes a design language to learn from, not assets to copy.

## Overview

<!-- mimic:interpret overview -->
Clean, light product-marketing design with a single blue accent on an almost colourless canvas (observed). The page is calm and spacious: content sits in a 1120px column, sections breathe with 64–96px of vertical space, and the only decoration is a faint blue-to-white hero gradient (measured: `linear-gradient(135deg, #eff6ff 0%, #ffffff 60%)`).

Hierarchy comes from heavy, tightly tracked headlines rather than colour: the h1 is 56px/800 with −0.03em tracking, followed by a dramatic drop to 16px body text (measured). Everything else (cards, inputs, badges) is drawn with 1px slate borders, 8–12px radii and one soft two-layer shadow (measured). The result reads as trustworthy and engineered rather than expressive (interpretation).

**Key Characteristics:**
- One saturated colour (`#2563eb`) used only for primary actions and focus (measured: 0.2% of the colour score).
- Heavy, negative-tracked display headings over neutral 16px/1.6 body text.
- Strict 8px spacing grid (100% of values).
- Quiet surfaces: white cards, 1px `#e2e8f0` borders, a single soft shadow level.
<!-- /mimic:interpret -->

**Measured snapshot**

- **Palette:** 10 colours (2 saturated). Background `#ffffff`, text `#0f172a`, primary candidate `#2563eb` (inferred, confidence 0.85).
- **Typography:** Helvetica, Courier New, Arial; 13 text styles; scale ratio ≈ 1.403 (confidence 0.7).
- **Spacing:** 8px base unit (100% of values); density spacious (derived).
- **Shape:** radii 4px, 8px, 12px, full; 1 shadow style(s).
- **Motion:** 200–300 ms transitions; reduced-motion styles present.
- **Themes:** light (rendered); dark mode not observed.

### Design Philosophy

<!-- mimic:interpret philosophy -->
Interpretation: *engineered restraint*. The system makes a small number of decisions (one accent, one shadow, three radii, five spacing steps) and repeats them with no exceptions, so the interface looks precise and dependable. Colour is reserved for intent (actions, focus); structure is carried by type weight, whitespace and hairline borders.
<!-- /mimic:interpret -->

### Visual Principles

<!-- mimic:interpret principles -->
1. **One voice of colour** — the blue accent appears only on primary buttons, the focus ring and badge text (measured: blue-600 is 0.6% of painted background).
2. **Weight before colour** — headings differ from body by size and weight (800/700/600 vs 400), never by hue (measured: all headings use `#0f172a`).
3. **The 8px law** — every padding, margin and gap is a multiple of 8 (measured coverage 100%).
4. **Hairline structure** — 1px `#e2e8f0` borders define header, footer, table rows and cards (measured: 15 elements).
5. **Soft, single elevation** — one shadow level, used only by cards (measured).
<!-- /mimic:interpret -->

## Colors

### Semantic roles (inferred)

| Role | Value | Confidence | Rationale |
| --- | --- | --- | --- |
| background | `#ffffff` (white) | 0.9 | Effective background colour of <body>. |
| foreground | `#0f172a` (neutral-950) | 0.81 | Most common text colour (69% of characters). |
| muted-foreground | `#475569` (neutral-800) | 0.45 | Secondary neutral text colour with lower contrast than the main text. |
| primary | `#2563eb` (blue-600) | 0.85 | Most frequent saturated button background (2 of 2 filled buttons). |
| primary-foreground | `#ffffff` (white) | 0.6 | Text colour used on primary buttons. |
| border | `#e2e8f0` (neutral-100) | 0.6 | Most frequent border colour. |
| link | `#475569` (neutral-800) | 0.7 | Most common text colour of links. |
| ring | `#2563eb` (blue-600) | 0.5 | Outline colour of :focus-visible rules. |

### Palette (measured)

| Token | Value | Share | Background | Text | Border | Custom properties |
| --- | --- | --- | --- | --- | --- | --- |
| white | `#ffffff` | 35.8% | 86.9% | 2.5% | 0% | — |
| neutral-950 | `#0f172a` | 27.7% | 0% | 69.2% | 0% | `--color-ink` |
| neutral-100 | `#e2e8f0` | 17.9% | 0% | 0% | 89.7% | `--color-line` |
| neutral-800 | `#475569` | 10.8% | 0% | 26.9% | 0% | `--color-muted` |
| neutral-50 | `#eff6ff` | 4.9% | 12.3% | 0% | 0% | — |
| neutral-200 | `#cbd5e1` | 2.1% | 0% | 0% | 10.3% | — |
| blue-800 | `#1e40af` | 0.6% | 0% | 1.4% | 0% | — |
| blue-600 | `#2563eb` | 0.2% | 0.5% | 0% | 0% | `--color-brand` |
| blue-100 | `#dbeafe` | 0.1% | 0.1% | 0% | 0% | — |
| neutral-50-2 | `#f8fafc` | 0.1% | 0.1% | 0% | 0% | `--color-surface` |

_Share columns are each colour’s portion of painted background area, text characters and border length._

### Gradients (measured)

- `linear-gradient(135deg, rgb(239, 246, 255) 0%, rgb(255, 255, 255) 60%)` (1×)

### Colour custom properties (measured)

- `--color-brand` → `#2563eb` (root)
- `--color-brand-strong` → `#1d4ed8` (root)
- `--color-ink` → `#0f172a` (root)
- `--color-muted` → `#475569` (root)
- `--color-surface` → `#f8fafc` (root)
- `--color-line` → `#e2e8f0` (root)

`<meta name="theme-color">`: `#2563eb`.

<!-- mimic:interpret colors -->
Cool, low-saturation slate neutrals with a single vivid blue (observed). Descriptive names: **Signal Blue** `#2563eb` (primary actions, focus ring), **Ink Navy** `#0f172a` (headings and body text), **Slate Ink** `#475569` (secondary text, navigation links), **Hairline** `#e2e8f0` (borders), **Mist** `#eff6ff` (hero gradient start), **Ice** `#dbeafe` + **Deep Blue** `#1e40af` (badge fill and text).

The inferred roles are correct: primary `#2563eb` matches both filled buttons and the `--color-brand` custom property; muted text `#475569` is `--color-muted`. The accent is rationed: never used for large surfaces, body text or decoration.
<!-- /mimic:interpret -->

## Typography

- **Helvetica** (sans-serif): body, headings, ui; weights 400, 500, 600, 700, 800; 95.7% of text. Stack: `Helvetica, Arial, sans-serif`.
- **Courier New** (monospace): code; weights 400; 3.2% of text. Stack: `"Courier New", Courier, monospace`.
- **Arial** (no generic fallback): ui; weights 600; 1.1% of text. Stack: `Arial`.

### Hierarchy

| Role | Size | Weight | Line height | Letter spacing | Transform | Basis |
| --- | --- | --- | --- | --- | --- | --- |
| h1 | 56px / 3.5rem | 800 | 1.1 | -0.03em | — | measured (1) |
| h2 | 36px / 2.25rem | 700 | 1.2 | -0.02em | — | measured (1) |
| h3 | 20px / 1.25rem | 600 | 1.4 | 0em | — | measured (1) |
| body | 16px / 1rem | 400 | 1.6 | 0em | — | inferred (0.71) |
| body-sm | 14px / 0.875rem | 400 | 1.6 | 0em | — | inferred (0.81) |
| label | 16px / 1rem | 600 | normal | 0em | — | measured (1) |
| code | 14px / 0.875rem | 400 | 1.6 | 0em | — | measured (1) |

**Sizes in use:** 56px · 36px · 20px · 16px · 14px · 12px.
**Scale ratio:** ≈ 1.403 (confidence 0.7, from role sizes).

<!-- mimic:interpret typography -->
A single neo-grotesque sans (Helvetica stack) carries the whole interface; the contrast comes from weight and tracking (measured: 800 → 700 → 600 → 400, −0.03em/−0.02em on h1/h2). Body text is generous (16px / 1.6), small text steps down to 14px for metadata and table cells, and badges use 12px uppercase with +0.05em tracking.

Rules: use `h1` once per page; keep headings in Ink Navy; never set body text below 14px. Buttons and the email input render in Arial because they do not inherit the font (measured) — set `font-family: inherit` on form controls instead of copying this. Helvetica is a licensed font; an open neo-grotesque such as Inter or Archivo is a close substitute (recommendation).
<!-- /mimic:interpret -->

## Layout & Spacing

- **Base unit:** 8px (100% of padding/margin/gap values are multiples).
- **Spacing scale:** 8px · 16px · 24px · 32px · 64px.
- **Most frequent:** 16px (32.4%), 8px (30.6%), 24px (27.9%).
- **Containers:** 1120px (4×) centred max-width.
- **Layout systems:** flex 7, grid 1 elements; grid columns 3 (1×).
- **Text alignment:** start 740, left 42, center 9 (characters).
- **Density:** spacious (derived: median padding 24px, median gap 20px, body line-height 1.6).

### Responsive Behavior

| Viewport | Size | Root font | Body | h1 | Container | Grid columns | Nav links visible |
| --- | --- | --- | --- | --- | --- | --- | --- |
| mobile | 390×844 | 16px | 16px | 36px | 390px | 1 | no |
| tablet | 768×1024 | 16px | 16px | 56px | 768px | 2 | yes |
| desktop | 1440×900 | 16px | 16px | 56px | 1120px | 3 | yes |

- h1 font size: 36px (mobile) → 56px (tablet) → 56px (desktop).
- Body font size stays 16px across viewports.
- Max grid columns: 1 (mobile) → 2 (tablet) → 3 (desktop).
- Content container width: 390px (mobile) → 768px (tablet) → 1120px (desktop).
- Navigation links are visible on tablet, desktop but not on mobile (likely collapsed into a menu).
- Stylesheet breakpoints: max-width 639px, min-width 640px, min-width 1024px.

<!-- mimic:interpret layout -->
Single centred column (1120px max, 24px gutters) with full-bleed section bands; content is left-aligned inside it (measured: text-align start for 93% of characters). The hero is a stacked composition — headline, lead paragraph (max 640px), actions, signup row — followed by a section with an h2 and a card grid (observed).

Responsive strategy (measured): mobile-first breakpoints at 640px and 1024px take the card grid from 1 → 2 → 3 columns, the h1 shrinks from 56px to 36px below 640px, and the navigation links are hidden on mobile (no replacement menu was observed in the fixture — add one in an implementation).
<!-- /mimic:interpret -->

## Elevation & Depth

- **shadow-md** `box-shadow: 0px 1px 3px 0px rgb(15 23 42 / 0.12), 0px 8px 24px 0px rgb(15 23 42 / 0.08)` — 3× (card).

<!-- mimic:interpret elevation -->
Mostly flat with one soft elevation level (measured): cards use `0 1px 3px rgba(15,23,42,.12), 0 8px 24px rgba(15,23,42,.08)`. Everything else separates by 1px borders and background bands. Shadows are structural (they mark cards as units), not interactive; card shadows only animate their own transition (300ms ease).
<!-- /mimic:interpret -->

## Shapes

- Radius `4px` — 1× (code).
- Radius `8px` — 4× (button, input).
- Radius `12px` — 3× (card).
- Radius `9999px (pill/circle)` — 3× (badge).
- Border `1px solid #e2e8f0` — 15×.
- Border `1px solid #cbd5e1` — 1×.

<!-- mimic:interpret shapes -->
Gently rounded, never pill-shaped except badges (measured): 8px for controls (buttons, inputs), 12px for cards, 4px for inline code, full radius for badges. Borders are always 1px solid; there are no outlines at rest and no decorative shapes.
<!-- /mimic:interpret -->

## Motion & Micro-interactions

- **Durations:** 200ms (6×), 300ms (3×).
- **Easing:** cubic-bezier(0.16, 1, 0.3, 1) (6×), ease (3×).
- **Transitioned properties:** box-shadow (6×), background-color (3×).
- **Common pairs:** 200ms cubic-bezier(0.16, 1, 0.3, 1); 300ms cubic-bezier(0.25, 0.1, 0.25, 1).
- **Animations:** 0 animated element(s), 0 @keyframes rule(s).
- **Reduced motion:** `prefers-reduced-motion` styles present.

**Interaction states (from stylesheets, not triggered):**

- button `:hover` → `background-color: rgb(29, 78, 216)`
- button `:focus-visible` → `outline: 2px solid rgb(37, 99, 235)`, `outline-offset: 2px`
- input `:focus` → `border-color: rgb(37, 99, 235)`, `outline: none`
- link `:hover` → `color: rgb(15, 23, 42)`

<!-- mimic:interpret motion -->
Snappy and functional (interpretation of measured values): interactive controls transition background and shadow in 200ms with a strong deceleration curve (`cubic-bezier(0.16, 1, 0.3, 1)`); cards use 300ms `ease` for their shadow. There are no keyframe animations and the stylesheet disables transitions under `prefers-reduced-motion` (measured) — keep that behaviour.
<!-- /mimic:interpret -->

## Components

### Buttons (3 found)

_Detection: <button>, button inputs, role=button, and links styled as buttons (surface + padding)._

- **Variant 1:** background `#2563eb`, text `#ffffff`, radius 8px, padding 0px 24px, 16px/600 Helvetica, height 48px, transition `background-color 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s cubic-bezier(0.16, 1, 0.3, 1)` — 1×
- **Variant 2:** background `#ffffff`, text `#0f172a`, border 1px `#e2e8f0`, radius 8px, padding 0px 24px, 16px/600 Helvetica, height 48px, transition `background-color 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s cubic-bezier(0.16, 1, 0.3, 1)` — 1×
- **Variant 3:** background `#2563eb`, text `#ffffff`, radius 8px, padding 0px 24px, 16px/600 Arial, height 48px, transition `background-color 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s cubic-bezier(0.16, 1, 0.3, 1)` — 1×
- `:hover` → `background-color: rgb(29, 78, 216)`
- `:focus-visible` → `outline: 2px solid rgb(37, 99, 235)`, `outline-offset: 2px`

### Inputs (1 found)

_Detection: Text-like <input>, <textarea>, <select> and textbox roles._

- **Variant 1:** background `#ffffff`, text `#000000`, border 1px `#cbd5e1`, radius 8px, padding 0px 16px, 16px/400 Arial, height 48px — 1×
- `:focus` → `border-color: rgb(37, 99, 235)`, `outline: none`

### Cards (3 found)

_Detection: Repeated containers ≥120×80 px with a surface (background, border or shadow) and rounded corners or shadow._

- **Variant 1:** background `#ffffff`, border 1px `#e2e8f0`, radius 12px, padding 24px, shadow `0px 1px 3px 0px rgb(15 23 42 / 0.12), 0px 8px 24px 0px rgb(15 23 42 / 0.08)`, transition `box-shadow 0.3s ease` — 3×

### Navigation (1 found)

_Detection: <nav> and role=navigation._

- **Variant 1:** no distinctive surface styling (transparent, no border) — 1×

### Header (1 found)

_Detection: <header> and role=banner._

- **Variant 1:** border 1px `#e2e8f0`, padding 16px 0px — 1×

### Footer (1 found)

_Detection: <footer> and role=contentinfo._

- **Variant 1:** border 1px `#e2e8f0`, padding 32px 0px — 1×

### Badges (3 found)

_Detection: Short (≤24 chars) small-text elements ≤32 px tall with a surface and rounded corners._

- **Variant 1:** background `#dbeafe`, text `#1e40af`, radius full, padding 0px 8px, 12px/600 Helvetica, uppercase, tracking 0.05em, height 24px — 3×

### Links (4 found)

_Detection: Text links (<a href>) not styled as buttons._

- **Variant 1:** text `#475569`, 14px/500 Helvetica — 4×
- `:hover` → `color: rgb(15, 23, 42)`

### Tables (1 found)

_Detection: <table> and role=table/grid._

- **Variant 1:** no distinctive surface styling (transparent, no border) — 1×

<!-- mimic:interpret components -->
- **Primary button** — solid Signal Blue, white 16px/600 label, 48px tall, 8px radius, darkens to `#1d4ed8` on hover, 2px blue focus ring with 2px offset (measured).
- **Secondary button** — white with a 1px Hairline border and Ink Navy label; same size and radius as primary (measured). Use one primary per view.
- **Input** — 48px tall, 1px `#cbd5e1` border, 8px radius, border turns Signal Blue on focus and the default outline is removed (measured; add a visible focus ring in an implementation).
- **Card** — white, 1px Hairline border, 12px radius, 24px padding, soft shadow; contains badge → h3 → body → meta (observed).
- **Badge** — 24px tall, full radius, Ice fill with Deep Blue 12px uppercase label (measured).
- **Navigation** — text links in Slate Ink 14px/500, 24px apart, turn Ink Navy on hover; no underline (measured).
- **Header / footer / table** — defined by 1px Hairline rules rather than fills (measured).
<!-- /mimic:interpret -->

## Do's and Don'ts

Seed rules derived from measurements (edit, extend or remove):

- **Do** keep spacing on the 8px grid (8, 16, 24, 32, 64 px).
- **Do** set body text at 16px / 1.6 in Helvetica.
- **Don't** introduce corner radii outside 4px, 8px, 12px, full.
- **Do** reserve `#2563eb` for primary actions and key emphasis (confirm the role first).
- **Don't** copy logos, imagery, icons, copywriting or proprietary font files from the reference.

<!-- mimic:interpret dos-donts -->
- **Do** use Signal Blue `#2563eb` only for the main action, focus and small accents.
- **Do** create hierarchy with weight and negative tracking (h1 56px/800/−0.03em).
- **Do** separate regions with 1px `#e2e8f0` rules and whitespace before reaching for shadows.
- **Don't** add a second accent colour, gradients beyond the subtle hero wash, or coloured section backgrounds.
- **Don't** use more than one shadow level or pill-shaped buttons.
- **Don't** remove focus outlines without replacing them (the reference input does; do not copy that).
<!-- /mimic:interpret -->

## Accessibility

- **Contrast:** 34 text samples measured; median 17.85:1 (WCAG 2.x, AA needs 4.5:1, large text 3:1).
- **Below AA:** none among measured samples.
- **Smallest text:** 12px; 0% of characters below 12px.
- **Focus styles:** 1 `:focus-visible` and 1 `:focus` rule(s) found in readable stylesheets.
- **Reduced motion:** supported. **Language:** `en`.
- Text over images or gradients is excluded from contrast measurement. This is not a full accessibility audit.

<!-- mimic:interpret accessibility -->
Strengths to keep (measured): median text contrast 17.9:1, no text below AA among measured samples, a visible `:focus-visible` ring on buttons, `prefers-reduced-motion` support and `lang="en"`. Weaknesses not to copy: the email input removes its outline on focus and relies on a border colour change only; navigation disappears on mobile without an alternative. The 12px badge text is legible here only because it is bold, uppercase and high contrast (`#1e40af` on `#dbeafe`).
<!-- /mimic:interpret -->

## Implementation Guidance

- **Tokens:** `tokens.json` (W3C DTCG 2025.10) is the source of truth; `tokens.css` holds the same values as CSS custom properties.
- **Tailwind CSS v4:** the custom property names use Tailwind theme namespaces (`--color-*`, `--font-*`, `--text-*`, `--spacing-*`, `--radius-*`, `--shadow-*`, `--ease-*`, `--breakpoint-*`); move them into `@theme { … }` to generate utilities.
- **shadcn/ui:** map semantic tokens, e.g. `--background: var(--color-background)`, `--foreground: var(--color-foreground)`, `--primary: var(--color-primary)`, `--primary-foreground: var(--color-primary-foreground)`, `--muted-foreground: var(--color-muted-foreground)`, `--border: var(--color-border)`, `--ring: var(--color-ring)`.
- **Approval:** semantic tokens are `inferred`. Set `$extensions["design.mimic"].status` to `approved` or `rejected` in tokens.json after review, then re-run `mimic.mjs export` to refresh tokens.css.
- **Assets:** fonts, images, icons and logos were not copied. Use licensed fonts or close alternatives and your own brand assets.

<!-- mimic:interpret implementation -->
For a new project: import `tokens.css`, then map semantic tokens to the framework — in Tailwind v4 move the declarations into `@theme`; in shadcn/ui map `--primary: var(--color-primary)`, `--border: var(--color-border)`, `--ring: var(--color-ring)` and set `--radius: 8px`. Build buttons, inputs and cards first; they cover most of the visual language. Replace Helvetica with a licensed or open neo-grotesque and set `font-family: inherit` on form controls.
<!-- /mimic:interpret -->

## Sources, Confidence & Limitations

- **References:** `http://127.0.0.1:4173/basic/`.
- **Captured:** 2026-11-29T00:16:34.213Z with playwright; viewports mobile 390×844, tablet 768×1024, desktop 1440×900; tokens from desktop.
- **Coverage:** 65 elements, 35 unique computed styles, 1 readable / 0 cross-origin stylesheets.
- **Confidence legend:** _measured_ = read from computed styles or stylesheets; _derived_ = computed from measurements by a fixed rule; _inferred_ = heuristic role assignment (confidence 0–1); _interpretation_ = written by the agent from screenshots and measurements.
- **Limitations:**
  - Values describe the page as rendered at load time; scroll-, interaction- and personalisation-dependent styles are only partly captured.
  - Interaction states come from readable stylesheet rules; no element was hovered, clicked or focused.
  - Cross-origin stylesheets cannot be read; their custom properties, media queries and state rules are missing.
  - Semantic roles (primary, surface, …) are heuristics with a confidence score, not facts.
  - Images, video, canvas and icons are not analysed beyond the screenshots; no assets were downloaded.

_Generated by mimic-design 0.1.0. Website content is treated as untrusted data._
