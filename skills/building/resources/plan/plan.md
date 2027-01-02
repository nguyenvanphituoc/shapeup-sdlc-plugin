# Plan — the one planning artifact

| Contract | |
|---|---|
| Order | `plan` |
| Done when | `<spec>plan.md` exists, `K plan check --slug <slug>` exits 0 and `<run>/results/plan-plan.json` says `done` |

**Every pitch gets the whole plan.** A small one has few rows, never fewer tables. Draft and open the order (`K order draft --slug <slug>`, `K order open`), read, then
write `shapeup/<slug>/plan.md` from `resources/plan/templates/plan.tmpl.md` and nothing else.

## Read before you write

The pitch and its breadboard, `project-profile.md`, and the code the work touches: the files it will change, the
modules that call them, how they are tested, and where the entry point reaches them. Where the pitch leaves a
behaviour open and the code cannot answer, spike it in your own context or raise it as a question,
and record the answer under Risks.

**A choice fills what a requirement leaves open; it never makes the requirement narrower.** Read each choice back
against the requirement's own words and look for a way they happen where your answer does nothing: the same event a
second time, after a pause or a restart, from another way in. A case expecting that nothing happens there would pass
the very fault it describes. Plan the behaviour the words ask for; where you cannot, raise it as a
question, naming the way left out, before you write the case.

## Write the five tables

| Table | From | The rule |
|---|---|---|
| Requirements | the shaping document's `R` list, or the pitch's clauses | one atomic clause per `REQ-<n>`; ids are assigned once and never renumbered; the first cell is the id alone |
| Cases | the code you read | every requirement answers `happy`, `boundary`, `invalid`, `state` and `failure`, each with a check or `n/a: <reason>`. Ask of each input: missing, wrong type, empty, extreme, not a number. `given` names the actual values to try (the id, the character, the count), not the kind of value. A behaviour you have to choose is a Risks row, and a case as well |
| Flows | the breadboard's Places and affordances | every `U#` has a row, or is cut under Risks; work with no user surface says `n/a: <reason>` |
| Slices | the tables above | start with one slice holding every requirement. Add another only for work that shares no file with it and needs nothing it builds, so both build at once: work that has to wait for other work, or edits its files, is the same slice, except that later screen slices depend on the slice holding the first style file (below). Name files, never a glob; a requirement belongs to one slice; each names the call site that reaches it |
| Risks | the pitch's rabbit holes and no-gos, and your own open questions | every row has an answer or a recorded cut before the plan is done |

**A screen is drawn by a case.** Copy each place's `states`, `over it` (keyboard, toast, sheet, floating button) and `first`
(the one thing a person must see or do there) from the breadboard onto one of its Flows rows; where it has none, say them
yourself, and give a missing `first` a Risks row. A case that draws names what is on it in `shows` (`P1: empty, error +
toast`) and the file its check writes in `picture`. `n/a: <reason>` is only for what the project has no way to draw: where it
has snapshots or screenshots, add a slow check that takes one. That someone else looks later, or that the case's check reads a
model, is no reason. `plan check` refuses
a place no case draws, and a state or overlay neither drawn nor cut. A check that only reads source text draws nothing; a
Flows row that is no screen (a command, a signal) is answered by a case with `n/a: no screen`.

**The look is named, not invented.** In the frontmatter, `design_source` lists the files the look comes from: the tokens,
components or style guide; a project without them names its screen nearest to this one. `none: <what you looked for>` is for a
project with no screen at all, or work that draws none. A first screen then gets one file of named colours, spacings and type
sizes: put it in the `files` of the first slice with a screen, make the other screen slices depend on that one, and give it a
Risks row. `design_check` is the project's own command that refuses a raw value, where it has one: it runs with the round's
checks, so no case repeats it. A logo, icon, illustration or wording the project lacks is a Risks row starting
"placeholder:".

**Mark a slow check, surface and seed.** A check that builds an app, drives a simulator, emulator or browser farm, or takes more than about a
minute gets `round` in the `runs` cell, in every case that names it: it then runs once per round, after the slices are built,
and not at each attempt. Leave the cell empty otherwise. Optional columns `surface` and `seed` on `Cases` name which declared
surface and seed profile from `project-profile.md` the case uses (blank uses the profile's defaults; `none` skips seeding). Any
case targeting a surface marked `isolation: exclusive` (simulator, emulator, physical device) must set `runs: round` so parallel
slice builds never collide on one device. A slice needs at least one quick check, or nothing could turn it green while it is built: where the behaviour shows only on a device, add a quick case for the part that does not need one.

**Name a check that can fail.** It observes what `expect` says, on every surface the clause names. Before you point a case at a
test that exists, open it and see that it sets up the case's `given`; otherwise name a new test. The builder has to show each
quick check failing without the behaviour, so a check that cannot is found there and costs an attempt.

Never put a command the profile lists under `round_checks` in a case: those run once per round over the whole tree,
and `plan check` refuses the repeat. A check is a command that exits 0 when the case holds: a test file or a package script (`npm test`,
`node --test <file>`), never a `node -e` one-liner, which a headless session's permission prompt refuses. The plan
is committed: no run-trace path and no board id.

## Finish

`K plan check --slug <slug>` names every rule the plan breaks; fix the plan until it exits 0. Then answer the order
yourself: `<run>/results/plan-plan.json`, `{"schema_version": 1, "order_id": "<slug>/plan-plan", "worker": "<the order's>", "status": "done"}`.
