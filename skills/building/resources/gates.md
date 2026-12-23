# Putting a gate to the gate agent

**The kernel is asked first**: `K gate --resolve <GATE> --auto --slug <slug>` (with `--round R`, and
`--verdict pass|fail` at the Verdict gate). Exit 0 means it answered and ledgered `mechanical`. Exit 4
`needs-gate-agent` names the reason, and only then is the gate agent (`shapeup-sdlc-plugin:gate-agent`) started,
anew each time, with **the gate id and plain name, the round and verdict where the gate has them, the kernel's
reason, and the paths below** — never your own opinion of the answer. **Give it the absolute kernel command**,
`node "<absolute plugin root>/kernel/harness.mjs"`, which it runs as given: a command that spells the path through a
variable is refused in a headless session. It reads the decision log first, then these paths, decides, writes its
entry and records the answer. What each gate decides, and the answers it may give, are in the gate agent's skill.

Every gate also gets `<run>/override.md` when it exists: a person's note to the run, which the gate agent weighs and
records, never an answer.

| Gate | Send the paths |
|---|---|
| `L0` Intake & Config | `<run>/run-args.json`, `<run>/intake.md`, `<spec>project-profile.md` |
| `L1` Plan Review | the pitch, the breadboard, `<spec>plan.md`, the output of `K plan check` |
| `L2` Round Close | `<spec>plan.md`, the output of `K plan next --round R` and of `K plan proofs` per slice, `<run>/t0/verdicts/`, your build note for the round |
| `L3` Verdict | `<run>/results/evaluate-rR.json`, the output of `K plan trace --round R`, the rounds used and left, your build note when it records earlier features' scenarios |
| `QA` QA Edge Hunt | the evaluation report, `<spec>plan.md` |
| `H` Cut-List Review | `<run>/reports/hammer-census.json`, `<run>/discovery/ledger.md`, `<run>/results/hunt.json`, `<spec>plan.md`, the rounds used and left |
| `L4` Ship Sign-off | the census, the run's QA record, the ship report. The loop never deploys: the report says `BUILT & VERIFIED — deploy pending` unless something outside the run deployed it |
| `COACH-1` Retro Ownership | `<run>/learning/candidates.json`, the decision log |

## Findings and endings

- **Findings come back** naming files: a requirement the plan misses, a case whose `n/a` reason is wrong, a slice no
  user can use, a risk answered by assumption. Repair them in the plan and start the gate agent again. A second
  return at the same gate closes the run `escalated`.
- **A kernel refusal** (`K gate --resolve … --answer` exits 4 with `refused`: `ship` over a census that did not clear,
  `proceed` with no green slice, `ship` over a slice built after the last pass) closes the run `escalated`; write the ship report first if the census exists.
  One exception: a refused `fix-findings` is answered again by the gate agent, with the finding on the cut list.
- **`hold`** closes `escalated`; **`abort`** closes `aborted`. The agent's reason is in the decision log either way.
- **A kept guidance rule** (knowledge base) may add a question or a check to what you send; it never answers, skips or
  widens a gate. The launch record's `kb.path` names the compiled rules of the loop: send that path and the gate.
