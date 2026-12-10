# Plan — the one planning artifact

| Contract | |
|---|---|
| Phase | `1` |
| Order | `plan` · `plan` |
| Gate | `L1` |
| Done when | `<spec>plan.md` exists, `K plan check --slug <slug>` exits 0 and `<run>/results/plan-plan.json` names it |

**Every pitch gets the whole plan.** A small one has few rows, never fewer tables. Open the `plan` order, read, then
write `shapeup/<slug>/plan.md` from `resources/plan/templates/plan.tmpl.md` and nothing else.

## Read before you write

The pitch and its breadboard, `project-profile.md`, and the code the work touches: the files it will change, the
modules that call them, how they are tested, and where the entry point reaches them. Where the pitch leaves a
behaviour open and the code cannot answer, spike it in your own context or put it to the gate agent as a question,
and record the answer under Risks.

## Write the five tables

| Table | From | The rule |
|---|---|---|
| Requirements | the shaping document's `R` list, or the pitch's clauses | one atomic clause per `REQ-<n>`; ids are assigned once and never renumbered; the first cell is the id alone |
| Cases | the code you read | every requirement answers `happy`, `boundary`, `invalid`, `state` and `failure`, each with a check or `n/a: <reason>`. Ask of each input: missing, wrong type, empty, extreme, not a number. `given` names the actual values to try (the id, the character, the count), not the kind of value. A behaviour you have to choose is a Risks row, and a case as well |
| Flows | the breadboard's Places and affordances | every `U#` has a row, or is cut under Risks; work with no user surface says `n/a: <reason>` |
| Slices | the tables above | one call chain per slice (what a user can do, not a layer); name files, never a glob; a requirement belongs to one slice; two slices share a file only when one depends on the other; each names the call site that reaches it |
| Risks | the pitch's rabbit holes and no-gos, and your own open questions | every row has an answer or a recorded cut before the plan is done |

Never put a command the profile lists under `round_checks` in a case: those run once per round over the whole tree,
and `plan check` refuses the repeat. A check is a command that exits 0 when the case holds: a test file or a package script (`npm test`,
`node --test <file>`), never a `node -e` one-liner, which a headless session's permission prompt refuses. The plan
is committed: no run-trace path and no board id.

## Finish

`K plan check --slug <slug>` names every rule the plan breaks; fix the plan until it exits 0. Write the result,
then cross GATE L1 with `K gate --resolve L1 --auto --slug <slug>`: it proceeds over a clean plan with no open risk
and exits 4 otherwise, and only then is the gate put to the gate agent (`resources/gates.md`).
