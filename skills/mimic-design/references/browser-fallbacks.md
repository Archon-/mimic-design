# Browser fallbacks

Use these when the bundled Playwright runtime is unavailable. The same deterministic extraction
runs afterwards: `mimic.mjs ingest` turns collector output into the usual artifacts.

`scripts/collector.js` is one self-contained arrow function `() => { … }`. It reads computed
styles and stylesheets, returns JSON (~100–500 KB), and reads no text content, cookies, storage
or form values. It adds two invisible probe nodes to resolve custom property colours and
removes them before returning. Do not modify it.

Before any fallback, validate the URL yourself the way Mimic would: only `http(s)`, no
credentials in the URL, no private, link-local or metadata addresses unless the user explicitly
asked for their own local server.

## Playwright MCP

Tools: `browser_resize`, `browser_navigate`, `browser_take_screenshot`, `browser_evaluate`.

For each viewport (desktop 1440×900 first, then mobile 390×844, optionally tablet 768×1024):

1. `browser_resize` to the viewport, then `browser_navigate` to the URL.
2. `browser_take_screenshot` with `filename: ".mimic/screenshots/<viewport>.png"` (viewport
   screenshot, not `fullPage`, unless the user wants full pages).
3. `browser_evaluate` with `function` set to the full contents of `scripts/collector.js` and
   `filename: ".mimic/raw/<viewport>.json"` so the result goes to disk instead of your context.
   If the tool cannot save to a file, save the returned JSON yourself without reading it closely.

Then:

```bash
node <skill-dir>/scripts/mimic.mjs ingest .mimic/raw/desktop.json .mimic/raw/mobile.json --method playwright-mcp
```

Passing the collector source costs roughly 6–8k tokens per call; prefer Chrome DevTools MCP's
`sourcePath` when available.

## Chrome DevTools MCP

Tools: `new_page` / `navigate_page`, `resize_page` or `emulate` (`viewport: "1440x900x1"`),
`take_screenshot`, `evaluate_script`.

1. Open the URL, set the viewport.
2. `take_screenshot` with `filePath: ".mimic/screenshots/<viewport>.png"`.
3. `evaluate_script` with `sourcePath: "<skill-dir>/scripts/collector.js"` (no tokens spent on
   the source) and `filePath: ".mimic/raw/<viewport>.json"`.
4. For dark mode, `emulate` with `colorScheme: "dark"`, then save
   `.mimic/screenshots/desktop-dark.png` and `.mimic/raw/desktop-dark.json`.

```bash
node <skill-dir>/scripts/mimic.mjs ingest .mimic/raw/*.json --method chrome-devtools-mcp
```

## Other browser tools

Any tool that can evaluate a function in the page and save its JSON result works. Use
`--method other-browser`. Viewport names are derived from the captured width (390 → mobile,
768 → tablet, 1440 → desktop, otherwise `w<width>`).

## Limits of MCP capture

MCP browsers run in your normal browser profile or the server's, and evaluate the collector in the
page's own JavaScript world. Unlike the bundled runtime there is no isolated context or world, no
request-level network policy and no redirect check, so a hostile page could tamper with the
results. Prefer the bundled runtime for unfamiliar sites and tell the user which method was
used.

## Screenshot-only analysis

When no browser is available, ask for desktop and mobile screenshots (and dark mode if
relevant). For a quick colour estimate from PNG files, run `mimic.mjs screenshots <png…>` (see
[operations.md](operations.md)); it estimates colours only. For everything else, or for other
image formats:

1. Copy `assets/DESIGN.template.md` to `.mimic/DESIGN.md` (create `.mimic/` if needed).
2. Fill it from what you see. Every value is **observed** or **inferred** and approximate:
   colours estimated from pixels, sizes estimated relative to the screenshot width.
3. Optionally fill `assets/tokens.template.json` with estimated values, `status: "inferred"`
   and low confidence (≤ 0.4).
4. State clearly in Sources, Confidence & Limitations that no measurement was possible.
