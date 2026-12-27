# 4. Functional design

> Part of the [design document](README.md).

## 4.1 — The skills

`shapeup` (shaping, before a run), `building` (the loop), `task-executor`, `spec-evaluator`, `qa-edge-hunter` and
`gate-agent`.

## 4.2 — The plan

One committed file per feature, `shapeup/<slug>/plan.md`, in five tables.

| Table | Holds |
|---|---|
| Requirements | one atomic clause per `REQ-<n>` |
| Cases | for each requirement: happy, boundary, invalid, state and failure, each with a command that proves it or `n/a: <reason>` |
| Flows | what the user touches, from the breadboard's affordances, and what it calls; for each place, its states, what can lie over it and what must be seen first |
| Slices | the requirements and files of each unit of build, its dependencies, and the call site that reaches it |
| Risks | each with an answer or a recorded cut |

The frontmatter names the entry point; with screens, `design_source` (the files their look comes from) and, where the project has
one, `design_check` (the command that refuses a raw value, run with the round's checks).

`plan check` refuses a requirement that leaves a kind unanswered or has no runnable check, a requirement in no slice or
in two, a glob in place of files, two independent slices sharing a file, a dependency cycle, a breadboard affordance
with no flow and no cut, a place no case draws, a state or overlay of a place neither drawn nor cut, and a line naming something that resolves on one machine only.

## 4.3 — The build round

The plan is one slice unless part of the work shares no file with the rest and needs nothing it builds. A slice that
only waits for another costs a second reading of the code and a second check, and saves no time.

For each slice, in dependency order and at once where independent: write the order (its substrate is the slice's
files), open it (refused if it reaches outside the slice or a dependency is not green), dispatch the builder, then
run the slice check: the quick checks of the slice's requirements run, the score is compared with the last kept attempt, and
the tree moves forward only when it improves. Before that, `plan proofs` asks for the quick cases whose check the builder has not
shown failing without the behaviour, for the slice's call site until one check has failed with the hook-up taken out there, and for the quick cases whose picture the builder has not opened and found sound; the result goes back once for them, and the evaluator repeats a few of the proofs. A red check is run once more; green the second time is `flaky`.

The project's whole-tree commands (`round_checks`) then run once, not once per slice, and after them the slow checks the plan
marks `runs: round`. The evaluator reads those results while the code is unchanged. A red slow check goes back to the slices whose cases name it.

When every slice is green or out of attempts, the round closes and the evaluator grades the cases once. It opens the picture each case names, and a pass that leaves one unlisted is not
recorded. `plan trace`
reads the verdict back through case, requirement and slice, so the next round fixes the slices that failed. Before it does, each behaviour that
failed and has no case yet is added to the plan as one, which also puts its slice back in the build; Plan Review is not
repeated. The hunt stays outside this loop:
it runs once, after the first PASS, and its findings go to the census. At the Cut-List Review the gate agent may send back, once per
run, a finding that has a repro and breaks a requirement: it becomes a case and one more round builds and judges it.

## 4.4 — The circuit breakers

`round_budget` ends the run; `attempt_budget` ends one slice. Neither stops the run from outside: both route to the
census, which ships what is green and names what is not. With one slice there is no partial ship: a round with no
green slice cannot cross Round Close.

## 4.5 — Gates

Each gate is put to the kernel first (`gate --auto`): it answers `mechanical` when the evidence on disk is enough and
nothing contests it. Otherwise the gate agent answers, and its entry goes to the decision log.

| Gate | The kernel answers when | Otherwise |
|---|---|---|
| Intake & Config | never | gate agent |
| Plan Review | the plan check is clean and no risk is open | gate agent |
| Round Close | every slice is built and witnessed for this round, and every quick check was shown to be able to fail | gate agent; refused outright with none green |
| Verdict | a verdict is on disk; a pass also grades every runnable case and fails none | gate agent |
| QA Edge Hunt | the last verdict passed (skip under `--no-qa`) | gate agent |
| Cut-List Review | the last verdict passed, the census exists, no finding, every slice done | gate agent |
| Ship Sign-off | the last verdict passed, the census cleared, the hunt was paid, no worker ran below the model floor | gate agent |
| Retro Ownership | no attempt was spent | gate agent |
