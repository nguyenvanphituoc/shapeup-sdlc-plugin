# Ship — the ship report

| Contract | |
|---|---|
| Order | `none` |
| Done when | `<spec>REPORT.md` exists |

Write `shapeup/<slug>/REPORT.md`. It is committed and is not edited once the feature is signed off, so it carries no run-trace path and no board id
(cite requirement, case and slice ids instead; the fence refuses the write otherwise). Its first line says what this is: **a ship is not a pass**, so
a shipped FAIL opens with `Shipped over a FAIL verdict, with the cut list below`, never with the title alone. Then:

- **Decision log** — directly under the title and status line: the run's decision log (`<run>/decision-log.md`) carried across as text, entries marked `Review first: yes` on top, the rest in order. It is the PO's one file to read after an unattended run. The report is committed, so strip run-trace paths from the entries and cite requirement, case and slice ids instead.
- **Learning** — directly under the decision log: what the knowledge base did for this run and what it will do at the close. Run `K kb review --slug <slug>` and say, in words, for each rule on probation whether the runs so far promote it, expire it or mark it `needs-check`, and why ("the class had happened in three earlier runs and stayed away in the three that loaded this rule"); then which rules this run loaded, from the orders' `kb_load_set`. Say "no rules on probation" when there are none. No ledger path and no board id: the report is committed.
- **What each step bought** — a table, one row per step the run took: its minutes, and whether it changed anything. Take it from `K run report --slug <slug>` (its `markdown`), which reads the run's own ledgers; strip the evidence column's file names before committing, since the report may not cite a run-trace path. A step that ran and changed nothing says so: that is how a step nobody needs becomes visible. Its second table says where the wall clock went, part by part; carry it too.
- **Outcome** — the verdict, rounds used and judged, slices green of planned, whether QA ran, did not run, or ran and drove nothing, and the
  models: per role, what the launch record asked for and what the dispatch receipts (`<run>/receipts/dispatch.jsonl`, `usage.model`) name as
  having run. Where the two differ, say so here: a cost or a verdict read against the wrong model is a figure about a different run.
- **Verification** — one row per slice from its latest trial: checks passed of total, regressions, trials, last status.
- **Requirements** — one row per `REQ` of the plan: its clause, its cases, their verdicts. A projection, never a verdict; none of it blocks the ship.
- **The cut list and the known gaps** — every cut the decision log accepts, and every ship-blocking item it overrides. Each cut is also appended to `<run>/discovery/ledger.md` as a raw idea, never silently dropped and never promoted back into scope. List too every case whose `picture` cell is `n/a`, with its reason:
  nothing ever drew it. List every `placeholder:` risk too: the product owner has yet to replace it.
- **What did not finish** — the slices not green, by requirement. When `<run>/run-args.json` has `noEval`, the report says nothing was evaluated and never reads as verified.

Every figure is read off a file you opened in this step. A report written from memory of the run is the failure this section exists to prevent.

A write the fence refuses names a live order: a dead session left a dispatch open. Run `K order abandon --slug <slug>`,
which answers it with a self-labelled marker, and say so in the report.
