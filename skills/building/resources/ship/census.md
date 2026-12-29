# Census — what ships, what is cut, what is carried

| Contract | |
|---|---|
| Order | `none` |
| Done when | `<run>/reports/hammer-census.json` exists and reads back |

You do the census in this context, with no sub-agent, and it ends in one file. The bar is Shape Up's own: as the budget runs
out, cut perfectionist ambition by comparing the product to the **baseline** — what customers live with
today — **never to a hypothetical ideal**. "Better than the baseline" is good enough to ship; "not as good as
I imagined" is not a reason to keep building. You propose; you decide nothing.

## When you do it

```
1. The work ended well (a PASS, or a not-evaluated round) and QA is done — the normal stop.
2. The outer breaker tripped: `maxRounds` spent — slices may still be open.
3. A slice exhausted its `attemptBudget` without a green slice check: it is judged here instead of blocking
   the round.
```

What the run knows is in its files: the QA report under `.shapeup/<slug>/qa/`, the slices with a green latest
trial, and which breaker, if any, ended the run. The first has no unresolved slices; the second and third do,
and each becomes an explicit CUT or CARRY candidate below.

## Census

Gather every open item into one list before judging any of them. A partial view produces a wrong cut.

**Every claim cites the file it came from.** Derive, never remember:

| Claim | Read | Rule |
|---|---|---|
| "no slice owns X" / "X is slice Y's" | the `files` column of `<spec>plan.md`'s Slices | Ownership is what the plan says. A path no slice lists is an unowned seam; a listed file that is not on disk is owned but never written. |
| a requirement the run never showed working | `<spec>plan.md`'s Requirements and Cases, and the verdict's criteria | A requirement with no passing case is a census item carrying its source clause. One cut under Risks is an answer already given, not an item. |
| "slice S exhausted its attempts" | `<run>/t0/trials.jsonl` and `<run>/receipts/dispatch.jsonl` | Count the slice's attempts in its last round that have a dispatch receipt AND a result. A compiled order and a slice-check verdict are both writable by the slice being judged, so neither counts alone. |

Then collect, from the run's own records:

- Unresolved slices (breaker cases): every slice not green when the budget ran out, **carry candidates** with their last digested errors.
- QA findings: `.shapeup/<slug>/qa/` report when present — all `~` by default.
  One with a repro that breaks a requirement of the plan is marked `could go back`, while a round is left and none went back yet:
  whoever reads the census may send it back instead of cutting it.
- Discovered-ledger entries still open (`.shapeup/<slug>/discovery/ledger.md`, `[+]` / `~` unresolved).
- Requirements with no PASS evidence (above).

**Classify every item.** MUST-HAVE: the pitch's core problem is unsolved without it. NICE-TO-HAVE (`~`): improves
but does not block the core promise. **Default to NICE-TO-HAVE** unless the item traces directly to a pitch
boundary or a requirement's clause — a generous must-have list defeats the point of hammering.

```
Census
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
   - YES → safe to cut or carry; it is a cut-list candidate anyway.
   - NO → this item blocks shipping as it stands and is **not hammer-cuttable**. It goes back as a new round
     (when it is a finding and a round is left), never as an edit nobody judges, or the run genuinely fails the appetite: say so, do not ship anyway.
3. NICE-TO-HAVE items never block; they are cut-list candidates by construction.

## Cut list and verdict

```
Cut list and verdict
Baseline      : [shapeup/<slug>/shaping/baseline.md | approximate — pitch problem statement]
Ship-blocking : [none | MUST-HAVE items that fail the comparison — NOT cuttable]
Proposed cuts : [N nice-to-have + N cuttable must-have, each: item — source — one-line why safe]
Carry-forward : [slices/items proposed for the next cycle's raw-idea list, debt-free]
Verdict       : [SHIP now | SHIP after fixes — nothing blocks shipping as it stands, but findings should be fixed first | CANNOT SHIP — escalate to PO]
```

Every cut is confirmed by somebody else, one by one if need be, so each line has to stand on its own: the item, its
source, and why leaving it out is safe.

## The census file — what the step is done on

Write the census as data (shape `HammerCensus` in the kernel's domain registry), beside the
human-readable report, to `.shapeup/<slug>/reports/hammer-census.json`:

```json
{ "schema_version": 1, "verdict": "ship-now | ship-after-fixes | cannot-ship",
  "cut_list": ["…"], "ship_blocking": ["…"], "breaker": "outer | inner | null", "baseline": "<path or null>" }
```

`ship_blocking` is non-empty exactly when the verdict is `cannot-ship`: an item that blocks shipping as it stands makes the
verdict `cannot-ship`, and the kernel reads any census that names one that way whatever its verdict field says. `ship-after-fixes`
is for a census with nothing blocking, where findings are worth fixing first; the cut list is then put to a decision that may
send them back to the build once. **The kernel reads this file,
and nothing else, before it lets anything ship:** a census that lives only in your printed blocks
does not exist. Still a proposal: the file grants nothing.

Read it back: readable JSON, a verdict from the three, a `cut_list` array, and `ship_blocking`
non-empty exactly when the verdict is `cannot-ship`. A census that fails that read is yours to fix now.

## What never changes

| Rule | Why |
|---|---|
| Compare to the baseline, never to a perfect ideal | the trade-off itself |
| Default classification is NICE-TO-HAVE | a generous must-have list defeats the point |
| A MUST-HAVE that fails the comparison is never cut silently | the one case where the census refuses to make the run look shippable |
| Cuts are proposals | the one who made the list does not approve it |
| Every ownership, exhaustion and requirement claim cites its file | derived from the contracts and the receipts, never from what the report remembers |
| You never deploy, or ship | the judge, the doer and the census stay separate acts |
| No knowledge-base rule is read here | the census's claims come from files, and a steered census is prose again |
