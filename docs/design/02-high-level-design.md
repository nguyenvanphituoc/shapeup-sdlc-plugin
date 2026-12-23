# 2. High-level design

> Part of the [design document](README.md).

## The three-phase loop

Shaping produces a pitch. Betting is the PO's: nothing here makes that decision. Building is `/ship`, one workflow for
every pitch.

```mermaid
flowchart TD
    Pitch --> Intake["Intake & Config"] --> Plan["Plan Review: one plan.md"] --> Build["Build: one slice, or independent slices at once"]
    Build --> Close["Round Close"] --> Verdict
    Verdict -- "FAIL: feedback into the plan" --> Plan
    Verdict -- PASS --> QA["QA Edge Hunt"] --> Cut["Cut-List Review"] --> Ship["Ship Sign-off"] --> Retro["Retro Ownership"]
    Cut -- "finding breaks a requirement, once" --> Plan
```

## Roles

| Role | Does | Never does |
|---|---|---|
| The loop (`building`) | drives the run, writes the plan, applies results | answers a gate, grades the build |
| `task-executor` | builds one slice inside its files | plans, grades, writes outside the slice |
| `spec-evaluator` | grades the plan's cases once per round | fixes |
| `qa-edge-hunter` | hunts past what was graded | gives a verdict |
| Gate agent | decides what the kernel cannot | edits the plan or the code |
| Kernel and hooks | refuse, measure, record | judge quality |
