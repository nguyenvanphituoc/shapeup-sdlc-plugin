---
name: building
description: "Use this skill whenever the user wants to ship a kicked-off Shape Up pitch end to end — plan, build, evaluate, hunt, cut, ship — as the tech lead who drives the run in this session, unattended, with a gate agent answering every gate in the PO's place. Trigger on: \"ship this feature\", \"run the harness\", \"build from this pitch\", \"from pitch to ship\", \"run the full harness\", \"orchestrate the build\", \"resume the run\". Also covers its sub-commands: translate a non-English pitch to English (intake), decide when to stop with the census and cut list (\"hammer this down to must-haves\"), and file ship feedback or seed the knowledge base from the project or the platform docs (the retro, \"coach this feedback\", \"scan the project for guidelines\"). DEFAULT: /ship <pitch>. Use it even when the user describes a multi-step build flow without naming the skills."
---

# Building — the loop that drives a run

**Your first output is a tool call, not a plan.** You drive the run, in this session, unattended. The kernel reads the
run's files and says what comes next; you do that one thing and ask again.

`K` is `node "${CLAUDE_PLUGIN_ROOT}/kernel/harness.mjs"`, `<run>` is `.shapeup/<slug>/`, `<spec>` is `shapeup/<slug>/`.
Type each kernel command on ONE line with the path spelled out, never through a shell variable. One that comes back "requires approval" needs the one-time grant
(`/shapeup-sdlc-plugin:init`, or `npx shapeup-sdlc init`): stop and say so, never route around it.
On Codex and the ChatGPT desktop app read `resources/codex.md` first. On Antigravity (`agy`) read `resources/antigravity.md` first.

## The loop

1. **Ask**: `K run next --slug <slug>`, before anything else, the first time too. The slug is the pitch's folder name under `shapeup/`.
2. **Do** what the answer says, by its `runs`:

| `runs` | You |
|---|---|
| `loop` | open `unit`, a file of this skill, and do it. It is done when `output` is there |
| `agent` | hand it out (below) |
| `gate` | put it to the kernel, then to the gate agent (`resources/gates.md`). Never answer one yourself |
| `kernel` | `round-checks`: `K run checks --slug <slug> --round R`, in the background when the plan has slow checks. `close`: `K order close --slug <slug> --status <the answer's status> --cause "<verdict, rounds>"` |
| `none` | the run has ended: report `status` and `cause`, and stop |

3. **Ask again**, until it says `ended`. Killed anywhere, a run resumes the same way: ask.

`wait: true` means the work is out: wait for it. When no agent of this session has it, the one that did is gone: spawn it again with the same order, and tell it that what is on disk stands. `step: null` means the files fit no step: repair what `reason` names.
**A run that cannot go on** still ends on a record: from there ask with `--escalate`, which leads through the reflection
to the close.

The kernel points the way and does not hold you to it. An order, a gate or a close that was not the step the run was
on leaves a row in `<run>/course.jsonl`; when you leave the course, say why in the ship report.

## Hand out work

1. **Draft**: `K order draft --slug <slug>` writes the order of the step, or one for each slice in `dispatch`. What only
   you know goes into `payload` (`resources/orders.md`).
2. **Open** each: `K order open --slug <slug> --order "<its path>"`.
3. **Spawn** the agent `shapeup-sdlc-plugin:<its worker>` with the prompt `--order "<its path>"` and the `model` that
   `run next` gave. Orders drafted together are built at once.
4. **Read** `<run>/results/<stem>.json`, checked with `K verify envelope "<it>" "${CLAUDE_PLUGIN_ROOT}/kernel/schemas/work-result.schema.json"` (and `K verify hunt --slug <slug>` for a hunt).
   Absent or invalid, or failing `verify hunt`, it goes back once with the reason. A second time: `K order abandon --slug <slug>`, and the run cannot go on.
5. **Record**: append each discovery, deviation and assumption to `<run>/discovery/ledger.md`, one line each (`- <stem>: …`; a discovery keeps its marker, `+` or `~`), and the judge's
   verdict-ledger lines to `<run>/evaluation/.verdicts-<slug>.jsonl`. Nobody else writes these, and the next worker reads them.

**A built slice** is then listed under `check`. Ask `K plan proofs --slug <slug> --slice S --round R`: cases, a call site or pictures it
lists go back to the builder once. Then, once, `K verify slice "<spec>plan.md" --slice S --round R --attempt A`. Go by what
`run next` says after it, not by its exit code.

**A slice under `escalated`** came back with a question, the first entry of its result's `deviations`. It is not done,
even with green checks. Put the question to the gate agent. Where the answer is more work, change the slice's row in the
plan, `K plan check`, and draft it again with `--slice S` and the answer in `payload.decisions`; where it stays as it is, write
the answer to its `note` path.

**`held`** names a judge or a hunter that asked instead of answering: `question` is what it asked. Where the cause was
the session (a tool it was denied, a service that was down) and that has changed, `K order retry --slug <slug> --stem
<stem>` hands it out again. Where the cause still holds, say the question, leave the run open and stop: a permission
prompt is not a question for a gate. A question about the work goes to the gate.

## Rules

1. **Look it up; if no file answers, ask the gate agent.** So too for a question an activity raises. Never a person, and never your own guess.
2. **Simplest first.** The smallest change that satisfies the pitch. Never touch what already works.
3. **A claim names its file.** Every "done", "green" or "shipped" cites the file or kernel output it came from.
4. **While work is out, the tree is the workers'.** You edit no project file then.

## Sub-commands

`/ship` with none runs the whole loop. A sub-command does one activity of it:
`plan` — the loop until the plan is reviewed, then stop; `stop` — the census over the run in hand (`resources/ship/census.md`), then its gate;
`status` — `K run status --slug <slug>`: the head of the decision log, the gates crossed and by whom, and `<run>/override.md` if a person left one (the run never waits for it);
`retro` — gather the candidate rules (`/retro <feedback>` — `resources/retro/from-feedback.md`; `--scan` — `resources/retro/from-scan.md`; `--research <stack>` — `resources/retro/from-research.md`), then file them, `resources/retro/file-rules.md`; `/retro --fix [rule id]` — `resources/retro/fix.md`; `/retro --score` — `resources/retro/score.md`;
`intake <path>…` (`--check` writes nothing) — the language step alone, `resources/intake/language.md`.

## More

Why a round has this shape: `resources/build/round.md`. Which knowledge-base file is read where: `resources/guidance.md`.
Adding an activity: `resources/contract.md`.
