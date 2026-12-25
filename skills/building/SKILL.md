---
name: building
description: "Use this skill whenever the user wants to ship a kicked-off Shape Up pitch end to end — plan, build, evaluate, hunt, cut, ship — as the tech lead who drives the run in this session, unattended, with a gate agent answering every gate in the PO's place. Trigger on: \"ship this feature\", \"run the harness\", \"build from this pitch\", \"from pitch to ship\", \"run the full harness\", \"orchestrate the build\", \"resume the run\". Also covers its sub-commands: translate a non-English pitch to English (intake), decide when to stop with the census and cut list (the Cut-List Review gate, \"hammer this down to must-haves\"), and file ship feedback or seed the knowledge base from the project or the platform docs (the retro, \"coach this feedback\", \"scan the project for guidelines\"). DEFAULT: /ship <pitch>. Use it even when the user describes a multi-step build flow without naming the skills."
---

# Building — the loop that drives a run

## ▶ RUN THIS FIRST — do not summarise this file

**Your first output is a tool call, not a plan.** Narrating the pipeline reads like a clean run and
leaves defects behind it. A run that left no receipt did not happen; loading these instructions is not
running them.

You drive the run, in this session. What stands between you and a claim of "done" is five mechanisms and
nothing else: the **receipt** `init run` writes, the **gate resolver**, the **slice check** that runs a
slice's checks and re-hashes what it cites, the **write fence** that refuses a worker's write outside
its order's substrate, and the **dispatch receipts** that name which agent ran. Everything else in this
file is your own discipline, and no script checks it for you — so after every action, read the files
again instead of remembering them.

Every kernel command below is run exactly as written, on ONE line (a grant matches a single-line
command; a `\`-continued one comes back "requires approval"). If a kernel command comes back "requires
approval", stop and say so — the scripts need a one-time grant (`/shapeup-sdlc-plugin:init`, or `npx shapeup-sdlc init`); never route
around it or hand-build the feature.

## Rules

1. **LOOK IT UP; IF NO FILE ANSWERS, ASK THE gate agent.** A run is unattended and never waits for a person. Collect the intake from the files and the command line (`resources/intake/open-run.md`); every gate and every question goes to the gate agent, never to the PO and never answered by you.
2. **SIMPLEST FIRST.** The smallest change that satisfies the pitch.
3. **NON-REGRESSION.** Never touch what already works.
4. **A CLAIM NAMES ITS FILE.** Every "done", "green" or "shipped" you write cites the file or kernel output it came from.

## Step 0 — open the run

Resolve the intake and open it as `resources/intake/open-run.md` says: language check (a non-English pitch is made
English by you, right there: `<name>.en.md` and the glossary, and the run opens on the copy), the L0 collect-list,
`init run` — with every switch the operator typed, because it writes the launch record in the same act
as the receipt and refuses a model below the floor (exit 3 = a run is already open: the record is kept and the loop continues from the files; or the worker
roster is missing: nothing was opened, so stop and say so), the shared `project-profile.md`, and the
L0 gate.

## Where the facts are

`K` is `node "${CLAUDE_PLUGIN_ROOT}/kernel/harness.mjs"`. `<run>` is `.shapeup/<slug>/`, `<spec>` is `shapeup/<slug>/`.
On Codex and the ChatGPT desktop app no variable is expanded in a skill: there `${CLAUDE_PLUGIN_ROOT}` is the path the session was given when it started ("shapeup-sdlc-plugin is installed at …"), and without that line it is the folder that holds this plugin's `skills/` folder.

| Fact | File |
|---|---|
| the launch record: models, `budgets.maxRounds`, `budgets.attemptBudget`, `noEval`, `noQa`, `maxParallelScopes` | `<run>/run-args.json` |
| the intake, and which plugin copy opened the run | `<run>/intake.md`, `<run>/receipt.json` |
| a gate is crossed when a row with that `gate` and `"status":"ok"` exists (matching `round` where it has one) | `<run>/gates.jsonl` |
| orders and results — a dispatch is answered when `results/<stem>.json` exists | `<run>/orders/<stem>.json`, `<run>/results/<stem>.json` |
| the scorer's verdict per attempt; a slice is green when its last kept row passed every check | `<run>/t0/trials.jsonl`, `<run>/t0/verdicts/r<R>-a<A>-t<T>.json` |
| the plan: requirements, cases, flows, slices, risks | `<spec>plan.md` |
| the census GATE L4 reads | `<run>/reports/hammer-census.json` |

## The phases — do the first one whose condition holds, then read the files again

There is one workflow: every pitch takes every row. A large one has a longer plan, not more rows.
**The round R** is 1 plus this run's Verdict rows answered `loop` plus its Cut-List Review rows answered `fix-findings`: read it, never remember it.

**Every gate is put to the kernel first, then to the gate agent. Never answer one yourself.** Run
`K gate --resolve <GATE> --auto --slug <slug>` (with `--round R`, and `--verdict pass|fail` at L3): it answers
`mechanical` when the evidence on disk is enough and nothing contests it. Exit 4 `needs-gate-agent` says why, and
then you spawn the agent `shapeup-sdlc-plugin:gate-agent` (model: `models.eval` from the launch record, else `models.exec`) with the gate, that reason and the paths to read (`resources/gates.md`) — not your own opinion of the answer. It reads the decision log (`<run>/decision-log.md`, written by it alone), decides, and records the answer itself with `K gate --resolve <GATE> … --answer <d> --by agent:gate-agent`.
Its reply is one of: **a decision** (go on); **findings**, each naming a file (repair them and start it again; a second return with findings at the same gate closes the run `escalated`);
**a refusal by the kernel** on the evidence (a refused `fix-findings` is answered again, with the finding on the cut list; for any other, write the report if the census exists and close the run `escalated`). `hold` closes it `escalated`, `abort` closes it `aborted`. If the agent gives no answer, start it once more; if that one gives none either, close the run `escalated` at that gate.
A kernel refusal, a fence denial, a failed preflight and a host permission prompt are not questions and are never put to the gate agent.

| # | Condition | Do |
|---|---|---|
| 0 | `<run>/close.json` exists | the run has ended: report its `status` and `cause`, and stop. Reopening it is the PO's decision, taken after the run (`init run --force`) |
| 1 | no `<spec>plan.md`, or GATE L1 not crossed | write the plan (`resources/plan/plan.md`); then GATE L1 (Plan Review) |
| 2 | `K plan next --slug <slug> --round R` lists a slice under `ready` | **build** each (below), then ask again: finishing one frees the slices waiting on it |
| 3 | `ready` is empty and GATE L2 not crossed for R | when the profile declares `round_checks` or a case says `runs: round`, `K run checks --slug <slug> --round R` once, in the background when the plan has slow checks; then GATE L2 (Round Close, round R). `exhausted` slices are proposals for GATE H |
| 4 | no `results/evaluate-rR.json` (skipped under `noEval`, and when this round's checks are red) | **dispatch** `spec-evaluator`, with the earlier features' scenarios started in the background beside it (`resources/build/round.md`). With red round checks go to row 5 instead: there is nothing worth judging |
| 5 | GATE L3 not crossed for R | read the background scenarios into the build note, then GATE L3 (Verdict, round R). `loop` puts the feedback into the plan (**Between rounds**, below) and starts round R+1 at row 2; `pass` goes on to row 6; `stop` goes to row 8 |
| 6 | the last Verdict is a pass (or `not-evaluated` under `noEval`) and GATE QA not crossed | GATE QA (QA Edge Hunt). A failed build is not hunted |
| 7 | QA answered `run` and no `results/hunt.json` | **dispatch** `qa-edge-hunter`. Do not move on without it: GATE L4 refuses `ship` over a hunt the run owed and never ran, and the only recorded way out is the gate agent answering QA `skip` |
| 8 | no census file, or GATE H not crossed since the last Verdict | do the census (`resources/ship/census.md`) and write `<run>/reports/hammer-census.json`; then GATE H (Cut-List Review). `fix-findings` puts the findings it names into the plan (**Between rounds**, below) and starts round R+1 at row 2, once per run; the hunt is not run again |
| 9 | no `<spec>REPORT.md`, or GATE L4 not crossed | write the ship report (`resources/ship/report.md`); then GATE L4 (Ship Sign-off) |
| 10 | GATE L4 crossed, or the run cannot go on (it ends `escalated` or `aborted`) | reflect on the run (`resources/retro/reflect.md`): candidates from the run's own ledgers, GATE COACH-1, a `learn` order and `K kb apply` when the answer is `file`. **Then** `K order close --slug <slug> --status <shipped\|escalated\|aborted> --cause "<verdict, rounds>"`; `shipped` is refused (exit 1) unless this run's L4 row says `ship`, so a refusal here means the gate was not crossed — go back to phase 9 |

## A dispatch

The same five moves for every worker. `resources/orders.md` has the order for each operation.

1. **Write the order** to `<run>/orders/<stem>.json` from the template for the operation. It carries the substrate (the globs the worker may write,
   the slice's files for a build) and the payload the worker needs, as paths where a path will do.
2. **Open it**: `K order open --slug <slug> --order "<run>/orders/<stem>.json"`. This stamps the order's time and makes it live to the fence; until then it is a draft, and its dispatch is refused.
3. **Spawn** the agent `shapeup-sdlc-plugin:<worker>` with the prompt `--order "<run>/orders/<stem>.json"` and one line of note, and pass the
   **model** the launch record names for the role: `models.exec` for `task-executor`, `models.eval` for `spec-evaluator`, `models.qa`
   for `qa-edge-hunter`. The agent definitions say `inherit`, so a dispatch that carries no model runs on *your* session's model, whatever the
   record asked for. The dispatch is checked against the order schema before it leaves, and leaves a receipt naming the agent that ran, the model
   the call asked for and the model the host says ran. GATE L4 reads those receipts: an `exec` or `eval` worker that ran below the floor refuses
   `ship`, and a model other than the record's is written into the gate's row — say so in the ship report.
   **On Codex and the ChatGPT desktop app** there is no agent of that name when the plugin was installed as a plugin: spawn the
   `default` agent (with the record's `model`, unless it is `inherit`: then pass none and the worker runs on the session's model), and make its message the text of `${CLAUDE_PLUGIN_ROOT}/agents/<worker>.md` (after its
   frontmatter), then the line `--order "<run>/orders/<stem>.json"`, then: "Before any other work, load the skill $<worker> and run
   `node "<kernel>" attest skill <worker> --order <the order path>`." The order path must be in the message: that is where the dispatch
   check and the receipt read it. The host records that the agent started and the model it ran on; which skill it loaded is the
   worker's own word (`attest`). Where an agent named `<worker>` exists (installed with `npx shapeup-sdlc init --target codex`), spawn that one.
4. **Read the result** at `<run>/results/<stem>.json`: `K verify envelope "<run>/results/<stem>.json" "${CLAUDE_PLUGIN_ROOT}/kernel/schemas/work-result.schema.json"`.
   Invalid, or absent, goes back **once** with the reason; a second failure is a phase that did not complete — run `K order abandon --slug <slug>` (it answers the order, so the census and report are not fenced), then end the run `escalated` through phase 10, naming the phase.
5. **Apply it yourself**: append each discovery, deviation and assumption to `<run>/discovery/ledger.md` — the next builder
   reads it, and what is not there is lost to it — append the
   evaluator's verdict-ledger lines to `<run>/evaluation/.verdicts-<target>.jsonl`, and state what the result changed. Nobody else writes these.

## Between rounds — the feedback goes into the plan

A round is plan, build, test. After a `loop` or a `fix-findings`, and before the first order of the new round:

1. **Read what failed first**: `K plan trace --slug <slug> --round <R-1>` (when a judge ran), the round checks, the build
   note and the gate agent's entry; after `fix-findings`, the findings that entry names, with their repros. Keep that list: once a case is added, the same trace also calls it ungraded.
2. **Add a case for each behaviour no case row names yet** — a bug filed beyond its case, an earlier scenario this round
   broke, a reason the gate agent gave for looping over a PASS, a finding sent back. It goes under the requirement it breaks, with a new id,
   the values that failed, and the check. Rows already there stay as they are, and a red lint, typecheck, build or
   launch gets no row: it travels in the fix order.
3. **Name a check the slice already runs** where the test belongs in that file. A new command changes the score's
   denominator, so that attempt is kept whatever it scores.
4. `K plan check --slug <slug>` exits 0. Plan Review is not crossed again.

Then build what `K plan next` lists: a slice that owns a case the last verdict did not grade is offered again, green or not.

## Build a slice

`K plan next` names each ready slice with its attempt `A` and its operation (`execute`, or `fix` when the last verdict
failed it). Dispatch `task-executor` with that operation, `payload.slice` = the slice, `payload.scope_contract` =
`<spec>plan.md`, and a substrate whose `allowed` is exactly the slice's `files`; a `fix` also carries the failures
`K plan trace --slug <slug> --round <R-1>` lands on this slice, as `payload.bugs`. `K order open` refuses an order that
reaches outside the slice or whose `depends_on` is not green. The worker tries the command of the case it is on and does not run the whole slice check. After its result lands, first ask
`K plan proofs --slug <slug> --slice S --round R`: exit 1 names the quick cases whose check nobody has seen fail. The result goes back **once**, like an invalid one, with that list; what is still missing then goes to the gate agent at GATE L2. Then **you run the slice check, once**,
with `K verify slice "<spec>plan.md" --slice S --round R --attempt A`. It runs the slice's quick checks; the slow ones are the round's. Read `status` from the JSON on stdout, never from the exit code (a `kept` red-but-improved attempt exits 1):

| `status` | You |
|---|---|
| `kept`, overall green | the slice is done for this round |
| `kept`, red | the next attempt builds on this tree; fold the digested errors into its order |
| `rebased` | the checks changed, so there was nothing to compare with: the tree is kept. Green is done; red takes the next attempt |
| `reverted` or `crash` | the tree was restored; try again. `left_unreverted` names files kept as they are because another slice worked on them since: put them in the next order's `digested_errors` |

`K plan next` counts the attempts: a slice at `attemptBudget` without a green, and every slice behind it, is listed
`exhausted`. It never stops the round. **Nothing is built after a passing Verdict except as a new round**: GATE L4 refuses `ship` over a slice no judge saw. Slices that are ready together share no file, so they build at once, up to
`maxParallelScopes`. Check that `<run>/receipts/dispatch.jsonl` attests each dispatch: one with no receipt did not run the shipped worker.

## The breakers

`maxRounds` ends the run: after a failed round R = `maxRounds`, GATE L3 says `stop`. `attemptBudget` ends one slice. Neither ends the run from outside — both route to the census, which compares what is green against the baseline and ships what works. A run killed from outside ships nothing.

## Sub-commands

`/ship` with none runs the whole loop. A sub-command does one activity of it:
`plan` — write the plan and cross GATE L1, then stop; `stop` — the census over the run in hand;
`status` — `K run status --slug <slug>`: the head of the decision log, the gates crossed and by whom, and `<run>/override.md` if a person left one (the run never waits for it);
`retro` (`/retro`, `/retro --scan`, `/retro --research <stack>`) — `resources/retro/retro.md`, one file for all three; `/retro --fix [rule id]` — `resources/retro/fix.md`; `/retro --score` — `resources/retro/score.md`;
`intake <path>…` (`--check` writes nothing) — the language gate alone, `resources/intake/language.md`.

## Resume

`/ship` again over an open run is the resume (over a closed one, phase 0 reports the ending and stops): `init run` refuses and prints what is on disk, and you continue from the phase table, reading files and nothing else. With no `L0` row of status `ok`, put GATE L0 first.
A run closed without shipping is reopened by `init run --force`, which resolves every order nobody answered as abandoned and moves the replaced run's orders, results and reports to `<run>/archive/` before it writes.

## Index — which file answers which row

Every phase row, step 0 and every sub-command is on one line. A file with rows opens with the four-row
contract; a line with `—` is a file the others read.

| Rows | What | File |
|---|---|---|
| `step 0` | open the run: the pitch, the collect-list, `init run`, the profile, the launch record | `resources/intake/open-run.md` |
| `sub-command` | `intake`: the language check and translation, alone or inside step 0 | `resources/intake/language.md` |
| `0`, `2`, `4`, `7` | the run has ended; a dispatch; build a slice | this file |
| `3`, `5`, `6` | what to send the gate agent at each gate | `resources/gates.md` |
| `1` | the plan: five tables, the plan check, Plan Review | `resources/plan/plan.md` |
| `8` | the census, the baseline comparison, the cut list (GATE H) | `resources/ship/census.md` |
| `9` | the ship report | `resources/ship/report.md` |
| `10` | before the close, at every ending: reflect on the run, file what it taught | `resources/retro/reflect.md` |
| `sub-command` | `retro`, `retro --scan`, `retro --research <stack>`: rules a person files, from feedback, the project on disk or the platform's docs | `resources/retro/retro.md` |
| `sub-command` | `retro --fix`: a rule that advice did not keep becomes a check of the project | `resources/retro/fix.md` |
| `sub-command` | `retro --score`: whether the rules are making later runs go better, read from the runs' own records | `resources/retro/score.md` |
| — | the template of the plan | `resources/plan/templates/plan.tmpl.md` |
| — | the order for each operation: substrate, payload, where each field comes from | `resources/orders.md` |
| — | which knowledge-base file is read where, and under what name a rule is filed | `resources/guidance.md` |
| — | what a round is; the attempt loop; why the loop stops where it does | `resources/build/round.md` |
| — | what the intake translation keeps and what it changes | `resources/intake/preservation.md` |
| — | the contract an activity file opens with | `resources/contract.md` |
