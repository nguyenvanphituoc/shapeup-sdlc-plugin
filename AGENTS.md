<!-- HARNESS_START -->
# Shape Up SDLC harness

This project builds features with the `shapeup-sdlc` plugin: a pitch is shaped, a person bets on it, and one unattended run
plans, builds, judges and ships it. Outside a run the harness changes nothing about how you work here.

## Which command

| To | Use |
|---|---|
| shape an idea before any code | `/shapeup` (`shaping`, `breadboarding`, `spike`) |
| build a pitch the PO has bet on, or resume its run | `/ship <pitch>` |
| write the plan and stop | `/ship plan` |
| see where a run is and who decided what | `/ship status` |
| file feedback as a rule, or turn a rule that did not hold into a check | `/retro <feedback>`, `/retro --fix` |

Betting is the PO's: never start a run on a pitch nobody bet on, and never build a feature by hand to stand in for one.

## During a run

- **The kernel says what comes next**, read from the run's files. The session that typed `/ship` does that one step and
  asks again. A run killed anywhere is resumed with the same command; remember nothing.
- **Nobody waits for a person.** The kernel answers a gate when the evidence on disk is enough, else the gate agent does, in the PO's
  place. The session that drives the run never answers one. The PO reads `decision-log.md` afterwards.
- **One role, one job.** The evaluator alone grades, the builder alone fixes, the hunter finds and does not judge.
- **A claim names its file.** "Done", "green" and "shipped" cite the kernel output or the file they came from.
- **Every run ends on a record**: `shipped`, `escalated` or `aborted`. A run that did not pass is never called shipped.

## When something is refused

A refusal is evidence, not an obstacle: do what it says, and never go round it with a shell command.

| Refused | Why | Do |
|---|---|---|
| a write outside the live order | a worker holds the tree, or a dead session left its order open | a worker: stay in your files, or return `escalated` with the file you need. Otherwise wait, or run `/ship` again to resume and settle it |
| a committed file naming a `.shapeup/` path or a `TASK-` id | it resolves on this machine only | say what it means instead of where it was |
| a worker started without an order | nothing would bound or record it | let `/ship` start it, or use the worker's skill by hand on one slice |
| a destructive command, or reading a secret file | it cannot be undone | ask the person. Only a person edits `.shapeup/safety-overrides.json` |
| a gate answer | the evidence for it is not on disk | produce the evidence, or give another answer |
| "requires approval" on a kernel command | the project has no grant for it | `/shapeup-sdlc-plugin:init`, or `npx shapeup-sdlc init`, then a new session |

A guard that cannot tell lets the call through, so "it was allowed" does not mean "it was right".

## Where things are

| Path | Holds | Yours to edit |
|---|---|---|
| `shapeup/<slug>/` (committed) | the pitch, `plan.md`, `project-profile.md`, `REPORT.md` | outside a run |
| `shapeup/knowledge-base/` (committed) | rules the workers read; a rule steers craft and never decides a gate | through `/retro` |
| `.shapeup/<slug>/` (ignored by git) | orders, results, ledgers, the decision log, the launch record | never |

## Unattended

A headless run needs the kernel grant, a trusted workspace, and a permission mode that covers file edits (`acceptEdits` at
least). Tools the workers need go in `permissions.allow` of the project's settings: flags given to the launching session do
not reach them. On Codex and the ChatGPT desktop app (experimental) the write fence holds once the plugin's hooks are trusted.

The full reference is in the plugin's repository: https://github.com/nguyenvanphituoc/shapeup-sdlc-plugin
<!-- HARNESS_END -->
