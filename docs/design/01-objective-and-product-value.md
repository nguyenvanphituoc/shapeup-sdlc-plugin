# 01 — Objective & Product Value

[← Back to index](README.md)

## Why this exists

Left alone, an autonomous coding agent tends toward the same failure mode regardless of model
quality: it self-reports progress, marks its own homework, and drifts scope — because nothing
in its loop forces a skeptical, independent check before it says "done." The harness exists to
remove that failure mode structurally, not by prompting the agent to "be more careful."

It does this by taking **Shape Up** — Basecamp's six-week product-development methodology —
and re-implementing its roles (shaper, builder, evaluator), its rhythm (shape → bet → build),
and its central discipline (progress is what has been proven, never a percentage) as an
actual pipeline of scripts, JSON schemas, and hook-enforced preconditions that a Claude Code
session drives.

## Product value

| Problem in unmanaged agent coding | What the harness does instead |
|---|---|
| The agent that writes the code also decides it's correct. | A dedicated `spec-evaluator` — skeptical by default, absence of evidence is a FAIL — runs exactly once per round, after the round's slices are built. Single judge, never the builder. |
| "It works" is a claim, not a fact. | A slice counts as built only on a **slice check**: its quick checks, run by the kernel and hashed, which the verdict cites. |
| A stuck agent either loops forever or silently gives up. | A **two-level circuit breaker**: an outer round budget and an inner per-slice attempt budget. An exhausted slice is queued as a proposal at the Cut-List Review and never loops silently; the slices that are green still ship. |
| Parallel work steps on itself. | Each slice gets a write-whitelisted file substrate, mechanically enforced by a `PreToolUse` hook — one slice's builder cannot edit another's files. |
| Lessons learned in one sprint evaporate by the next. | A run's own lessons and the PO's feedback are filed, by the Retro Ownership gate, into a committed **knowledge base** that the relevant skill reads back on its next run — team-shared on `git pull`, not trapped in one session. |
| The human loses the thread of a long automated run. | Eight gates (Intake & Config through Retro Ownership), each answered by the kernel on evidence or by a gate agent that logs why, and a decision log the person reads afterwards. |
| Tooling only works in one editor. | One source of truth (`skills/`, `agents/`, `kernel/`, `hooks/`) ships as a Claude Code plugin, with an experimental Codex adapter. Hooks are what make the gates *enforced* rather than instructed. |

The recurring design move, visible in almost every mechanism in this document, is turning a
**prompted convention into a mechanically enforced precondition**: a hook that denies a tool
call instead of a sentence asking the model not to make it. That substitution — "the model
promises" → "the script refuses" — is the harness's actual product.

---
[← Back to index](README.md) · [Next: High-Level Design →](02-high-level-design.md)
