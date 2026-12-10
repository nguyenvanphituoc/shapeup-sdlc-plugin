# Plan: a run that does not wait

Status: implemented on 2026-12-10, against 8.0.0; not released. Of the checks under
"Done when", only the one for D1 and D2 has been met. The others need real runs.

Rule for this plan: no new step, no new artifact, no new gate. Builders are not merged.

## Before

```mermaid
flowchart LR
    P[Plan] --> B[Builders, one per slice] --> C[Round checks] --> R["Build, launch, every scenario, one by one"] --> E[Evaluator] --> H[Hunt] --> S[Sign-off]
    E -- FAIL --> B
```

## After

```mermaid
flowchart LR
    P[Plan] --> B[Builders, one per slice] --> C[Round checks] --> L[Build and launch] --> E[Evaluator] --> V{Verdict} --> H[Hunt] --> S[Sign-off]
    L --> R["Earlier scenarios, in the background"] --> V
    V -- FAIL --> B
```

## First: two defects that lose code

Both reproduced on throwaway repositories with the 8.0.0 kernel. A patch release of their own, whatever happens to
the rest.

| # | What happens | Trigger |
|---|---|---|
| D1 | A slice's first T0 trial restores its files from an **older run's** snapshot | the snapshot ref is named by slice id only; the trial crashes (a check prints over 1 MB or runs over 10 minutes) |
| D2 | Reverting a slice deletes later slices' edits in files they share | a red retry after a dependent slice edited the file |

## Three changes

| # | Change | What it touches | Why |
|---|---|---|---|
| 1 | Before the evaluator the loop only builds and launches. It starts the earlier features' scenarios in the background, dispatches the evaluator at once, and reads both before the Verdict gate. It does not re-run this feature's own scenarios: T0 just ran them and the evaluator runs them again | the building skill's instructions; no kernel code | the loop waited for every scenario before the evaluator, in every round: about 26 of 126 minutes, and 20 of 79 on a second run |
| 2 | Assumptions go into the discovery ledger with everything else, and a dependent build order points at the ledger | the loop's append step, the order template, the builder skill | 31 assumptions were not forwarded; builders read the ledger only because the loop happened to say so |
| 3 | Three sentences of instruction: a case row names concrete values; a Risks row that decides behaviour also has a case; a fix tests every way into the faulty state | the planning and builder texts | 5 of 7 defects evaluators failed fall under these, read after the fact |

Two rules come with change 1:

- Nothing rebuilds or edits the tree while the scenarios run. No fix is dispatched until both have come back.
- A red scenario is run again alone before it is believed. One still red is put to the gate agent: it can be stale.

## What to expect

On the reference pitch change 1 takes the wait from about 26 minutes to about 5: **around 16 percent** of the run,
estimated, not tried. Change 2 saves some re-reading, not measured. Not half.

If the scenarios still outlast the evaluator, running several at once is the next thing to try, only where each
brings its own database and ports.

Change 3 aims at the larger cost, a failed round at about 19 minutes; four of five runs failed round 1. How many
rounds it removes is unknown.

## Done when

| Change | Check |
|---|---|
| D1, D2 | the two reproductions are structural tests and pass |
| 1 | in a real run the evaluator starts within 2 minutes of the round checks, the scenario results are in the Verdict gate's reading, and no scenario fails that passes when run alone |
| 2 | a dependent order points at the ledger with nothing added by the loop |
| 3 | at least 3 of the next 5 runs pass round 1 |

## Risks

| Risk | Answer |
|---|---|
| The machine runs the evaluator and the scenarios together and tests turn flaky; one timing step has failed under load | a red one is run again alone |
| The two share a database or a port | the project says in its profile that they cannot run together, and the loop runs the scenarios after the evaluator |
| The scenarios' result is the loop's own record, which no gate verifies | as today; unchanged by this plan |
| The loop forgets to read the background result | it is named in what the Verdict gate reads |
| Longer plans cost more than the rounds they save | compare planning minutes with rounds over the five runs |

## Dropped

Merging builders (owner's decision). Adding the scenarios to the round checks (the evaluator would still wait for
them). A separate handoff file, a new profile key for scenarios and a new `plan check` rule (more machinery for
little time). Judge beside hunter, hunting before a fix, and partial re-grading (each breaks a guarantee).
