# Surface guide — process (CLI, library, data pipeline)

Use this guide when `payload.surfaces` names `process` or `payload.app_url` is `null` with no UI surface.

## Reach

Invoke the built binary, package export, or pipeline entry point with one real command (not `--help` alone). Run inside an isolated temporary working directory so parallel or repeated checks never collide.

## Techniques by lens

- **Boundary overflow**: empty files, 0-byte input, huge input, Unicode/CRLF line endings, null bytes, special shell characters in paths, boundary integers (`-1`, `0`, `MAX_SAFE_INTEGER`).
- **Concurrency**: run two processes concurrently against the same output file, lock, or state store.
- **State interruption**: pass truncated/corrupted input files, read-only output directories, missing parent paths, or interrupt mid-write.
- **Cross-requirement journey**: pipe the output of one subcommand or function directly as input to another; run create → update → delete → recreate sequences against the same store.
- **No-go probing**: pass flags, paths (`../`), or inputs explicitly excluded by the plan's Risks table and confirm clean rejection.
- **Data residue**: inspect temporary files, lock files, caches, or store records left behind after deletion or failure, diffing against `.shapeup/<feature>/seed-manifest.json` (when present) or a fresh seed directory.

## Evidence capture (during clean repro)

Save artifacts directly inside `.shapeup/<feature>/qa/evidence/`:
- `cli-output`: exact command invocation, exit code, stdout, and stderr captured directly from the run.
- `db-diff`: before/after state file or output diff.
