# Glossary

The terms you need to *use* the harness are in the
[README's glossary table](../README.md#glossary). This page adds more of them and the internals — the
vocabulary you only need if you are extending the harness rather than running it. Terms from outside the harness
(shift left, fuzzing, lint rule, and the like) are in the [working vocabulary](vocabulary.md), each checked against sources.

## Terms you meet while running it

| Term | In plain English |
|---|---|
| **round** | One build → evaluate cycle. A FAIL verdict starts round *r+1*. |
| **slice check** | The kernel's own run of a slice's quick checks, after each build attempt. A slice counts as built only when it passes. It writes an artifact to disk that the evaluator must cite. Earlier versions called it the T0 check: the folder `t0/`, the `t0_*` fields and the `t0.*` signals keep that name. |
| **enforced** | The status of a rule that a check of the project now holds. `/retro --fix` sets it after the kernel saw the check fail on the old mistake; the rule is no longer loaded. |
| **run feedback** | `.shapeup/_feedback/<run id>.json`, written when a run closes: minutes per phase, what each round failed for, checks sent back for a proof, lessons kept and refused, writes denied. Local; nothing sends it. |
| **proof** | What a builder returns per quick case: the behaviour it took out and the assertion that then failed. It shows that the check could have been red. It is evidence that a check can fail, not a formal proof that the code is right. |
| **slow check** | A case's check that builds an app or drives a device. The plan marks it `runs: round`, and it runs once per round instead of at every attempt. |
| **substrate** | The exact list of files one dispatch is allowed to write, stamped into its work order. A hook blocks anything outside it — and anything the order marks frozen. |
| **slice** | One row of the plan: the requirements it owns and the files it may write. What one worker builds. A plan has one unless parts of the work can be built at the same time. |
| **plan** | The one committed planning file: requirements, cases, flows, slices, risks. |
| **mechanical** | The source a gate's ledger row carries when the kernel answered it from evidence on disk, with nothing contesting it. |
| **affordance** | The thing a user can actually click, type or call. UI is graded on affordances, not on looks. |
| **gate agent** | The agent that stands in for the PO during a run, started anew at every gate and every question the loop cannot settle from a file. It reads the decision log first, decides, appends its decision (a baseline first when it files rules), and records the gate's answer under its own name. |
| **decision log** | `decision-log.md` in the run's trace: one entry per gate and per question, written only by the gate agent, printed at the top of the ship report with the entries to review first on top. It is how a later gate knows what an earlier one decided. |
| **gate** | A checkpoint in a run, called by its plain name (Intake & Config, Plan Review, Round Close, Verdict, QA Edge Hunt, Cut-List Review, Ship Sign-off, Retro Ownership). The kernel answers when the evidence is enough, the gate agent otherwise; Round Close is advisory: it can be crossed over unfinished work, recorded as a flagged `warn`. |
| **discovery ledger** | The one file everything found mid-run gets written to, so nothing is lost between rounds. |

## Shape Up terms

Inherited from [*Shape Up*](https://basecamp.com/shapeup); the harness uses them with their
original meanings.

| Term | In plain English |
|---|---|
| **appetite** | How much time the work is *worth*, decided before the design. The opposite of an estimate. |
| **shaping** | Roughing out a solution at the right level of abstraction — concrete enough to build, loose enough to leave room. |
| **breadboarding** | Sketching a flow as places, affordances and connections, with no visual design. |
| **pitch** | The shaped write-up that goes to the betting table: problem, appetite, solution, rabbit holes, no-gos. |
| **betting table** | Where a human decides what gets built this cycle. Rejected pitches go back to raw ideas; nothing is a backlog. |
| **hill chart** | The picture of *figuring out* versus *doing*. Shape Up's own; this harness no longer renders one. |
| **scope hammer** | Ship-time triage: cut scope to hit the appetite rather than slip the date. Compare against the baseline, never against the ideal. |
| **rabbit hole** | A part of the problem that could swallow the whole appetite. Named in the pitch so it can be avoided or spiked. |

## Internals (for contributors)

You should not need these to use the harness. They exist to make the guarantees above
mechanically true rather than aspirational.

| Term | In plain English |
|---|---|
| **work order / work result** | The JSON envelope every worker receives and returns. Workers are stateless: everything they used to write into shared files, they now return as data. |
| **envelope port** | The dispatch path — the loop writes the order, a `PreToolUse` hook validates it against a schema, the loop checks the result against the result schema and applies it. |
| **resume** | How a run finds its place again: `/ship` over an open run reads the next phase off the files on disk, never from stored status or the conversation, so a killed session picks up where it died. |
| **single writer** | The loop performs *every* ledger write, so parallel slices cannot corrupt shared state. |
| **pure worker** | A skill containing craft only, with zero pipeline knowledge — it cannot know or care where it sits in a run. |
| **zero-memory handoff** | Each build attempt is a fresh subagent that sees only what the order put in the envelope, never prior chat. |
| **slice disjointness** | Two slices that do not depend on each other share no file — what makes parallel building safe. `plan check` refuses otherwise. |
| **circuit breaker** | Two nested retry budgets — an outer one on rounds, an inner one on per-slice build attempts. An exhausted slice queues a cut proposal rather than blocking the round; every other exhaustion routes to the ship gate so whatever is green still ships. |
| **discovered task** | Anything found mid-run that is not in the plan. It goes to the ledger, never silently into the build. |
| **knowledge base** | Committed rule files, one rule per file under `shapeup/knowledge-base/rules/<reader>/`, written by `/retro` from your feedback (or by a run reflecting on itself, on probation until later runs show the rule worked) (or by `/retro --scan` from the project on disk, or `/retro --research <stack>` from the platform's official documentation, every rule confirmed by you), chosen by the kernel for each order and read by the two coachable workers (`task-executor`, `qa-edge-hunter`), by the planning step at each plan step, and by the loop and the gate agent for the loop's own rules. Guidance only: it never decides a gate. |

## Naming conventions

| Pattern | Meaning |
|---|---|
| QA finding | A hunt result that does not block ship; the ledger marks it with `~` |
