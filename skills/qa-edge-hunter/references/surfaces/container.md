# Surface guide — container

Use this guide when `payload.surfaces` names `container` (for example services started with Docker Compose).

## Reach

Verify the container stack answers via `payload.ready_probe` or one real request to `payload.app_url` (or `driver` command inside the container). If the stack is not yet running, use `payload.serve_cmd` or `node "<kernel>" run warm --slug <feature>`.

## Techniques by lens

- **Boundary overflow**: send malformed JSON, oversized payloads, missing vs `null` vs `""` fields, extreme numeric boundaries, and unexpected Content-Type headers directly to service endpoints.
- **Concurrency**: fire parallel HTTP requests (for example two simultaneous checkout or update mutations) against the same aggregate and compare both responses and resulting storage rows.
- **State interruption**: abort a request mid-stream; replay an idempotency key with a modified body; test partial failures across dependent containers.
- **Cross-requirement journey**: chain API lifecycle operations (create → patch → delete → recreate) and pass edge outputs of one endpoint as inputs to another.
- **No-go probing**: call excluded or admin endpoints directly without auth, with downgraded tokens, or with path traversal parameters.
- **Data residue**: query the container's database or storage after deletion and compare against `.shapeup/<feature>/seed-manifest.json` to confirm no orphaned rows or cached exports remain.

## Evidence capture (during clean repro)

Save artifacts directly inside `.shapeup/<feature>/qa/evidence/`:
- `http-trace`: raw request parameters, status codes, headers, and response bodies (ideal for concurrency and auth-bypass findings).
- `db-diff`: before/after storage query output proving corruption, duplicates, or leftover records.
- `cli-output`: container log excerpt or command output with exit code.
