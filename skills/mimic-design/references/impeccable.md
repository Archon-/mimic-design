# Impeccable integration (optional)

[Impeccable](https://impeccable.style/) is a separate design skill for building, critiquing and
polishing interfaces. Mimic Design researches and documents a reference; Impeccable applies
design expertise to the user's own product. Mimic works fully without it.

## Compatibility

- Impeccable reads `PRODUCT.md` (product truth: users, purpose, brand commitments, written by
  `/impeccable init`) and `DESIGN.md` (visual system) from the project root.
- Its DESIGN.md format is Google's design.md: YAML front matter with `name`, `description`,
  `colors` (including `primary`), `typography`, `rounded`, `spacing`, `components`, followed by
  `##` sections in canonical order (Overview, Colors, Typography, Layout, Elevation & Depth,
  Shapes, Components, Do's and Don'ts).
- Mimic's DESIGN.md uses the same front matter keys and canonical sections (`Layout & Spacing`
  and `Motion & Micro-interactions` are accepted aliases). Its extra sections (Accessibility,
  Implementation Guidance, Sources) come last; unknown sections are preserved by the format.
- Motion stays in prose and tokens.json because the front matter has no motion group that
  Impeccable recognises.

## Detection

`mimic.mjs doctor` checks common skill folders (`.claude/skills`, `.agents/skills`,
`.cursor/skills`, `~/.claude/skills`, `~/.agents/skills`, `~/.codex/skills`,
`~/.cursor/skills`) for `impeccable/SKILL.md`, and reports whether the project already has
`PRODUCT.md`, `DESIGN.md` or `.impeccable/`. Impeccable installed as a plugin may not be
detected; you can also check whether an `impeccable` skill is in your own skill list.

## Rules

- Do not install, update or invoke Impeccable on your own. Suggest it; the user decides.
- Never create, edit or delete `PRODUCT.md` or anything in `.impeccable/`. If `PRODUCT.md`
  exists, read it for context (audience, brand commitments) and keep DESIGN.md consistent with
  it.
- If the project already has a DESIGN.md (possibly written by `/impeccable document`), do not
  overwrite it. Offer: keep it, replace it, or merge selected sections, and wait for the answer.
- Do not generate `.impeccable/design.json`; Impeccable regenerates its own sidecar.

## Recommended combined workflow

1. `mimic.mjs analyze <reference>` → complete `.mimic/DESIGN.md` (Mimic steps 3–4).
2. With permission, `mimic.mjs export --design-md ./DESIGN.md` (or merge into an existing one).
3. If the project has no `PRODUCT.md`, suggest `/impeccable init` to capture product context.
   Mimic does not write it.
4. Build or refine with Impeccable (`/impeccable shape`, `/impeccable polish`, …). Its commands
   load the DESIGN.md, so the reference system constrains its output.
5. Use `/impeccable critique` or `/impeccable audit` for quality, and re-analyze the
   implementation with Mimic to compare measurements with the reference.

Whether one skill can trigger another differs between agents. Present these as steps for the
user (or for you, when the user asks you to run them), not as an automatic hand-off.
