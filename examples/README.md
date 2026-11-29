# Examples

## basic-fixture

Output of analysing the repository's own fixture site (`tests/fixtures/sites/basic`), which has
known, intentional values (8px grid, `#2563eb` accent, repeated cards):

```bash
PORT=4173 node scripts/serve-fixtures.ts &
node skills/mimic-design/scripts/mimic.mjs analyze http://127.0.0.1:4173/basic/ --out /tmp/example
```

| File                                                                                       | What it shows                                                                                    |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| [summary.txt](basic-fixture/summary.txt)                                                   | The compact summary the agent reads after `analyze`                                              |
| [DESIGN.draft.md](basic-fixture/DESIGN.draft.md)                                           | DESIGN.md exactly as generated: measured sections plus `mimic:interpret` placeholders            |
| [DESIGN.md](basic-fixture/DESIGN.md)                                                       | The same document after an agent completed the interpretation blocks (validates with 0 warnings) |
| [tokens.json](basic-fixture/tokens.json)                                                   | DTCG 2025.10 tokens with status and confidence                                                   |
| [tokens.css](basic-fixture/tokens.css)                                                     | CSS custom properties                                                                            |
| [analysis.json](basic-fixture/analysis.json), [manifest.json](basic-fixture/manifest.json) | Structured analysis and provenance                                                               |
| [screenshots/](basic-fixture/screenshots)                                                  | Desktop and mobile captures                                                                      |

The fixture content is part of this repository, so the screenshots can be shared. Screenshots of
third-party sites stay local by default (`.mimic/.gitignore`).

More: [prompts.md](prompts.md).
