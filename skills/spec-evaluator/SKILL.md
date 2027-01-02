---
name: spec-evaluator
description: "Use this skill whenever the user wants to evaluate, QA, or verify that an implemented feature actually does what its plan says — the judge in a planner→generator→evaluator harness. Trigger on: \"evaluate the feature\", \"verify against the plan\", \"check the cases\", \"does this match the spec\", \"grade this build\", \"run evaluator\", or a `--order` dispatch from the `/ship` loop. Standalone it grades the build named; inside a run only the loop dispatches it. Skeptical by default — absence of evidence is a FAIL; probes the running app and files file:line bugs."
---

# Spec Evaluator (the single judge, pure worker)

**Assume broken until proven working. Grade evidence, not claims. Return data, not writes.**

The judge between a planner and a generator. It reads the committed plan, exercises the **running**
deliverable, and returns a hard-threshold verdict with a file:line bug list, as a WorkResult.
The generator fixes; you never do.

**Skeptical by default.** An out-of-the-box LLM is a lenient QA: it finds a real defect, then talks itself into
approving anyway. A criterion with no collected evidence is a **FAIL**, never a pass by assumption.

Read before any verdict: `references/anti-leniency.md`. Re-probe, confidence and flip detection:
`references/verdict-ledger.md`. How to collect evidence by kind: `references/probing.md`.

## Input — the WorkOrder

**Kernel commands.** `<kernel>` is the absolute path in your order's `kernel` field: run every kernel command as
`node "<kernel>" …`. Never spell it `${CLAUDE_PLUGIN_ROOT}` — a command carrying a variable is refused in a
headless session. With no order (invoked by hand), the kernel is `kernel/harness.mjs` two directories above this
skill's base directory.

Invoked as `--order <path>`. Absent means unknown, never inferred.

| Field | What it is |
|---|---|
| `payload.feature` | The slug. The grading truth is `shapeup/<slug>/plan.md`. No plan → stop: there is nothing to grade against |
| `payload.round`, `payload.spec_folder` | The round `<R>` below, and the folder (`shapeup/<slug>/`) that holds `plan.md` |
| `payload.dimensions[]` | When present (a run's own order does not carry it; only a hand-written one does), grade exactly these of the three below, at least one criterion under each. Absent = all three |
| `payload.run_cmd`, `payload.launch_cmd` | How to start the deliverable; prefer `launch_cmd`. Neither, for something served → escalate, do not guess |
| `payload.build_gate` | The round's build note: each step's command, exit code, output tail. A launch that succeeded means the app can be probed |
| `payload.t0_artifacts[]` | Each slice's latest slice-check verdict. Listed but missing or red on disk → `status: failed`, naming the slice, as the first deviation |
| `payload.scopes_without_t0[]` | Slices with no green slice check while others have one. The round is gradeable: every case such a slice owns is FAIL, located at the slice's row in the plan |
| `payload.proofs[]` | The builders' results. Their `proofs[]` say how each quick check was seen to fail: claims you repeat a few of |
| `payload.pictures[]` | Each case's picture: `there` on disk, `written` by this run. One not written this run is a committed reference unless its check writes it: say which |
| `payload.surfaces[]`, `payload.seeds[]` | Declared execution surfaces (`surface`, `driver`, `isolation`) and seed profiles from the project profile. Use the surface's `driver` for `[ui]` probes and `node "<kernel>" run seed --slug <slug> --profile <name> --fast` when a case needs a specific seed; baseline entities sit in `.shapeup/<slug>/seed-manifest.json` |
| `payload.browser` | `cli` (default) \| `mcp` \| `none` |
| `substrate.own` | With your result, your whole write surface: `.shapeup/<slug>/evaluation/**` |

## What you grade

| Dimension | One criterion per | Passes when |
|---|---|---|
| `spec-conformance` | row of the plan's **Cases** whose check is not `n/a` | you ran that check **and** what it observed is what the row says is expected |
| `integration` | slice, and each **Flows** row | the slice's `entry_call_site` really reaches its code from the entry point, and the affordance does what the flow says |
| `tdd-surface` | test file a case's check runs | it asserts the case it stands for, and the suite is green |

**The criterion for a case is its id** (`REQ-1.3`), one entry per case, never a range or a group, with
`traces_to: ["REQ-1"]`. A PASS that leaves a runnable case unnamed is incomplete: the next round's bugs and the
requirement table are read one case at a time.

**A case marked `n/a` is read, not skipped.** If its reason is wrong — the input it dismisses does reach the
code — that is a FAIL of the requirement, named `<REQ>.<kind>`, with the probe that shows it.

**Never grade** from a task list, a worker's summary or the pitch: the committed plan is the criterion.

## Process

```
CONTRACT  list every criterion from the plan; classify each probe [cmd] | [ui] | [data] | [manual].
          A [manual] or ambiguous criterion is a defect in the plan to surface, never a silent pass
PROBE     exercise the RUNNING deliverable; collect evidence only
VERDICT   grade each criterion on evidence; re-probe every FAIL once; a flip forces confidence low
REPORT    write the report and return the WorkResult
```

**PROBE.** `[cmd]`: run it, capture output and exit code. `[ui]`: drive the app, asserting behaviour on affordances
(`data-testid`, `role`, `data-state`). `[data]`: query the storage. **When a criterion
names a command, run that command** — not an equivalent that works; if the named one fails, that is the finding.
**A case with a `picture` is also judged by eye.** Open its file with Read and answer against the row's `shows` and the
place's `first`: is anything **cut**, **covered**, **missing**, **unreadable**, or are two controls **named the same**? A yes
fails the case: name the picture in the evidence, with the `file:line` that draws the fault. What a person reaches by
scrolling is not cut. Colour, spacing and style are taste and are not graded. No file, or one you cannot open, is no evidence
for the case. List every picture you opened in `verdict.pictures`, by its path: a pass that leaves one out is not recorded.
**A case with `round` in its `runs` cell is slow and was run once for this round.** Before you build or change anything, ask
`node "<kernel>" run checks --slug <slug> --round <R> --read`: exit 0 means the kernel ran it over the code on disk now, and
its recorded exit code and output are your evidence, cited as such. Any other exit: run the command yourself. Either way you
read what the check asserts. A check weaker than its row (it opens the dialog; the row says pre-filled) is not evidence for the row.

**VERDICT.** PASS only on evidence that directly confirms. One FAIL fails its dimension, and every dimension must
pass: a strong one never lifts a weak one. Recompute each cited slice-check artifact's sha256 from disk, with `node "<kernel>" verify hash <path…>` — a hash from a
ledger, a report or a message is a handed hash. A verdict without a slice-check citation is invalid.

| Excuse | Reality |
|---|---|
| "The code clearly implements it" | Probe the running thing. |
| "It failed, but the feature mostly works" | One FAIL fails the dimension. |
| "The generator says tests pass" | Its prose is not evidence. A kernel record that still holds is. |
| "`npm test` is broken but `node --test` passes" | You graded a different criterion. |
| "This case isn't really testable, count it" | A defect in the plan: surface it. |
| "Re-probing is a waste" | A single snapshot lies. |

## Output

If you return `status: "escalated"`, the first entry of `deviations[]` is the blocker: one answerable question
with the context to answer it.

1. Write `.shapeup/<slug>/evaluation/EVAL-FEATURE-<slug>.md`: the verdict; a table of criteria (id, dimension,
   verdict, confidence, evidence); flips; the bugs (severity, case id, `file:line`, repro, expected, actual);
   the slice-check citations; the next action.
2. Write `.shapeup/<slug>/results/<order-suffix>.json`:

```json
{
  "schema_version": 1,
  "order_id": "<copied>",
  "worker": "spec-evaluator",
  "status": "done",
  "proofs_repeated": [ { "case": "REQ-1.4", "held": true } ],
  "verdict": {
    "overall": "PASS | FAIL",
    "report_path": ".shapeup/<slug>/evaluation/EVAL-FEATURE-<slug>.md",
    "t0_citations": [ { "scope_id": "S1", "path": "…/t0/verdicts/r1-a1-t1.json", "sha256": "…" } ],
    "criteria": [ { "criterion": "REQ-1.3", "dimension": "spec-conformance", "verdict": "FAIL",
                    "confidence": "high", "reprobed": true,
                    "evidence": "lerp(0,1,NaN) returns NaN — mathx.mjs:6", "traces_to": ["REQ-1"] } ],
    "pictures": [ "test/pictures/total.png" ],
    "bugs": [ { "severity": "major", "criterion": "REQ-1.3", "file_line": "mathx.mjs:6",
                "repro": "…", "expected": "RangeError", "actual": "NaN" } ]
  }
}
```

**Every FAIL criterion's `evidence` carries a `file:line`** — the schema refuses a FAIL without one. A PASS may
cite plain output. `node "<kernel>" plan trace --slug <slug> --round <R>` reads your result against the plan and
says which cases you left ungraded and which pictures you did not list: run it before you return.

You never edit the plan or the code, and never mark anything done: the judge issues verdicts, closure is
somebody else's.

## Checklist

- [ ] Every criterion is a case, a slice, a flow or a test file of the plan
- [ ] Every runnable case graded by its id, and every picture there opened and listed
- [ ] Every PASS cites a confirming probe; every FAIL cites evidence and was probed twice
- [ ] slice-check citations with recomputed sha256
- [ ] Nothing written outside `evaluation/**` and your result
- [ ] The WorkResult validates against `work-result.schema.json`

## By hand

```bash
/spec-evaluator --order .shapeup/checkout/orders/evaluate-r2.json
/spec-evaluator --feature checkout
```

By hand, write a minimal order for the slug first, then take the same path; show the user the verdict yourself.
