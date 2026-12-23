# Stop — decide when to stop (GATE H)

| Contract | |
|---|---|
| Phase | `8` |
| Order | `none` |
| Gate | `H` |
| Done when | `<run>/reports/hammer-census.json` exists and reads back |

The census is yours: you do it in this context — no sub-agent — and GATE L4 reads one file to know it was done. The bar is Shape Up's own: as the budget runs
out, cut perfectionist ambition by comparing the product to the **baseline** — what customers live with
today — **never to a hypothetical ideal**. "Better than the baseline" is good enough to ship; "not as good as
I imagined" is not a reason to keep building. You propose; the gate agent decides.

## When you do it

```
1. The loop ended well (a PASS, or a not-evaluated round) and QA is done — the normal stop.
2. The outer breaker tripped: `maxRounds` spent — slices may still be open.
3. A slice exhausted its `attemptBudget` without a green slice check — you recorded it as a proposal; it is judged here
   instead of blocking the round.
```

What the run knows is in its files: the QA report under `.shapeup/<slug>/qa/`, the proposals you recorded, the slices
with a green latest trial, and which breaker, if any, ended the run. Case 1 has no unresolved slices; cases 2 and 3 do,
and each becomes an explicit CUT or CARRY candidate below.

## Census

Gather every open item into one list before judging any of them. A partial view produces a wrong cut.

**Every claim cites the file it came from.** Derive, never remember:

| Claim | Read | Rule |
|---|---|---|
| "no slice owns X" / "X is slice Y's" | the `files` column of `<spec>plan.md`'s Slices | Ownership is what the plan says. A path no slice lists is an unowned seam; a listed file that is not on disk is owned but never written. |
| a requirement the run never showed working | `<spec>plan.md`'s Requirements and Cases, and the verdict's criteria | A requirement with no passing case is a census item carrying its source clause. One cut under Risks is an answer already given, not an item. |
| "slice S exhausted its attempts" | `<run>/t0/trials.jsonl` and `<run>/receipts/dispatch.jsonl` | Count the slice's attempts that have a dispatch receipt AND a result. A compiled order and a slice-check verdict are both writable by the slice being judged, so neither counts alone. |

Then collect, from the run's own records:

- Unresolved slices (breaker cases): every slice not green when the budget ran out, **carry candidates** with their last digested errors.
- QA findings: `.shapeup/<slug>/qa/` report when present — all `~` by default.
  One with a repro that breaks a requirement of the plan is marked `could go back`, while a round is left and none went back yet:
  the gate agent may answer `fix-findings` instead of cutting it.
- Discovered-ledger entries still open (`.shapeup/<slug>/discovery/ledger.md`, `[+]` / `~` unresolved).
- Requirements with no PASS evidence (above).

**Classify every item.** MUST-HAVE: the pitch's core problem is unsolved without it. NICE-TO-HAVE (`~`): improves
but does not block the core promise. **Default to NICE-TO-HAVE** unless the item traces directly to a pitch
boundary or a requirement's clause — a generous must-have list defeats the point of hammering.

```
⏸ GATE H0 — Census
Must-have (unresolved)  : [N] — [list, each with source: slice | QA | discovered | requirement]
Nice-to-have (~)        : [M]
Carry candidates        : [slices not green, or out of attempts]
```

## Baseline comparison

1. Resolve the baseline: `shapeup/<slug>/shaping/baseline.md` when the PO wrote one (no skill writes it for them).
   Absent → degrade honestly: read the pitch's problem statement as the implicit baseline and say
   "baseline not first-class — comparison is approximate" in the report. **Do not invent one.**
2. For each MUST-HAVE: "with this item cut or carried, is the shipped product still strictly better than the
   baseline for the pitch's core problem?"
   - YES → safe to cut or carry; it is a cut-list candidate anyway (the gate agent is still asked).
   - NO → this item blocks shipping as it stands and is **not hammer-cuttable**. It goes back as a new round (`fix-findings`,
     when it is a finding and a round is left), never as an edit nobody judges, or the run genuinely fails the appetite: say so, do not ship anyway.
3. NICE-TO-HAVE items never block; they are cut-list candidates by construction.

## Cut list and verdict

```
⏸ GATE H2 — Cut List & Verdict
Baseline      : [shapeup/<slug>/shaping/baseline.md | approximate — pitch problem statement]
Ship-blocking : [none | MUST-HAVE items that fail the comparison — NOT cuttable]
Proposed cuts : [N nice-to-have + N cuttable must-have, each: item — source — one-line why safe]
Carry-forward : [slices/items proposed for the next cycle's raw-idea list, debt-free]
Verdict       : [SHIP now | SHIP after fixing ship-blocking items | CANNOT SHIP — escalate to PO]
```

The gate agent confirms every cut ("approve all / list ids to keep / none"); you never override a kept item. Whatever
is not kept is carried to the discovery ledger as a raw idea — debt-free, never silently dropped, never
silently promoted back into scope. A ship-blocking item the PO overrides is logged as a known gap in the ship
report, never hidden.

## The census file — what the step is done on

Write the census as data (shape `HammerCensus` in the kernel's domain registry), beside the
human-readable report, to `.shapeup/<slug>/reports/hammer-census.json`:

```json
{ "schema_version": 1, "verdict": "ship-now | ship-after-fixes | cannot-ship",
  "cut_list": ["…"], "ship_blocking": ["…"], "breaker": "outer | inner | null", "baseline": "<path or null>" }
```

`ship_blocking` is non-empty exactly when the verdict is `cannot-ship`. **GATE L4's resolver reads this file —
and nothing else — before it lets any answer say `ship`:** a census that lives only in your printed blocks
cannot be read by a gate. Still a proposal: the file grants nothing.

Read it back before you cross GATE H: readable JSON, a verdict from the three, a `cut_list` array, and `ship_blocking`
non-empty exactly when the verdict is `cannot-ship`. A census that fails that read is yours to fix now; do not cross the gate over it.

The ship report, written after GATE H and before GATE L4, has its own file: `resources/ship/report.md`.

## What never changes

| Rule | Why |
|---|---|
| Compare to the baseline, never to a perfect ideal | the actual trade-off algorithm of the stop step |
| Default classification is NICE-TO-HAVE | a generous must-have list defeats the point |
| A MUST-HAVE that fails the comparison is never cut silently | the one case where the census refuses to make the run look shippable |
| Cuts are proposals; the gate agent confirms every one | the census never overrides the human at the ship gate |
| Every ownership, exhaustion and requirement claim cites its file | derived from the contracts and the receipts, never from what the report remembers |
| You never deploy, or ship | the run closes only after GATE L4 is crossed — `order close --status shipped` refuses without this run's `ship` row; the judge, the doer and the census stay separate acts |
| Guidance never decides a gate | a knowledge-base rule may add a question to the H block, never an answer; there is no `stop` knowledge-base file — the census's claims come from files |
