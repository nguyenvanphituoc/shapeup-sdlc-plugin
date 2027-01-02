# Surface guide — browser

Use this guide when `payload.surfaces` names `browser` or `payload.app_url` points to a web application.

## Reach

Drive the app with the declared CLI `driver` (for example `npx playwright`) or send one real HTTP request to `payload.app_url`. A bare port ping proves nothing: assert an actual screen or endpoint response.

## Techniques by lens

- **Boundary overflow**: paste 10 KB strings, multi-codepoint emoji, right-to-left Unicode, leading/trailing whitespace, 0-byte or limit+1 files, and send missing vs `null` vs `""` fields directly to the endpoint.
- **Concurrency**: drive two isolated browser contexts sharing one session against the same mutation form and submit concurrently; fire rapid double-clicks on mutation buttons and capture network logs for duplicate POSTs.
- **State interruption**: trigger Back/Forward after submitting a multi-step flow; reload mid-request; toggle offline mode during save; delete the session cookie mid-form and submit.
- **Cross-requirement journey**: chain create → edit → delete → recreate with the same identifier; feed maximum-length output of one flow into the next.
- **No-go probing**: open restricted URLs unauthenticated or as a lower-privilege account; replay a captured mutation request without auth cookies; unhide or enable disabled controls and verify server-side rejection; test path traversal on export endpoints.
- **Data residue**: revisit a deleted entity URL, log out and back in checking storage (`localStorage`, cookies, caches), and re-fetch a previously generated export URL after deleting the source record.

## Evidence capture (during clean repro)

Save artifacts directly inside `.shapeup/<feature>/qa/evidence/` while running the clean repro:
- `screenshot`: real PNG/JPEG/WebP capture of the broken screen.
- `http-trace`: captured request/response status codes and bodies (including concurrent duplicate responses).
- `ui-tree`: accessibility tree snapshot before and after dismissing overlays.
