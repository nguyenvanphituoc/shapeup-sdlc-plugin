# 06 — Appendix: File Layout & Invariants

[← Back to index](README.md)

## Repository layout

```
skills/<name>/SKILL.md   the 6 harness skills (+ references/ and resources/)
skills/building/         the loop. SKILL.md says how to ask what is next and do it; resources/ holds one file per
                         activity under intake/ plan/ build/ ship/ retro/
skills/{ship,retro,init}/  the slash commands
agents/<name>.md         the 3 workers and the gate agent as plugin subagents; each preloads its skill
kernel/harness.mjs       the deterministic half behind ONE entry point (and one permission prefix):
                           init run · gate · order (draft · open · close · abandon) · plan (check · next · trace)
                           run (next · report · status · checks · setup · warm) · attest
                           verify (t0 · envelope · skills · fence-canary) · kb (…)
kernel/core/             the mechanisms, free of any workflow
kernel/shapeup/          the one workflow: blueprint.json (the steps, as data), paths, gates, plan, knowledge base
kernel/schemas/          domain.schema.json and the envelope schemas
hooks/                   safety-spine · sandbox-guard · the envelope check (PreToolUse), dispatch-receipt
                         (PostToolUse, records only), and the Codex wiring
installer/               `npx shapeup-sdlc init` and what `/init` runs from an installed plugin
scripts/                 published shell entry points — a frozen URL contract
oracles/                 probe runners a check can call
tools/                   repo-only: demo recorder, release-candidate checks
tests/                   Tier 0 modules, fixtures and the grant check
examples/                worked fixtures and negative controls for the oracles
```

## Architectural invariants

- **Single judge.** The verdict belongs to `spec-evaluator` alone; QA has no verdict and no
  score.
- **EVAL exactly once per round.** QA sits after PASS and runs once (a finding may open one more round) — never a second
  evaluation pass.
- **Ledger is the single source of truth.** Build and QA discoveries all funnel
  into one ledger; each writes only its own section.
- **QA is a level-up, not a gate.** It never blocks on what it finds; `--no-qa` or a `skip` answer skips
  it on the record, and the circuit breaker always outranks the hunter. What it cannot do is go
  missing unrecorded: the Ship Sign-off gate refuses `ship` over a hunt the run owed and never paid.
- **Role separation.** Evaluator grades, task-executor fixes, QA discovers — no one does
  another's job.
- **Two circuit breakers, one exit.** An exhausted slice queues a proposal and never blocks the
  round; the outer round budget ends the loop. Both route to the Cut-List Review gate — the run's ending is a ship
  decision made against what is green, never a kill. A plan of one slice has no partial ship:
  until it is green the round cannot close.
- **The witness is mechanical.** A slice check is a command's exit code and a hash, never a worker's
  account of its own progress.
- **Envelope port.** Every dispatch is WorkOrder in / WorkResult out; shared state is written
  only by the loop. A malformed order is denied before it reaches a worker.
- **Safety spine.** Destructive commands and secret reads are denied mechanically
  (`hooks/safety-spine.mjs`); the only override is a human-authored, schema-governed local file
  (`SafetyOverrides`), itself write-protected and logged when exercised.
- **Nothing advisory blocks.** The ship report is the loop's own statement of the run; no hook fires at
  `Stop`, and no check waits behind the judge.

---
[← Verification & Quality Strategy](05-verification-and-quality-strategy.md) · [Back to index](README.md)
