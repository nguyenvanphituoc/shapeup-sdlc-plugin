# Probing

How to collect evidence by kind of probe (`[cmd]`, `[ui]`, `[data]`, read off the case's `check`). Default to the
running app over reading source.

## Browser mode: prefer CLI over MCP
For `[ui]` criteria, drive the browser via the Playwright **CLI**, not the MCP server, by
default. The CLI saves accessibility snapshots as files on disk and the agent reads them
on demand; MCP streams the full accessibility tree into context every step. The CLI path
uses roughly 4x fewer tokens for the same work, and the Playwright team recommends it for
coding agents specifically. Use `payload.browser: mcp` only in a sandboxed environment where the
CLI's filesystem access isn't available.

Both paths read the browser's **accessibility tree**, not screenshots — structured
role/label/state per element, no vision model needed. That is what makes the verdict
localizable: a missing or dead element shows up as a tree node, then read the source to
pin file:line.

**Lazy preflight — run this check only when the spec actually contains a `[ui]` criterion,
at the moment you reach the first one.** Playwright is NOT an install-time prerequisite of the
harness; a run with no `[ui]` criteria must complete on a machine with no browser installed.

```
npx --no-install playwright --version || <missing>
```

If the CLI or the chromium binary is missing, FAIL the probe (not the whole run) with an
actionable message that names the criterion that needed it and the fix:

> `[ui]` criterion <case id> requires a browser to verify. Run `npx playwright install chromium`,
> then re-run the eval. (For MCP mode, also `claude plugin install playwright@claude-plugins-official`.)

Never auto-install a browser mid-eval, and never silently skip the criterion — a `[ui]` case
without a probe is a FAIL with reason "unverifiable: no browser", not a PASS.

```
The probe cycle per [ui] criterion:
  1. navigate to the screen under test
  2. snapshot the accessibility tree → save to evaluation/.evidence/<crit>.txt
  3. perform the action the criterion describes (click/type/submit)
  4. snapshot again; diff state; capture any console error
  5. record: element observed, state before/after, console output, and — if broken —
     the source file:line where the handler/wiring fails
```

## By probe type
- `cmd` — run the command the case's `check` names (`pnpm --filter <pkg> test`, `pnpm typecheck`,
  `curl` against a running endpoint, `migration up && migration down`). Capture stdout,
  stderr, exit code. Non-zero exit or failing assertion = evidence of FAIL. (Backs the `test`,
  `snapshot`, and `http` oracles.)
- `ui` — when `payload.surfaces` declares a `driver` for the case's `surface` (e.g. `maestro` on `simulator`, `npx playwright` on `browser`), drive that surface with the declared CLI driver instead of assuming Playwright. Otherwise use the Playwright CLI cycle above. Never run concurrent sessions on a surface marked `isolation: exclusive`.
- `data` — read `.shapeup/<slug>/seed-manifest.json` (when present) for baseline records, query storage after the action, and capture the actual row/state compared to what the criterion expects. Reset dirty state with `node "<kernel>" run seed --slug <slug> --profile <name> --fast` when needed.
- `static` — read the diff / changed files (for no-go and layering rows, secret scans,
  TDD companion-file checks, integration test setup inspection). Use sparingly; never
  substitute a code read for exercising behavior a case describes.

## Test files (`tdd-surface`)

Run the suite the cases name, and read each test file a case's check runs: it must assert what its case expects. A
test that passes whatever the code does is a FAIL of the case it stands for.

**Repeat a few of the builder's proofs** (each a check the builder saw fail without the behaviour, not a formal proof). For each slice take two or three from `payload.proofs`, the ones that would hurt
most if they were wrong (a `state`, `failure` or `boundary` case, one whose `red` line is vague), and any `none` whose
reason you doubt. On a copy kept under `<run>/evaluation/` (the one place you may write; the edit tool is refused anywhere else), take out what `removed` names and run the check: green is a FAIL of that
case, and then you repeat the slice's other proofs as well. Never do it in the project itself. When the copy takes minutes to
build, repeat one. A proof marked `at: call-site` says the check needs the product's own hook-up: repeat one whenever a
case's check builds its parts by hand, and take out the hook-up yourself where the builder gave `none`. List each you repeated in `proofs_repeated`, with `held: false` when the check stayed green. A proof you did not repeat is not evidence, and its case is graded as any other.

## Integration (`integration`)

Follow each slice's `entry_call_site` from the entry point to the slice's code, and drive each Flows row through the
affordance it names. Code nothing reaches is a FAIL, however well it is tested.
