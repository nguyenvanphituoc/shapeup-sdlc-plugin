# Rounds — what a round is, and why the loop stops where it does

`K run next` gives the procedure; this file is the rationale behind the shape of a round, so a question about one can
be answered from it.

## Cheap checks

The check is the part with value, so it must be cheap. Before the first order, `K run setup --slug <slug>` validates the profile and runs `setup_probe` and the default seed
once: a failure is a refusal of the run, not something an executor finds out by waiting. When the profile has `serve_cmd` or `## Surfaces`, `K run checks` runs static `round_checks` first (stopping immediately if red), then warms the surface (`K run warm`) and seeds once per distinct seed group (`K run seed`) before running slow checks; keep the surface warm through evaluation and the hunt, stopping with `K run warm --stop --slug <slug>` after the hunt or on a failed round (closing the run also stops it). An executor checks what it is changing with the narrowest command and leaves the slice check to the loop, which runs it once per attempt;
it never polls with `until … sleep`. The slice check runs a red command a second time: green on the rerun is `flaky` (it passes, and the ship report names it).

**Every check has one place where it counts.** Run by the builder, the loop and the judge in turn, a check that builds an app
or drives a device costs its minutes three times over the same code.

| Check | Runs | Read by |
|---|---|---|
| quick: a case with `runs` empty | in the slice check, at every attempt | the judge runs it again |
| slow: a case with `runs: round` | in `K run checks`, once per round | the judge reads the record while `K run checks --round R --read` says it holds, and runs it itself otherwise |
| whole tree: the profile's `round_checks` | in `K run checks`, first; a red one skips the slow checks | whoever closes the round |

`--read` runs nothing: it says whether the results were recorded by this run, all green, and over the code that is on disk
now. A builder whose slice is itself the slow script still runs it while writing it. A red slow check goes back to the slices whose cases name it.

**A green check counts only if it could have been red.** The builder sees each quick check fail once, without the behaviour, and
says how in its result's `proofs`; once per slice it also does so with the hook-up taken out at the call site, because a
check on a stand-in can fail and still prove nothing about the product. `K plan proofs` lists what is missing; the judge repeats a few on a copy. Slow
checks are left out: proving one costs what running it once a round saves. A quick case with a `picture` also owes an entry
in `seen[]`: the builder opened the file and found nothing wrong on it.

**Whole-tree checks run once a round.** Lint, typecheck and the full suite are the profile's `round_checks`; `K run checks`
runs them after the slices are built and before the round closes. A command of ten minutes or more is stopped there: split it. A slice's own checks stay narrow. Red is treated like a
red build: skip the evaluation, let the round's verdict be answered without one, and the next round's `fix` orders carry the
failing output as `payload.bugs`. No mechanical gate passes over a red or stale record.

## A round

A round is plan, build, test: one build phase followed by at most one evaluation (none when the round is red or `--no-eval`). The feature is done when an evaluation
returns PASS. A failed round feeds the plan before it feeds the builder, so the next judge grades what went wrong as a
case and does not rely on somebody remembering it.

| | round 1 | round r > 1 |
|---|---|---|
| Plan | written, then reviewed | the cases the last round showed were missing; no second review |
| Input | every slice of the plan | the bugs the last verdict filed, plus every criterion it graded FAIL |
| Builds | every slice, released as its dependencies settle | the slices those bugs and criteria are addressed to, less the green ones the feedback note leaves alone |
| Passing areas | n/a | never touched |

**Evaluation fires once per round.** It is never called per slice, inside the build, or over a partly built round, and
not over a feature that does not build or launch: `resources/build/launch.md` finds that out first.

**Regression rule (r > 1).** A fix changes code, and a fix can break what passed, so the evaluator grades every runnable
case again each round (a slow one by its record, which is new in each round); only the failed slices are rebuilt.

**QA** runs once, after the first PASS and never after a FAIL: a build that has not passed conformance is not
worth edge-hunting. It discovers; it has no verdict and no score. Its findings stay `~`, and the census weighs them
against the baseline. **Once per run the answer to the census may be `fix-findings`**: a finding with a repro that breaks a
requirement of the plan becomes a case, and a new round builds, checks and judges it like any other. It is never fixed in
the round that passed: that would ship code nobody judged, and the sign-off refuses it. The hunt does not run a second
time. The kernel refuses the answer when it was given before, when no round is left, or when no finding has both a repro
and a requirement; the finding is then a cut, and everything not sent back is a raw idea for the next cycle.

**`--no-eval`** skips the evaluator: the round is answered `pass` with no judge dispatched and the kernel records the
verdict as `not-evaluated`; a plain note says nothing was verified beyond the checks the build itself ran. It is never upgraded to a pass,
and the ship report says so in its first line.

## The attempt loop, per scope

Each attempt is scored against the last kept one, and the tree moves forward only when the score strictly
improves, or ties at full marks (the table below). `verify slice` makes that decision and acts on the tree itself; its caller reads the decision.

| `status` | Meaning | Tree |
|---|---|---|
| `kept` | strictly better, **including red-but-improved** (2/5 fixtures → 4/5 — the whole point of the ratchet). A tie on a GREEN score keeps too: a spec-conformance fix cannot raise a score already at full marks, and reverting it would discard the work a fix round exists to do | snapshotted; green ends the slice's loop, red loops and the next attempt builds ON this one |
| `reverted` | not better (a tie on a RED score is not) | restored from the last kept snapshot this run took, except the files another slice has worked on since (`left_unreverted`) |
| `rebased` | the score to beat was reset; not a verdict, not a failure | kept |
| `crash` | a fixture command failed to spawn or timed out — fix the fixture, not the code | restored |

**The exit code is not the branch selector.** `verify slice` exits 0 on green and 1 on red, so a `kept`
red-but-improved attempt, the exact case the ratchet exists for, exits 1. Read `status` from the JSON, never
`$?`, and never chain the call under `set -e` or `&&`. On any red, the digested errors fold into the next
attempt's order; no separate dispatch is needed.

## Why two breakers

```
OUTER    maxRounds (launch record)    — the six-week-timebox analogue; one per round, however many slices
INNER    attemptBudget (per slice)    — one per build attempt; hitting the cap without a green trips THAT slice
                                        only, left for the census, never a hard stop
```

Both count *events*, not time. A run killed from *outside* ships nothing, not even the slices already green; a breaker that
trips from the inside routes to the census, which compares the shippable subset against the baseline and ships what
works. Same budget, different ending.

Nesting is deliberate: a struggling slice must not freeze the others, so only running out of *rounds* stops the
whole run. A slice that trips its inner breaker is still judged in the census like any cut candidate — never silently dropped,
never allowed to block slices that are working. A dispatch is real only when its receipt attests it, and the receipt
is in `<run>/receipts/dispatch.jsonl`: a compiled order and a slice-check verdict are both writable by the slice being judged.

## What a worker cannot do

A worker that cannot decide something returns `status: "escalated"` with the question as the first entry of `deviations`, and its
slice is held until the question is answered. A worker that left its artifacts and no WorkResult is dispatched again once, told
its artifacts stand, and a result that fails the envelope check goes back once with the reason.
