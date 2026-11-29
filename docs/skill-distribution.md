# Skill distribution and portability

## Strategy

- `src/` is the only implementation. `pnpm build:skill` (scripts/build-skill.ts) bundles
  `src/cli/bin.ts` with esbuild into `skills/mimic-design/scripts/mimic.mjs` (ESM, Node 22
  target, not minified so it can be audited) and turns `src/browser/collector.ts` into the
  standalone `scripts/collector.js` (one arrow function).
- The build fails if the bundle imports anything except Node built-ins and `playwright`.
- `playwright` is the only runtime dependency. It is pinned in
  `skills/mimic-design/scripts/package.json` with a lockfile (`npm ci` installs exactly that
  version with integrity hashes; `--ignore-scripts` disables install scripts). The same version is
  pinned in the root `package.json`, which a unit test enforces.
- At runtime `mimic.mjs` resolves Playwright next to itself first (`scripts/node_modules`, then
  parent directories), then from the working directory, otherwise it prints the setup commands.
- The generated files are committed, because the Skills CLI installs straight from the
  repository. CI rebuilds them and fails if the result differs.

## Automated verification

| Check                                                                                                                                                           | Where                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| SKILL.md front matter (name, description, compatibility, metadata), size budget, links resolve inside the skill, required files, version pins, bundle freshness | `pnpm check:skill`, `tests/unit/skill.test.ts`            |
| Bundle imports only built-ins + Playwright                                                                                                                      | `scripts/build-skill.ts`, `tests/e2e/portability.test.ts` |
| Skill copied outside the repo runs `doctor`, `analyze` and `validate` from an unrelated cwd                                                                     | `tests/e2e/portability.test.ts`                           |
| Runtime installs from its own lockfile and analyses a fixture                                                                                                   | CI step "Skill runtime" in `.github/workflows/ci.yml`     |

## Manual verification with the Skills CLI

Verified with `skills@1.9.1`, from a local clone and from GitHub
(`npx skills add Archon-/mimic-design --skill mimic-design -a claude-code`):

```bash
mkdir -p /tmp/mimic-check/project && cd /tmp/mimic-check/project
npx skills add /path/to/mimic-design --list                                   # finds 1 skill
npx skills add /path/to/mimic-design --skill mimic-design --agent claude-code -y
ls .claude/skills/mimic-design                                                # LICENSE SKILL.md assets references scripts

node .claude/skills/mimic-design/scripts/mimic.mjs doctor                     # prints setup commands
# run the two printed commands exactly as shown (npm ci … and playwright install chromium)
node .claude/skills/mimic-design/scripts/mimic.mjs doctor                     # "Ready"

# in another terminal, from the repo: PORT=4173 node scripts/serve-fixtures.ts
node .claude/skills/mimic-design/scripts/mimic.mjs analyze http://127.0.0.1:4173/basic/
node .claude/skills/mimic-design/scripts/mimic.mjs validate                   # 0 error(s)
```

Notes:

- The Skills CLI copies the whole skill directory (it skips `.git` and `metadata.json`).
  `scripts/node_modules` is git-ignored and therefore never distributed.
- Use the setup paths exactly as `doctor` prints them, because they are resolved real paths.
  npm 11 fails with `Missing: scripts@0.1.0 from lock file` when `--prefix` goes through a
  symlinked directory such as macOS `/var` (a link to `/private/var`).
- Only the Claude Code target has been checked so far. Codex and Cursor installs are still on
  the [task list](../TASKS.md).
