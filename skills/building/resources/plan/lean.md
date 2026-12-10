# Plan — the lean plan (the default run)

| Contract | |
|---|---|
| Phase | `16` |
| Order | `plan` · `lean` |
| Gate | `L1b` |
| Done when | `<spec>plan.md` exists, `K lean check` passes and `<run>/results/plan-lean.json` names it |

**One file instead of five.** Read the pitch and enough code to know which files the work touches, then write
`shapeup/<slug>/plan.md` and nothing else. It is a scope contract, so T0 and the write fence read it as they read
any contract, plus a table of requirements:

```markdown
---
scope_id: plan
allowed_file_substrate: [parse.mjs, parse.test.mjs]
e2e_verification_fixtures: [node --test parse.test.mjs]
use_cases: []            # optional: names, never task ids
unresolved_risks: []     # a risk you cannot answer from the code: it earns an Orient pass
parallel: false          # true only when two independent parts must build at once
---
## Requirements
| req | check |
|---|---|
| REQ-1 | node --test parse.test.mjs |
```

Rules: the first cell of a requirement row is only its id (`REQ-<n>`), and the clause goes in a list under the table (the Round Close gate reads the id, and `K lean check` refuses a row that holds the clause); one atomic clause per `REQ-<n>`; every row carries a command that exits 0 when the clause holds (a row
with `—` cannot be proven, and the census hears of it); every fixture exits 0 when the work is right. Write a check as a test file or a package script (`npm test`, `node --test <file>`), never a `node -e` one-liner: a headless session's permission prompt refuses an inline script, and a check nobody can run is a requirement nobody proved. No task id
and no run-trace path: the file is committed.

Name the files, not a glob: a glob hides how many files the work touches, and the signals count what the plan names and what the diff changed. Then `K lean check --slug <slug>`, and `K lean signals --slug <slug>`: it lists the heavier steps this plan
has earned, each with its evidence. Anything it lists is added by running that step's activity (the phase table's
rows 1–6) before the build; an empty list means build now. Cross GATE L1a, L1a.5 and L1b
with `K lean gate --gate <id> --slug <slug>`: it answers mechanically (`source: mechanical`) or exits 4, and only
then is the gate put to the gate agent (`resources/gates.md`). `--full` at launch sends every gate there.

`resources/plan/templates/plan.tmpl.md` is the five-table form of this file that `K plan check` reads; this lean form stays in use until the workflow switches to it.
