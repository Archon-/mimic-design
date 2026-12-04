# Framework exports

Load when the user wants Tailwind CSS v4, shadcn/ui or Figma (Tokens Studio) output from an
analysis.

```bash
node <skill-dir>/scripts/mimic.mjs export --out .mimic --tailwind ./src/theme.css
node <skill-dir>/scripts/mimic.mjs export --out .mimic --shadcn ./src/shadcn-theme.css
node <skill-dir>/scripts/mimic.mjs export --out .mimic --tokens-studio ./design/tokens-studio.json
```

Rules:

- Review `tokens.json` first (approve or reject tokens). The exports read it, not the analysis.
- Never overwrite an existing file. If the target exists, show it, ask whether to replace or
  merge, and pass `--force` only after an explicit yes. Merging means editing the existing file.
- `--tailwind`: an `@theme` block for Tailwind v4. Tell the user to import it after
  `@import "tailwindcss";`.
- `--shadcn`: OKLCH variables for `:root` and `.dark` plus `@theme inline`. Roles marked
  `derived` or `shadcn default, not measured` are not from the site. Say so when you report it.
  `--primary-foreground` is derived (white or near-black) when it was not measured.
- `--tokens-studio`: not verified inside Figma. Say so. Tokens that reference a rejected token are
  left out as well.
- Style Dictionary: `tokens.json` is DTCG. Point the user at `docs/integrations.md` in the
  repository (it is not part of the skill).
