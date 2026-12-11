# Plan: a run that does not wait

Status: implemented on 2026-12-10, against 8.0.0; not released. A later change the same day, **one slice by default**
(last section), reverses the rule that builders are not merged. Of the checks under "Done when", the one for D1 and D2
is met by tests; the others still need more real runs.

Rule for this plan: no new step, no new artifact, no new gate.

## Before

```mermaid
flowchart LR
    P[Plan] --> B[Builders, one per slice] --> C[Round checks] --> R["Build, launch, every scenario, one by one"] --> E[Evaluator] --> H[Hunt] --> S[Sign-off]
    E -- FAIL --> B
```

## After

```mermaid
flowchart LR
    P[Plan] --> B["One builder (more only for independent slices)"] --> C[Round checks] --> L[Build and launch] --> E[Evaluator] --> V{Verdict} --> H[Hunt] --> S[Sign-off]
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

Merging builders (dropped at first on the owner's decision, taken up below). Adding the scenarios to the round checks (the evaluator would still wait for
them). A separate handoff file, a new profile key for scenarios and a new `plan check` rule (more machinery for
little time). Judge beside hunter, hunting before a fix, and partial re-grading (each breaks a guarantee).

## Later: one slice by default

The plans of the trial runs chained their slices, each depending on the one before and sharing files with it. A chain
builds nothing at the same time, and every link reads the code and checks it again.

Before:

```mermaid
flowchart LR
    P[Plan] --> S1[Builder S1] --> S2[Builder S2] --> S3[Builder S3] --> S4[Builder S4] --> C[Round checks]
```

After:

```mermaid
flowchart LR
    P[Plan] --> S1["One builder, every requirement"] --> C[Round checks]
    P -. "only work that shares no file and needs nothing from S1" .-> S2[Second builder, at the same time] --> C
```

The change is instruction only: the planning text, and the texts that describe slicing. `plan check` does not
enforce it.

### Measured

One pitch, Sonnet 5.5 at medium effort, 2026-12-10, one run of each. The one-slice run was stopped and resumed twice.
The plain session was handed an earlier plan whose 55 cases are also what the grading used, which favours it.

| | Four chained slices | One slice | Plain session, no harness |
|---|---|---|---|
| Whole run | 74 min, 41.7M tokens | about 51 min, 24M tokens | about 59 min, 22.6M tokens |
| Build | about 35 min | about 20 min | |
| Independent grade, 55 cases | 48 pass, 4 fail, 3 other choice | 48 pass, 1 fail, 6 other choice | 54 pass |
| Of 10 known defects, still present | 10 | 7 | 6 |

The difference between the two harness runs is not all the slicing: the planning and hunting rules also changed
between them. One run each is not a rate.

### What it costs

- **No partial ship.** A round with no green slice cannot cross Round Close, so one check that stays red past the
  attempt budget ships nothing.
- **Findings are still cut.** The hunt found three of the seven defects that shipped. Nothing here changes that.
- **Plan size still varies.** The same pitch was planned with 46 to 74 cases, and the builder proves each one.

## Later still: one cycle of plan, build, test

A failed round fed the builder directly, so what failed lived in a bug list and a decision log. Now it feeds the plan
first: a behaviour no case names becomes one, and the next judge grades it. The hunt stays outside the cycle.

```mermaid
flowchart LR
    P[Plan] --> B[Build] --> T[Test] --> V{Verdict}
    V -- "FAIL: feedback" --> P
    V -- PASS --> H[Hunt, once] --> S[Sign-off]
```

Instructions, plus one kernel change: a slice that owns a case the last verdict did not grade is offered again by
`plan next`, even when the round was looped over a PASS. No real run has gone through a second round this way yet.
