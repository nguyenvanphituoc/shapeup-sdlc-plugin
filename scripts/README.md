# `scripts/` — install/upgrade-time tooling only

**Ownership rule:** runtime code lives in `kernel/` and `hooks/`. The repo-root `scripts/` tree is for
tooling that runs at **install or upgrade time only** — never anything a skill invokes or cites at
runtime, because the npm tarball ships only the `files` allowlist in `package.json` (no repo-root
`scripts/`), so such a path would dangle in an npm install.

What lives here, and why it stays:

| Path | Role | Why it is *not* a skill script |
|---|---|---|
| `install-harness.sh` | Published `curl` entry point — fresh install | install-time |
| `migrate.sh` | Published `curl` entry point — reinstalls the plugin | install-time |
| `shapeup-sdlc/lib/lib-harness.sh` | Source resolution, CLI selection, plugin install | sourced by both entry points |

All three paths are frozen — see [`FROZEN.md`](FROZEN.md). Maintainer-only release and dev tooling
lives in `tools/`; the `oracles/` probing grammar is product and lives at the repo root.

**Do not move runtime code here.** A shipped skill file may not cite a repo-only path, because it would dangle on an
npm install; the structural suite checks that direction.
