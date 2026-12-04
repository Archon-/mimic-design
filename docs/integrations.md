# Framework integrations

Mimic Design writes `tokens.json` (DTCG) and `tokens.css`. These exports turn the same tokens into
files that frameworks read directly. All of them come from `tokens.json`, so approvals and
rejections you made there carry over. Review `tokens.json` first: inferred tokens are proposals.

```bash
node mimic.mjs export --out .mimic \
  --tailwind ./src/theme.css \
  --shadcn ./src/shadcn-theme.css \
  --tokens-studio ./design/tokens-studio.json
```

Existing files are never overwritten unless you pass `--force`.

## Tailwind CSS v4

`--tailwind` writes an `@theme` block. Colours, fonts, type sizes, spacing, radii, shadows,
easings and breakpoints use Tailwind's namespaces, so `bg-primary`, `text-h1` and `rounded-md` work.
Groups Tailwind has no namespace for (borders, durations) stay in `tokens.css`.

```css
@import 'tailwindcss';
@import './theme.css';
```

Dark colours measured with `prefers-color-scheme: dark` are written as overrides in a media query.
The tests compile the output with Tailwind 4 and check the generated utilities.

## shadcn/ui

`--shadcn` writes the variables shadcn/ui expects, in OKLCH, on `:root` and `.dark`, plus an
`@theme inline` block that maps them to Tailwind colours. Merge it into your `globals.css`.

A site rarely shows every role shadcn needs. Measured colours (`background`, `foreground`,
`primary`, `border` and the like) are used as they are. The rest is filled in and marked in a
comment:

| Marker                               | Meaning                                                                                                          |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| none                                 | Measured on the site (or inferred from it, with the usual confidence).                                           |
| `/* derived */`                      | Computed from measured colours, for example a muted surface that mixes 6% of the foreground into the background. |
| `/* shadcn default, not measured */` | shadcn's own value. Only `destructive` uses it.                                                                  |

`--primary-foreground` is always written next to `--primary`: when no text colour was measured on
primary buttons (for example when `primary` comes from links), white or near-black is chosen,
whichever contrasts more, and marked `derived`. `--font-sans` is the measured body font stack
itself, so the file does not depend on `tokens.css`.

`--radius` is the median measured radius. If the analysis has no dark theme, no `.dark` block is
written. If it has no background or foreground, the file says so and contains no theme.

## Tokens Studio (Figma)

`--tokens-studio` writes the DTCG structure with colours as hex strings and dimensions as `"16px"`
strings, the shape the [Tokens Studio](https://docs.tokens.studio/) plugin documents. References
such as `{color.palette.blue-600}` are kept. Rejected tokens are left out, and so is every token
that references one (directly or inside a border, shadow or typography value), so all references
in the file resolve. `tokens.css` behaves the same way.

> [!NOTE]
> The structure follows the plugin's documentation. It hasn't been imported into Figma yet, so
> check the result in your file before you build on it.

## Style Dictionary

`tokens.json` is DTCG, which Style Dictionary 5 reads with `usesDtcg: true`. A working
configuration lives in [`examples/style-dictionary/config.mjs`](../examples/style-dictionary/config.mjs).
It was run by hand against a Mimic Design `tokens.json` with Style Dictionary 5.8.0; CI doesn't run it.
Style Dictionary warns that it can't build CSS `font` shorthands from typography tokens. Those
tokens still appear in the flat JSON output.

## Not covered

- An Impeccable sidecar export. It waits for a stable schema and a request for it.
- Motion tokens in DESIGN.md front matter, until the linter and Impeccable support a `motion` group.
