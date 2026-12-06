# Getting started

This guide takes you from a fresh project to a finished `DESIGN.md` and a set of design tokens
you can use in your code. It assumes you work with an AI coding agent such as Claude Code, Codex
or Cursor. If you would rather run the scripts yourself, see the [CLI reference](cli.md).

## What you need

- Node.js 22 or newer (the Skills CLI needs 22.20 or newer).
- An agent that supports [Agent Skills](https://agentskills.io/) and can run shell commands.
- About 150 MB of disk space for Chromium, downloaded once on first use.
- Network access to the site you want to analyse.

## 1. Install the skill

Run this from the root of the project you are building:

```bash
npx skills add Archon-/mimic-design --skill mimic-design -a claude-code
```

The [Skills CLI](https://github.com/vercel-labs/skills) copies the skill into your project
(`.claude/skills/mimic-design/` for Claude Code). Change `-a claude-code` to the agent you use,
for example `-a codex` or `-a cursor`. If you leave `-a` out, the CLI shows the agents it
detected and lets you pick. Add `-g` to install the skill once for every project on your machine.

You can also install without the CLI. Copy the `skills/mimic-design/` folder from this repository
into `.claude/skills/` (Claude Code) or `.agents/skills/` (Codex, Cursor, OpenCode, Gemini CLI,
GitHub Copilot).

Later, `npx skills update` pulls a newer version and `npx skills remove mimic-design` uninstalls
it.

## 2. Start your agent

Open your agent in the same project. If it was already running, restart it so it loads the new
skill. The skill is picked up automatically when you ask about a website's design. Saying "use
mimic-design" in your request helps when you have several design skills installed.

## 3. Approve the one-time setup

On the first run the agent checks its tools with `doctor`. A fresh install reports that the
browser runtime is missing:

```text
mimic-design 0.3.0
node 24.21.0 (ok)
playwright: not installed
chromium: no
setup (asks the user first; downloads ~150 MB):
  npm ci --prefix "<project>/.claude/skills/mimic-design/scripts" --ignore-scripts --no-audit --no-fund
  node "<project>/.claude/skills/mimic-design/scripts/node_modules/playwright/cli.js" install chromium
next: Playwright is missing: ask the user before running the setup commands, or fall back to a browser MCP server / screenshots.
```

The agent shows you these two commands and waits for your answer. The first installs the exact
Playwright version pinned in the skill's lockfile, with install scripts turned off. The second
downloads Chromium into Playwright's shared browser cache. After that, `doctor` says
`Ready: run analyze <url>` and you won't be asked again.

If you say no, the agent falls back to a browser MCP server (Playwright MCP or Chrome DevTools
MCP) when one is configured, or asks you for screenshots. Screenshots work, but then nothing is
measured: every value in the result is an estimate.

## 4. Ask for an analysis

Describe what you want in plain words:

> Analyze the design of https://example.com and create a DESIGN.md for this project.

A few things you can add to the request:

| You want                       | Say something like                                                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| More than one page             | "Analyze https://example.com and https://example.com/pricing"                                                                                                       |
| Only some screen sizes         | "Mobile and desktop only"                                                                                                                                           |
| Dark mode                      | "Include the dark theme". A `prefers-color-scheme` dark theme is captured automatically; a class-based one (such as `.dark`) is reported from its CSS, not rendered |
| Whole pages in the screenshots | "Take full-page screenshots"                                                                                                                                        |
| Your own app running locally   | "Analyze http://localhost:3000"                                                                                                                                     |
| A dev server on your LAN       | "It runs at http://192.168.1.20:3000, you may use `--allow-private`"                                                                                                |

By default Mimic captures three sizes (mobile 390×844, tablet 768×1024, desktop 1440×900) and up
to three pages from the same site per run. It never follows links on its own, and it never
clicks, types or submits anything.

## 5. Look at what it measured

When the run finishes, the agent reads a short summary instead of the raw data. This is the
summary for the fixture site in this repository:

```text
Colors (inferred roles, confidence):
  background #ffffff (0.9) · foreground #0f172a (0.81) · primary #2563eb (0.85)
Typography:
  families: Helvetica, Courier New (mono), Arial
  roles: h1 56px/800, h2 36px/700, h3 20px/600, body 16px/400, body-sm 14px/400, label 16px/600, code 14px/400 | ratio ≈ 1.403
Spacing: base 8px | scale 8 16 24 32 64 | density spacious
Shapes: radii 4px 8px 12px full | shadows 1 | gradients 1
Components: button×3, input×1, card×3, navigation×1, header×1, footer×1, badge×3, link×4, table×1
Accessibility: median contrast 17.85:1 | below AA 0 | focus-visible rules 1
```

The colours, sizes and spacing come straight from the browser's computed styles. The roles
(which colour is "primary", which is "muted text") are educated guesses, and the number in
brackets is how confident Mimic is. When a role looks wrong or the confidence is low, the agent
should ask you. If it doesn't, tell it what the right colour is.

Everything is written to `.mimic/` in your project:

```text
.mimic/
├── DESIGN.md        draft, finished by the agent in the next step
├── tokens.json      design tokens in the W3C DTCG 2025.10 format
├── tokens.css       the same tokens as CSS custom properties
├── analysis.json    full structured analysis
├── manifest.json    sources, viewports, limits and warnings
├── raw/             browser captures (git-ignored)
└── screenshots/     mobile.png, tablet.png, desktop.png (git-ignored)
```

[docs/artifacts.md](artifacts.md) describes each file.

## 6. Let the agent finish DESIGN.md

The generated `DESIGN.md` already contains the measured parts: colour palette, type scale,
spacing, radii, shadows, breakpoints and components. The sections that need judgement are left
as marked placeholders: the overview, design philosophy, principles, do's and don'ts and a few
more. The agent writes them from the screenshots and the numbers, and labels each claim as
measured, observed (seen in a screenshot) or inferred (its own interpretation).

Read the result before you rely on it. Two things are worth checking: whether the colour roles
match what you see, and whether the do's and don'ts describe the reference rather than generic
advice. Ask for changes like you would with any draft.

When you confirm or reject a token, the agent records it in `tokens.json` (`approved` or
`rejected`) and regenerates `tokens.css`. Rejected tokens are left out of the CSS.

## 7. Copy the results into your project

Nothing leaves `.mimic/` until you ask for it. When you do, the agent runs something like:

```bash
node .claude/skills/mimic-design/scripts/mimic.mjs export --design-md ./DESIGN.md --css ./src/styles/tokens.css
```

Two safety rules apply here. Export refuses a `DESIGN.md` that still has unfinished sections:

```text
error [ARTIFACT_INVALID]: DESIGN.md is still a draft (13 interpretation block(s) pending: …).
hint: Complete the interpretation blocks first, or pass --allow-draft.
```

It also refuses to overwrite a file that already exists. If your project has a `DESIGN.md`, the
agent should show it to you and ask whether to replace it, merge the two, or keep yours.

## 8. Use the tokens

`tokens.css` defines plain CSS custom properties on `:root`, with dark-mode overrides in a
`prefers-color-scheme` media query when the reference has a dark theme:

```css
:root {
  --color-primary: var(--color-blue-600);
  --text-h1: 56px;
  --spacing-md: 24px;
  --radius-md: 8px;
}
```

- Plain CSS: import the file once and use `var(--color-primary)` and friends.
- Tailwind CSS v4: `export --tailwind ./src/theme.css` writes an `@theme` block, so utilities
  such as `bg-primary` work. Import it after `@import "tailwindcss";`.
- shadcn/ui: `export --shadcn ./src/shadcn-theme.css` writes the variables in OKLCH for `:root`
  and `.dark`, mapped with `@theme inline`. Roles the site doesn't show (card, destructive and
  so on) are derived and marked in comments.
- Figma: `export --tokens-studio ./tokens-studio.json` writes tokens for the Tokens Studio plugin.
- Style Dictionary and other token pipelines: read `tokens.json`, which follows the DTCG
  format. See [integrations](integrations.md).

Then ask the agent to build:

> Build the pricing page following DESIGN.md and our tokens.css.

The aim is to reuse the reference's design language. Mimic doesn't download logos, images, icons
or font files, and it doesn't extract page text. They only appear in the screenshots, which stay
on your machine. Don't copy them into your product either.

### With Impeccable

[Impeccable](https://impeccable.style/) reads the same `DESIGN.md` format. Once the file is in your
project root, run `/impeccable init` to add product context, then build and polish with
Impeccable. Mimic never installs or calls Impeccable for you. More in the
[Impeccable reference](../skills/mimic-design/references/impeccable.md).

## When something goes wrong

Errors look like `error [CODE]: message`, followed by a `hint:` line with the next step.

| Code                                    | What it means and what to do                                                                                                       |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `PLAYWRIGHT_MISSING`, `BROWSER_MISSING` | The setup from step 3 hasn't run. Approve it, or use a browser MCP server or screenshots.                                          |
| `URL_BLOCKED`                           | The address (or a redirect) points to a private, metadata or reserved network. Use `--allow-private` only for your own LAN server. |
| `HTTP_ERROR` with 401, 403 or 429       | The site restricts access. Mimic won't get around logins or bot protection; send screenshots instead.                              |
| `NAVIGATION_TIMEOUT`, `BUDGET_EXCEEDED` | The site is slow. Retry with `--timeout 60000`, fewer viewports or a single page.                                                  |
| `DOWNLOAD_BLOCKED`                      | The URL points to a file, not a web page.                                                                                          |
| `OUTPUT_EXISTS`                         | An analysis or target file already exists. Reuse it, choose another `--out`, or confirm `--force`.                                 |
| `OUTPUT_UNSAFE`                         | The output folder isn't allowed (filesystem root, home folder, `.git`, `node_modules`). Use a subfolder such as `.mimic/`.         |

Setup commands fail with `Missing: scripts@0.1.0 from lock file` when the path goes through a
symlink (macOS `/var` is one). Copy the commands exactly as `doctor` prints them; it resolves the
real paths for you.

Some things are out of reach for now. Stylesheets served from another domain can't be read, so
their CSS variables and hover styles are missing (the computed styles are still measured).
Content drawn in canvas, WebGL, images or video only shows up in screenshots. The limitations
section of the [README](../README.md) lists the rest.

## Next steps

- [Example output](../examples/basic-fixture): a finished `DESIGN.md` with its tokens and screenshots.
- [Example prompts](../examples/prompts.md) for different agents and situations.
- [CLI reference](cli.md) for every command and option.
