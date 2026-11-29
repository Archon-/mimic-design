# Security policy

Mimic Design loads the pages you point it at in a headless browser, so a hostile website is part
of its threat model. The protections it relies on (URL policy, policy proxy, isolated collector,
guarded file writes) are described in [PLANNING.md](PLANNING.md#7-security-model).

## Supported versions

| Version | Supported |
| ------- | --------- |
| 0.2.x   | ✅        |

Security fixes go into the latest version on `main`.

## Reporting a vulnerability

Please don't report vulnerabilities in public issues, pull requests or discussions. Use GitHub's
private reporting instead: open the [Security tab](https://github.com/Archon-/mimic-design/security)
and choose **Report a vulnerability**, or go straight to the
[advisory form](https://github.com/Archon-/mimic-design/security/advisories/new).

A useful report includes:

- the Mimic Design version (the first line of `mimic.mjs doctor`),
- a minimal page or command that reproduces the problem, ideally as a static HTML file,
- what you expected to happen and what happened instead,
- the impact as you see it.

Only test against sites and networks you own or are allowed to test.

## Scope

These are the kinds of problems we want to hear about:

- The browser reaching an address the URL policy should block (private, link-local or cloud
  metadata), whether through redirects, DNS rebinding or another route around the proxy.
- Page scripts changing the collector's measurements or reaching the Node.js process.
- Website content landing in artifacts or the CLI summary in a form that can steer an agent
  (prompt injection through token names, `DESIGN.md` or warnings).
- Page text, cookies, storage, form values or asset URLs leaking into artifacts.
- Files written outside the output folder, or user files overwritten without `--force`.
- Problems in the bundled runtime or its pinned dependencies that affect people who install the
  skill.

Out of scope:

- Sites that block Mimic, rate-limit it or return errors.
- The documented limits of the MCP browser fallback, which runs without isolation or a network
  policy (see [the fallback reference](skills/mimic-design/references/browser-fallbacks.md)).
- Vulnerabilities in third-party packages that don't affect Mimic. Please report those upstream.

## Disclosure

Once a fix is out, the advisory is published with credit to the reporter, unless you'd rather
stay anonymous.
