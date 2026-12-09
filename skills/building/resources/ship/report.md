# Ship — the ship report

| Contract | |
|---|---|
| Phase | `14` |
| Order | `none` |
| Gate | `L4` |
| Done when | `<spec>REPORT.md` exists |

## The ship report

After GATE H and before GATE L4, write `shapeup/<slug>/REPORT.md` — frozen at L4, committed, so it carries no run-trace path and no board id
(cite use cases and scope ids instead; the fence refuses the write otherwise). Its first line says what this is: **a ship is not a pass**, so
a shipped FAIL opens with `Shipped over a FAIL verdict, with the cut list below`, never with the title alone. Then:

- **Decision log** — directly under the title and status line: the run's decision log (`<run>/decision-log.md`) carried across as text, entries marked `Review first: yes` on top, the rest in order. It is the PO's one file to read after an unattended run. The report is committed, so strip run-trace paths and board ids from the entries and cite use cases and scope ids instead.
- **Learning** — directly under the decision log: what the knowledge base did for this run and what it will do at the close. Run `K kb review --slug <slug>` and say, in words, for each rule on probation whether the runs so far promote it, expire it or retire it, and why ("the class had happened in three earlier runs and stayed away in the three that loaded this rule"); then which rules this run loaded, from the orders' `kb_load_set`. Say "no rules on probation" when there are none. No ledger path and no board id: the report is committed.
- **What each step bought** — a table, one row per step the run took (plan, build, evaluation, each added step): its minutes, and whether it changed anything — a gate answered other than `mechanical`'s default, an attempt reverted, a verdict FAIL that a later round fixed, a QA finding that was fixed. Take it from `K lean report --slug <slug>` (its `markdown`), which reads the gate ledger, the trial ledger and the receipts; strip the evidence column's file names before committing, since the report may not cite a run-trace path. A step that ran and changed nothing says so: that is how a step nobody needs becomes visible.
- **Outcome** — the verdict, rounds used and judged, tasks done of planned, whether QA ran, did not run, or ran and drove nothing, and the
  models: per role, what the launch record asked for and what the dispatch receipts (`<run>/receipts/dispatch.jsonl`, `usage.model`) name as
  having run. Where the two differ, say so here: a cost or a verdict read against the wrong model is a figure about a different run.
- **Verification** — one row per scope from its latest trial: fixtures passed of total, regressions, trials, last status.
- **Requirements** — one row per registered clause: its source, the covering criterion, its verdict. A projection, never a verdict; none of it blocks the ship.
- **The cut list and the known gaps** — every cut the gate agent accepted, and every ship-blocking item it overrode.
- **What did not finish** — the unfinished tasks by use case. A run launched with `noEval` says nothing was evaluated and never reads as verified.

Every figure is read off a file you opened in this step. A report written from memory of the run is the failure this section exists to prevent.

A write the fence refuses names a live order: a dead session left a dispatch open. That is dead work, not yours to
answer — say so in the report (`init run --force` answers every open order and discards the round history; only the PO
asks for it).
