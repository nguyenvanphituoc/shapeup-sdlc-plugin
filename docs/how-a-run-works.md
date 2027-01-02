# How a run works

The reference: what the runtime holds and how it fails, the workflow, each gate, and what is kept where. What an agent
needs in every session is the short harness block in `AGENTS.md`; this page is for the people who run it and work on it.
The workflow diagram and the gate table are written from the blueprint by `npm run docs:workflow`; do not edit them by hand.

## Enforcement model

A three-phase Shape Up loop driven by `/ship` — the `building` skill, in your own session. The loop is guidance you follow; the runtime holds five things and nothing more, so expect hook denials and gate answers, not arguments:

- **The receipt.** Opening a run writes a receipt (with the run's id, the intake's digest and the plugin copy that answered), the launch record, and the pointer every hook reads. A run that left no receipt did not happen.
- **The gate resolver.** Every gate resolves from an answer the kernel gives on evidence or the gate agent records under its own name, and the decision's source is written to a ledger. An answer chooses among the answers a gate allows; it never supplies the evidence that makes one allowed: a Verdict `pass` needs an evaluation that says PASS, and a run with no evaluation records `not-evaluated`.
- **The slice check.** A slice's quick checks are run by the kernel, scored against the last kept attempt, and the artifact is hashed. The tree moves forward only when the score improves, or holds on a green one.
- **The write fence.** While an order has no result, a write outside that order's substrate is refused. Writing a committed file whose text names a run-trace path or a `TASK-` id is refused at the write.
- **The dispatch receipts.** Each dispatch leaves a row naming the agent the host says ran, with the tokens, duration and model the host measured beside the model the call asked for, so "the artifact exists" is never mistaken for "the shipped worker produced it", and "the record asked for this model" is never mistaken for "this model ran". The row also names the rules the kernel chose for that order (by revision), so which rules a worker had is a record and not a recollection.

**There is one workflow.** Every pitch takes every step; a large one has a longer plan, not more steps. It is built as one slice unless some of the work shares no file with the rest and needs nothing from it, which then builds beside it. The plan is one committed file, `plan.md`: requirements, the cases each one answers at its edges, the flows a user touches, the slices that get built, and the risks. A gate whose evidence is on disk and that nothing contests is answered by the kernel, and the ledger records it with the source `mechanical`; every other gate is answered by the gate agent.

Everything else in the workflow below — sequencing the phases, applying a worker's result, counting attempts against the budget, the census, the ship report — is the loop's own discipline, written down in the skill and checked by nothing but the PO and the evaluator. Where this file says "the loop does X", no script verifies it.

- Hook-denied: dispatching a worker without a schema-valid WorkOrder (a worker agent named with no order at all included), or with one that was never opened; writing outside the live order's substrate; writing a path a different dispatch's order owns; writing a committed file whose text names a run-trace path or a board id.
- **The tier-direction rule is refused at the write.** A committed file cannot carry a `.shapeup/` path or a machine-local task id (`TASK-NNN`) — the run trace is gitignored, so either one resolves only where it was written. The knowledge base is outside the rule: those files are instructions, not references anyone resolves.
- **Attested, not assumed.** A dispatch leaves a receipt naming the plugin's own agent as the host resolved it. A dispatch that fails is answered by the sub-agent improvising the craft, which every other check accepts — so the receipt, not the artifact, is the evidence the shipped skill produced it.
- A run is unattended: the kernel or the gate agent answers each gate in the PO's place, and the decision's source is ledgered. The Round Close gate is advisory over unfinished slices and warns instead of blocking, but a round with no green slice at all can never cross it; a later `hold` withdraws an earlier `ship`; the Ship Sign-off gate reads the census file, the run's QA record (was a hunt owed, and did it run a charter or get an explicit `skip`) and the models on the dispatch receipts (no `exec` or `eval` worker ran below the floor; a model other than the one the launch record asked for is written into the gate's row, not refused) and, before any answer may say `ship`, that nothing was built after the last passing Verdict: what ships is what was judged.
- **Every run ends on a record.** Closing a run writes its status, its cause and its timestamp, and retires the fence's pointer, so an ended run stops fencing the checkout. A `shipped` ending is refused unless a Ship Sign-off row of the same run says `ship`, and the record names that sign-off; `escalated` and `aborted` need none. No gate waits for a person: the gate agent answers it in the session that reached it, and a run that cannot go on closes `escalated` or `aborted` with its reason. A run reflects on itself *before* it closes, at every ending, and the close writes the run's row in a local cross-run index from the kernel's own records — the counts a lesson must clear are never the loop's own.
- **Your slices decide your concurrency.** Two slices that share a file never build at the same time: an edit is read-modify-write and concurrent writers silently drop each other's work. The plan check refuses a shared file between slices that do not depend on each other, and an order is refused until the slices it depends on are green.
- The build+eval loop breaks only two ways: the evaluation passes → QA → Ship, with at most one more round when the Cut-List Review sends a finding back; or the outer `round_budget` is exhausted. A slice exhausting its per-slice `attempt_budget` queues a Cut-List Review proposal and never blocks the round; budget trips route to the Cut-List Review, so what is green ships and the run is never killed from outside. A plan of one slice has nothing else to ship: until that slice is green, the round cannot close.

### Enforcement by host

The five things above are described for Claude Code, where every one is wired. On Codex and the ChatGPT desktop
app (installed as a plugin, or with `npx shapeup-sdlc init --target codex`; experimental) and on Antigravity CLI
(`npx shapeup-sdlc init --target antigravity` / `agy plugin install`; experimental) the table is what holds:

| Held by the runtime | Claude Code | Codex / ChatGPT desktop | Antigravity CLI (`agy`) |
|---|---|---|---|
| The receipt, the gate resolver, the slice check | yes | yes — they are commands, not hooks | yes — they are commands, not hooks |
| The write fence and the tier-direction rule | yes | yes, from the patch text — once the plugin's hooks are trusted; a run checks this when it opens and stops if the fence does not answer | yes, on `write_file` and `edit_file` (`PreToolUse`) from root `hooks.json`; not yet recorded live |
| The safety spine on shell commands, secret reads included | yes | yes | yes, on `run_command`, `read_file`, `write_file`, `edit_file` and `ask_question` |
| A dispatch without a valid WorkOrder is refused | yes | yes — the order is read from the dispatch message | yes, on `invoke_subagent` and bare worker agent tools |
| The dispatch receipts | yes | partly — the host records that the agent started and the model it ran on; which skill it loaded is the worker's own word, labelled so | partly — `PostToolUse` records `host-dispatch` and `model` if reported; which skill it loaded is the worker's own word (`attest`), labelled so |
| A lesson cited from a dispatch receipt | yes | **no** — no receipt there names a skill the host attested | **no** — no receipt there names a skill the host attested |
| The rule selector (the kernel chooses the rules an order loads) | yes | yes — it is a command run when the order opens | yes — it is a command run when the order opens |
| A worker limited to a short tool list | yes | **no** — the write fence and the safety spine bound it | yes — native `agents/*.md` carry a YAML `tools:` list |

ChatGPT on the web runs no hooks and no local kernel, and is not a supported host. A model outside the Claude family
must be ranked by the model floor or named at launch with `--accept-unranked-models`.

### Failure posture

Every guard fails **open when it cannot tell** and **closed only when it can prove**: a guard that stops legitimate work gets switched off, and a switched-off guard enforces nothing. Each row is what the guard lets through on a doubt, and the only things it refuses.

| Guard | Lets through when it cannot tell | Refuses once it can prove |
|---|---|---|
| **Shell and read safety** | a payload it cannot read; a command no rule names | a destructive command (a recursive delete of something unrecoverable, a force-push, a push to the main branch, a hard reset, a destructive SQL statement); a read of a secret file; a write to its own overrides file |
| **Dispatch check** | a payload it cannot read; a dispatch that names no order and is not one of the plugin's workers | one of the plugin's workers dispatched with no order; a named order that is missing, unreadable, not valid against the schema (a field the schema does not name included), or never opened |
| **Write fence** | no run open; a run pointer that cannot be read or names an order that is not there; a run whose live orders declare no substrate; a folder that is another project; a call with no file path | a write outside the live order's substrate; a write to a path the order froze; a committed file whose text names a run-trace path or a board id |
| **Dispatch receipt** | everything: it only records | nothing |

Three things hold across the rows. A guard that lets a call through still leaves a row in the decision ledger, an unreadable payload included, so "permitted" is told apart from "never ran": a call that went through with no row means the guard did not load. The one channel that fails closed is the safety overrides file: a malformed one is read as absent, so a parse error can never switch the safety rules off. And a new guard takes the same shape: open on doubt, refuse on proof, one ledger row either way.

### Workflow at a Glance

```mermaid
flowchart TD
    shaping["Phase 1 — Shaping"] --> betting{"Phase 2 — Betting\nPO decides"}
    betting -- reject --> shaping
    betting -- bet --> open
    open --> intake_review{"Intake & Config"}
    intake_review -- "proceed" --> plan
    intake_review -- "abort" --> reflect
    plan --> plan_review{"Plan Review"}
    plan_review -- "proceed" --> build
    plan_review -- "abort" --> reflect
    feedback --> build
    build --> round_checks["round checks"]
    round_checks --> launch
    launch --> round_close{"Round Close"}
    round_close -- "proceed" --> evaluate
    round_close -- "abort" --> reflect
    evaluate --> verdict{"Verdict"}
    verdict -- "pass" --> hunt_review{"QA Edge Hunt"}
    verdict -- "loop" --> feedback
    verdict -- "stop" --> census
    hunt_review -- "run" --> hunt
    hunt_review -- "skip" --> census
    hunt --> census
    census --> cut_list_review{"Cut-List Review"}
    cut_list_review -- "accept-cut-list / ship-all" --> report
    cut_list_review -- "fix-findings" --> feedback
    report --> sign_off{"Ship Sign-off"}
    sign_off -- "ship / hold" --> reflect
    reflect --> retro_review{"Retro Ownership"}
    retro_review -- "skip / file" --> learn
    learn --> close
```

### Gate names

The kernel answers a gate below when the evidence on disk is enough and nothing contests it; otherwise the gate agent does, standing in for the PO: it reads the run's decision log first and writes its decision (a baseline first when it files rules). This document and the commands call a gate by its
plain name; the last column is the machine id the same gate carries in `decisions.jsonl` and
`gates.jsonl`, and is the only place an id appears here.

| Gate | What it decides | Who answers | Id in ledgers |
|------|-----------------|-------------|------|
| Intake & Config | The run's settings fit the pitch's appetite and the project | gate agent | `L0` |
| Plan Review | The plan covers the pitch: every clause is a requirement, its edge cases say what should happen, every breadboard Place with UI affordances is a screen, each slice names where a user reaches it and none merely waits for another, and every risk has an answer or an accepted cut | kernel, else gate agent | `L1` |
| Round Close | The round's work is fit to evaluate: which slices are not green, which of the round's own checks are red, and which cases have a check nobody saw fail | kernel, else gate agent | `L2` |
| Verdict | What follows from the judge's verdict within the round budget; the verdict itself is not graded again | kernel, else gate agent | `L3` |
| QA Edge Hunt | Whether the running app is hunted for what the evaluation did not probe. A hunt is owed on every run; it is skipped only for a reason the record can carry | kernel, else gate agent | `QA` |
| Cut-List Review | The census's list is what should ship, against the baseline and never the ideal; a finding that breaks a requirement may go back to the build, once per run | kernel, else gate agent | `H` |
| Ship Sign-off | Go or no-go on the whole run | kernel, else gate agent | `L4` |
| Retro Ownership | Whether what the run taught is worth filing, and which reader owns each lesson | kernel, else gate agent | `COACH-1` |

**Note on Round Close:** a round with no green slice can never cross it — the resolver refuses whatever is
answered. A round with some slices still red *can* cross on the gate agent's answer; the row is flagged `warn` and
names them — a signal that evaluation ran over incomplete work, not a bug in the harness.

Three phrases recur below instead of symbols:

- **Slice** — one row of the plan's Slices table: the requirements it owns and the files it may write.
- **Preflight** — the refusals made before planning is paid for: the worker roster and the model floor.
- **QA finding** — logged with no verdict and no score; QA discovers, it never blocks.

### Phase 1 — Shaping (`/shapeup`)
1. Set Boundaries → `/shapeup shaping`
2. Risks & Rabbit Holes → `/shapeup spike` (where something is unknown)
3. Find the Elements → `/shapeup breadboarding`
(The completed pitch is formed by `shaping.md` + `breadboard.md`. The loop finds the breadboard beside the pitch or in `shaping/`, takes one named with `--breadboard`, or reads it inline in a single pitch file, and hands it to the plan. Every UI affordance of the breadboard has a row in the plan's Flows, or is cut on the record under Risks.)

A plan with screens also says where their look comes from (`design_source`): the builder takes the project's tokens and components, or the nearest screen as the pattern, or for a first screen the platform's own look and one small file of named roles.

### Phase 2 — Betting (PO governance, no skill)
Betting Table: PO decides; rejected pitches loop back to raw idea.

### Phase 3 — Building (`/ship`)

`/ship <pitch>` runs this phase end to end, in your session, through the `building` skill. Which step comes next is read
off the run's files by the kernel each time the loop asks, never remembered, so a run killed anywhere goes on by asking
again. The kernel points the way and does not hold the loop to it: an order, a gate or a close that was not the step the
run was on is recorded with the run. This block keeps only the shape and what holds it.

| Step | Gate after it | Done by |
|------|---------------|---------|
| Kick-off (`/ship intake` alone: a non-English pitch gets an English copy and a glossary, and the run opens on the copy) | **Intake & Config** (preflight first: the worker roster and the model floor) | the loop |
| Plan — read the pitch and the code, write `plan.md` (`/ship plan` stops here) | **Plan Review** | the loop (**plan**, no sub-agent) |
| Build — per slice, each quick check shown to fail without its behaviour, then run by the kernel once per attempt, substrate-fenced, then the project's whole-tree checks and the plan's slow checks once per round; slices that do not depend on each other build at once (`--parallel-scopes N`, default 4) | **Round Close** | `task-executor` worker |
| Evaluation, once per round — the plan's cases, citing the slice checks; a slow check is read from the round's record while the code is unchanged | **Verdict** (FAIL → what failed goes into the plan as cases, then the next round fixes the slices they name) | `spec-evaluator` worker |
| QA Edge Hunt, after the first PASS — six lenses minus what the evaluation covered; findings with a repro, no verdict (`--no-qa` skips it, on the record) | **QA Edge Hunt** | `qa-edge-hunter` worker |
| Census — QA findings, the discovery ledger, slices out of attempts, compared with the baseline, never the ideal | **Cut-List Review** (a finding or a red slice sends it to the gate agent; `fix-findings` puts a finding that breaks a requirement into the plan and opens one more round, once per run), then **Ship Sign-off** | the loop (`/ship stop`) |
| Ship report (`REPORT.md`, frozen at Ship Sign-off), then reflection at every ending, then close | **Retro Ownership** | the loop |

**Traceability.** The plan registers the pitch's clauses as `REQ-<n>` rows, one atomic clause each, ids frozen once
assigned. Each requirement answers five kinds of case (`happy`, `boundary`, `invalid`, `state`, `failure`), each
with a command that proves it or a stated reason it does not apply. A verdict criterion is a case id, which is the
edge a FAIL travels back along: case → requirement → slice.

**Where a check runs, and on what data.** A project profile may declare a `Surfaces` table (what is started, how it
is known to be ready, how it is stopped, what drives it, whether it is shared or exclusive) and a `Seeds` table (the
commands that load each data profile). A slow case names its surface and seed. The round's checks then run in two
phases: the static ones first, then, for each surface, start it, seed it and run its cases; every close stops what was
started. Seeding is refused in a production environment. The hunter's evidence files are checked mechanically: they
exist inside the run's own folder, a screenshot is an image, and each matches the digest the report gives.

**A judge or hunter that asked instead of answering.** The run names it (`held`) with the question. Once the cause is
gone — a tool the session was denied, a service that was down — the loop hands the same order out again, at most twice;
the replaced order and result are kept in the run's archive. A result that graded anything is never handed out again.

**Rules between the roles.** A PASS grades every case; a slice that did not go green in the round has its cases
graded FAIL; every case graded FAIL reaches the next round, bug filed or not, addressed to the slice that owns its
requirement. A hunt that reached the app and ran no charter is a failed hunt: sent back once, then reported
`not-hunted`, never as QA that ran. What remains after a run becomes a new raw idea.

**Planning runs under its own write fence.** The plan is opened by an order that stamps its write contract; while it
is open, the staged pitch and breadboard, the project profile, the run's receipts and ledgers and the order and
result files are frozen, and the only file written is the plan.

**Two preflight refusals, before anything is spent.** Opening a run refuses when the worker skills are not on disk,
and when the launch record's `exec` or `eval` model is below the floor (sonnet or above; `qa` is not checked, nor
`eval` under `--no-eval`). Agents are defined with `model: inherit`, so the loop passes the record's model on every
dispatch; Ship Sign-off reads the model each receipt says ran, refuses `ship` over a worker below the floor, and
writes a model other than the record's into the gate's row and the ship report.

**Ship Sign-off reads four things and nothing else** before any answer may say `ship`: when the last slice was built against the last passing Verdict, the census file, the run's
QA record (a run whose round passed needs a hunt that ran a charter, or the QA Edge Hunt gate answered `skip`), and
the models on the dispatch receipts.

**Lessons.** Before a run closes, at every ending, the loop proposes lessons from the kernel's own records, the gate
agent answers Retro Ownership, and the kernel narrows `file` to `skip` unless a lesson's citations match rows it
wrote and its failure class recurred or cost an attempt or a round. A filed lesson starts on **probation**: later runs promote
it, expire it, or mark it `needs-check` when its failure came back although the rule was loaded: advice was not enough. Outside a run, `/retro` files what a person decided — from feedback,
`--scan` (the project on disk) or `--research <stack>` (official documentation only) — and asks the PO which reader
owns each rule. `/retro --fix` turns a `needs-check` rule into a structure change, a type, a lint rule or a test of the project: the PO agrees to the change
first, and the rule becomes `enforced` only when the kernel has seen that check fail on the old mistake. `/retro --score` says, from the runs' own records and never from a reflector's word, whether the rules are working: per failure class, whether the runs that had a rule for it had that class less often than the runs that did not, with the counts, and which rules name no class and so cannot be scored. It refuses a verdict on too few runs. Readers: `task-executor`, `qa-edge-hunter`, **plan** and **building**; never
`spec-evaluator` (single judge) and never the census. **Guidance never decides a gate**: a rule may add a question
or a check to a gate block, never an answer, a skip or a wider substrate.

Everything discovered funnels into `.shapeup/<slug>/discovery/ledger.md`; the loop appends each worker's
discoveries from its result. A new behaviour found during the run is a new case row in the plan.

### Architectural Invariants
- **The gate agent is the one agent that reads the run's history.** It is started anew at each gate and each question, reads the decision log first, and is the log's only writer; it is not a pipeline worker and takes no order. The loop never answers a gate in its place.
- **Single judge** — verdict belongs to `spec-evaluator`; QA has no verdict, no score.
- **Evaluation exactly once per round** — QA sits after PASS and runs once; a finding it files can open one more round, which is judged like any other.
- **Ledger = single source of truth** — every discovery flow writes only its own section, and the loop is the only writer of it.
- **QA is a level-up, not a gate** — it never blocks on what it finds; `--no-qa` or a `skip` answer skips it on the record; the round budget outranks the Hunter. What it cannot do is go missing unrecorded: Ship Sign-off refuses `ship` over an owed hunt that never ran.
- **Role separation** — Evaluator grades, task-executor fixes, QA discovers.
- **Envelope port** — every dispatch is WorkOrder in / WorkResult out; a malformed order is hook-denied; the loop checks a result against the schema before it applies it. Workers: stateless, craft-only, pipeline-blind.
- **A check has to be able to fail** — the builder shows each quick check red without the behaviour it names, and once per slice red with its hook-up taken out at the call site; Round Close goes to the gate agent over a case or a call site with no such proof, or a picture its builder did not open, and the evaluator repeats a few of them. The evaluator opens each case's picture itself, and no pass is recorded over one it did not list. That a proof is true is the builder's word until it is repeated.
- **The witness is mechanical** — a verdict cites each slice check by an artifact whose hash the evaluator re-computes through the kernel, so no shell hashing tool needs a grant; a green one is evidence about the fixtures, not about whether the feature was built.

## Setup & Execution

- Orders/results live in `.shapeup/<slug>/orders|results/`; the envelope schemas ship with the plugin runtime, not with any individual skill, so every worker validates against the same copy.
- The plugin's run entry points need a one-time permission grant — `npx shapeup-sdlc init` writes it into `.claude/settings.json` (`permissions.allow`), and so does the plugin's own `/shapeup-sdlc-plugin:init` when the plugin is already installed (it does not register the plugin a second time at project scope); without it a headless run stalls at step one. That grant is necessary, not sufficient: it covers the run's own deterministic entry points, not the generic file edits every worker skill makes constantly, or any command a worker reaches for beyond the grant's own exact shape. A truly unattended run also needs a Claude Code permission mode that covers those (`acceptEdits` at minimum) — the plugin cannot grant that on your behalf. Two facts about how grants reach the run's workers, both measured: a worker dispatched inside a run takes its permissions from the project's settings file, not from flags given to the launching session, so a tool the workers need belongs in `permissions.allow`; and every work order names the plugin's kernel by absolute path, because a command that spells it through a variable is refused in a headless session before any permission rule is read.
- The grant is necessary but sits under two more layers this plugin cannot reach either. A fresh
  checkout is an **untrusted workspace**, and Claude Code discards the whole permission grant — every
  rule in it, not only this one — until the workspace is trusted; the installer detects that state and
  tells you, because trusting a directory to run code from is your decision to make, never a package's
  to make for you. Above workspace trust sits Claude Code's own **auto-mode classifier**, which can
  still block a call the grant already covers, invisibly to anything this plugin ships — no rule or
  hook here can see it, let alone override it. When either layer stops an automated run, drive the
  Build step by hand — write the order, dispatch, check the result, run the slice check — one call at a time, until
  the run can resume unattended again.
- **The decision log** (`.shapeup/<slug>/decision-log.md`) holds one entry per gate and per question — the decision, the reason, the answers rejected, the files read, what it rests on and what it assumed. It carries the context from gate to gate and is what the PO reads after the run; the ship report prints it at the top, entries to look at first on top.
- Two storage tiers: COMMITTED `shapeup/<slug>/` (shaping, `plan.md`, project-profile, `REPORT.md` frozen at Ship Sign-off) vs GITIGNORED `.shapeup/` (orders/results, slice-check, evaluation and QA artifacts, ledgers, metrics, gate answers, and the launch record).
- **A closed run leaves a feedback file**, `.shapeup/_feedback/<run id>.json`: minutes per phase, what each round failed for, checks sent back for a proof, lessons kept and refused, writes denied. It is written from the kernel's own records, stays on the machine, and is what to hand over when reporting how a run went.
- **Opening a run stages nothing.** The run is driven by the loop in your session, so there is no script to copy into your project and no launch to authorise beyond the two kernel Bash rules; opening writes the run's own trace and the **launch record** (`.shapeup/<slug>/run-args.json` — the models, budgets, dial and skip switches the run was launched with), and a run already open keeps the record it has.
- **A write the substrate does not cover is denied for as long as the dispatch is in flight, and no longer.** A dispatch is live from the moment its order is opened until a result for *that* dispatch lands. A written order that has not been opened is a draft: it fences and permits nothing, so it can be corrected, and the loop can write the next build order while another slice is still building. An order in flight cannot be rewritten through the edit tools. The fence is armed by a pointer the loop sets when it opens an order, and it is enforced only while the pointer exists on disk: a missing pointer allows every write, which is why the loop sets and retires it through a command that reads it back instead of writing it by hand. **Every close retires the pointer**, so an escalated or aborted run stops fencing the checkout the moment it ends. An order nobody answered is resolved by abandoning it (the loop does this before it reports a dispatch that failed) or by re-opening the run with `--force`; either writes a self-labelled synthetic result, which is also what lets a count of attempts tell work nobody did apart from work that failed. Re-opening with `--force` also moves the replaced run's orders, results and reports into an archive folder of the run trace, so none of them can answer a gate of the new run. What the fence gates is narrower than "the project": it is this assistant's own edit path (a direct file write or edit call) outside the live order's substrate; a shell command, `git`, or any other editor still writes straight through it — except that the builder is refused a heredoc into the project while a build is in flight. The committed tier is never a worker's to write: those files belong to the orchestrator, whose window is a phase boundary rather than the middle of somebody else's order.
- **The knowledge base is a table of rules, and the kernel chooses from it.** A rule is a small file: a reader, a condition (the kind of order, the planning step, the project's archetype, the gate, the failure class an order carries), a status and a body of about a hundred words. When an order opens the kernel reads the order, applies each rule's condition, stays inside a token budget, writes the chosen rules to one file the worker reads, and records the set on the order and the dispatch receipt. A rule steers craft: it may add a question or a check to a gate block, never an answer. Some rules are checks the kernel runs itself over a slice's checks; they report to the worker and never move a verdict or a gate. The lint refuses a malformed rule, a condition nothing can emit, a rule for the judge or the census, and one that tells a gate what to answer. A project that still has the old whole-file layout is read as before until it is split; the installer splits it and keeps the old files.
- Every run has a `run_id` — the receipt mints it, and orders, slice-check artifacts, trial rows and hook decisions all carry it. It is the only key that separates two runs of the same feature: everything else (`order_id`, round/attempt) repeats. It is **not** a time boundary — `/ship` over an open run resumes the same run and reuses the key, so one `run_id` legitimately spans every session after a kill.
- Contracts: markdown on disk, JSON on the wire.
- Never hard-code a storage root — generated paths resolve through the shared path resolver.
- Hooks file under the project root they find above the shell's working directory (a run pointer, the committed tier, or a git boundary), never under the folder a worker happened to `cd` into — so a sub-folder shell neither splits the decision ledger nor slips the substrate fence. Nor does a folder inside the project that only looks like one: a copy of a plugin, or a vendored package, with a `shapeup/` folder of its own is looked past while a run is open above it. A separate git repository inside the project is not looked past: it is taken as its own project, and the run's fence does not reach into it.
