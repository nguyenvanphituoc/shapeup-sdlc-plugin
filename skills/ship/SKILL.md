---
name: ship
argument-hint: "<pitch> [--no-qa] [flags]"
description: Run the full Shape Up harness on a pitch, unattended, with a gate agent answering each gate
---
Use the **building** skill to run the full harness on $ARGUMENTS. That skill is the whole procedure; this one only
hands over the arguments.

**Your first action is to load `building`; its first is to ask the kernel what comes next**, which for a new pitch is
opening the run. Do not summarise the harness first: a run that left no receipt did not happen. `/ship` again
over an open run resumes it from the files on disk.

Every run is unattended: the kernel answers a gate when the evidence on disk is enough, else a gate agent does, in the PO's
place, and logs why; the PO reads the decision log after the run.

A sub-command as the first word does one activity instead of the whole run: `plan` (until the plan is reviewed), `stop`
(the census and its cut list), `status` (who answered what, and the head of the decision log), `retro` (feedback, `--scan`, `--research <stack>`, `--fix` or `--score`), `intake <path>` (the
language step alone; `--check` writes nothing).

**Retired flags.** `--tiny` and `--lane` are refused by `init run` (removed in 4.0): say so plainly and run the full
loop with a small appetite instead (`~1 week` gives a two-round budget) — never a hand-built change outside the loop.
`--auto`, `--unattended`, `--gate-answers` and `--full` are accepted and ignored: a run is always unattended, and there is one workflow.

Additional flags, pass through to `building` only when the user names them:
- `--breadboard <path>` → the pitch's breadboard, when it is not beside the pitch. A pitch shaped
  with `/shapeup` is `shaping.md` + `breadboard.md`; the loop finds a `breadboard.md` in the same
  folder (or in `shaping/`) on its own, and reads one written inline in a single `pitch.md`. Its
  affordances become the plan's Flows rows, and `plan check` refuses a plan that drops one.
- `--parallel-scopes N` → how many slices build at once (default 4). Concurrency is a cost question
  before it is a speed one — every extra leg is another worker's full context. `1` builds slices one
  at a time.
- `--no-qa` → skip the hunt for edge cases. QA is a level-up, not a blocker.
- `--no-eval` → skip the evaluator; the run ships as not evaluated, and says so.
- `--rounds N` → override the outer circuit breaker (build+eval cycles; sized by the pitch's appetite, 3 when it gives none). Passed to `init run` as `--max-rounds N`.
- `--attempts N` → override the inner circuit breaker (per-slice build attempts, default 5). Passed to `init run` as `--attempts N`.
- `--exec-model / --eval-model / --qa-model <name>` → override the resolved model matrix for this run
  only (highest precedence over `.claude/settings.local.json` / `.claude/settings.json` / skill defaults).

_On Codex and the ChatGPT desktop app, where skills take no argument list, `$ARGUMENTS` means whatever the user typed after the skill's name (flags such as `--no-qa` included)._
