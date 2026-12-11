# Rounds — what a round is, and why the loop stops where it does

The phase table in `SKILL.md` is the procedure; this file is the rationale behind the shape of a round, so a PO question
about one can be answered from it. If a file on disk disagrees with it, report the disagreement and stop.

## Cheap checks

The check is the part with value, so it must be cheap. Before the first order, `K run setup --slug <slug>` runs the profile's `setup_probe`
once: a failure is a refusal of the run, not something an executor finds out by waiting. When the profile has `serve_cmd`, run `K run warm --slug <slug>`
once per round (it returns when `ready_probe` exits 0) and `K run warm --stop --slug <slug>` after the evaluation; the executor, T0 and the evaluator
share that one app. An executor checks what it is changing with the narrowest command, then runs `verify t0 <plan> --slice <id> --round <R> --attempt <A> --no-ratchet` once before it returns;
it never polls with `until … sleep`. T0 runs a red fixture a second time: green on the rerun is `flaky` (it passes, and the ship report names it).

**Whole-tree checks run once a round.** Lint, typecheck and the full suite are the profile's `round_checks`; `K run checks`
runs them after the slices are built and before Round Close. A slice's own checks stay narrow. Red is treated like a
red build: skip the evaluation, put the Verdict gate to the gate agent, and the next round's `fix` orders carry the
failing output as `payload.bugs`. No mechanical gate passes over a red or stale record.

## A round

A round is plan, build, test: one build phase followed by exactly one evaluation. The feature is done when an evaluation
returns PASS. A failed round feeds the plan before it feeds the builder, so the next judge grades what went wrong as a
case and does not rely on somebody remembering it.

| | round 1 | round r > 1 |
|---|---|---|
| Plan | written, then Plan Review | the cases the last round showed were missing; no second review |
| Input | every slice of the plan | the bugs the last verdict filed, plus every criterion it graded FAIL |
| Builds | every slice, released as its dependencies settle | only the slices those bugs and criteria are addressed to |
| Passing areas | n/a | never touched |

**Evaluation fires once per round.** It is never called per slice, inside the build, or over a partly built round. Before you
dispatch it, build and launch the feature yourself with the run command collected at intake: a feature that does not build or
launch has nothing for a judge to grade, and the failing step is what round r + 1 fixes — skip the evaluation and go to the next
round with that failure as the bug. Write each step's command, exit code and output tail to `.shapeup/<slug>/build/r<R>.md`: the evaluate order names it, and a `[ui]` row is graded on an app that note says launched.

**Earlier features' end-to-end scenarios run beside the judge, not before it.** Where the profile names them, start them in
the background once the build and launch are green, and dispatch the evaluator at once: waiting for them first adds their
whole duration to every round. This feature's own scenarios are not among them — T0 just ran them and the judge runs them
again. While they run, nothing rebuilds or edits the tree, and no fix is dispatched until both have come back. Before the
Verdict gate, append each one's command, exit code and output tail to the build note; run a red one again alone, and put
one that is still red to the gate agent as a question, since an old scenario can be stale rather than broken. Where the
profile says they cannot run beside the evaluation (a shared database or port), or the host has no background commands, run
them after the evaluator returns.

**Regression rule (r > 1).** A fix changes code, and a fix can break what passed, so the evaluator grades every runnable
case again each round; only the failed slices are rebuilt.

**QA** runs once, after the first PASS and never after a FAIL: a build that has not passed conformance is not
worth edge-hunting. It discovers; it has no verdict and no score. Its findings stay `~` and carry over as raw
ideas for the next cycle. The census at GATE H weighs them against the baseline; nothing in the loop turns a hunt finding
back into a build round, so a finding the PO wants fixed now is a decision to stop the run and shape that fix.

**`--no-eval`** skips the evaluator: GATE L3 is answered `pass` with no judge dispatched and the kernel records the
verdict as `not-evaluated`; a plain note says nothing was verified beyond each worker's own evidence checks. It is never upgraded to a pass,
and the ship report says so in its first line.

## The attempt loop, per scope

Each attempt is scored against the last kept one, and the tree moves forward only when the score strictly
improves. `verify t0` makes that decision and acts on the tree itself; its caller reads the decision.

| `status` | Meaning | Tree |
|---|---|---|
| `kept` | strictly better, **including red-but-improved** (2/5 fixtures → 4/5 — the whole point of the ratchet). A tie on a GREEN score keeps too: a spec-conformance fix cannot raise a score already at full marks, and reverting it would discard the work a fix round exists to do | snapshotted; green ends the scope's loop, red loops and the next attempt builds ON this one |
| `reverted` | not better (a tie on a RED score is not) | restored from the last kept snapshot this run took, except the files another slice has worked on since (`left_unreverted`) |
| `rebased` | the baseline was reset; not a verdict, not a failure | kept |
| `crash` | a fixture command failed to spawn or timed out — fix the fixture, not the code | restored |

**The exit code is not the branch selector.** `verify t0` exits 0 on green and 1 on red, so a `kept`
red-but-improved attempt, the exact case the ratchet exists for, exits 1. Read `status` from the JSON, never
`$?`, and never chain the call under `set -e` or `&&`. On any red, the digested errors fold into the next
attempt's order; no separate dispatch is needed.

## Why two breakers

```
OUTER    maxRounds (launch record)    — the six-week-timebox analogue; one per round, however many scopes
INNER    attemptBudget (per scope)    — one per T0 attempt; hitting the cap without a green trips THAT scope
                                        only, queued as a proposal for GATE H, never a hard stop
```

Both count *events*, not time. A run killed from *outside* ships nothing, not even the scopes already green; a breaker that
trips from the inside routes to GATE H, where the census compares the shippable subset against the baseline and ships what
works. Same budget, different ending.

Nesting is deliberate: a struggling scope must not freeze the others, so only running out of *rounds* stops the
whole run. A scope that trips its inner breaker is still judged at GATE H like any cut candidate — never silently dropped,
never allowed to block scopes that are working. A dispatch is real only when its receipt attests it, and the receipt
is in `<run>/receipts/dispatch.jsonl`: a compiled order and a T0 verdict are both writable by the scope being judged.

## What a worker cannot do

A worker has no port for "I cannot decide this": a WorkResult carries no escalation field. A phase that cannot finish leaves
no artifact, and you stop the run at that phase, naming it. A worker that left its artifacts and no WorkResult is dispatched
again once, told its artifacts stand, and a result that fails the envelope check goes back once with the reason. Read the
phase's result to find what it could not complete and resolve it yourself — amend the plan, widen the slice, put
the ambiguity to the gate agent as a question — then dispatch again; only the unfinished work is dispatched.
