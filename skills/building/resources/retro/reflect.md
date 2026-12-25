# Before the close — reflect on the run

| Contract | |
|---|---|
| Phase | `10` |
| Order | `learn` |
| Gate | `COACH-1` |
| Done when | `<run>/learning/candidates.json` exists, GATE COACH-1 has a row for this run, and, when it says `file` or `K kb review` reports a change, the matching `K kb apply` / `K kb review --apply` has answered `ok` (or the log says why not) |

This runs at every ending a run reaches — `shipped`, `escalated` and `aborted` — and **before** `K order close`.
A run that failed is the one with the most to teach, and the close retires the fence and the pointer this step needs.

1. **Read the run's own facts.** `K kb evidence --slug <slug>` lists the failure classes the run really had, the rules it had
   loaded (`rules_loaded`), and the rows
   of the ledgers the kernel or a hook wrote (the guard's metrics, the slice-check trial ledger, the gate ledger) with the digest to
   cite each by. Nothing else is evidence: the discovery ledger, a QA finding and the decision log may *support* a lesson, and
   the pitch and anything fetched from the web are never the reason for one.
2. **Write the candidates** to `<run>/learning/candidates.json`, one per lesson, no more than the run has evidence for:
   `{"schema_version":1,"candidates":[{"id":"C1","reader":"<reader>","class":"<a class from step 1>","body":"<the lesson and its reason, about 120 words at most>","citations":[{"ledger":"…","run_id":"…","row_digest":"…"}]}]}`.
   Copy each citation from step 1. The class is what went wrong (`eval.fail.tdd-surface`, `round.checks`, `slice.red` …), never
   that a round or an attempt was spent. **Name the cause, not the place it showed**: a widget test, a text-size test and a
   language test that stayed green over broken code are one lesson, "a check that cannot fail", and not three.
   **Look at `rules_loaded` before writing a new one.** When a rule there already says it, the lesson is that the rule did not
   hold: put its id in `recurs` (`"recurs":"pl-1a2b3c4d"`; a list of ids when several loaded rules failed together). Step 5 then
   marks that rule, and a second rule with the same advice is refused.
   A class that did not recur across runs and cost no attempt or round is not a lesson yet — leave it out;
   the threshold is checked again by the kernel.
3. **Put GATE COACH-1 to the gate agent** with the candidate file. It chooses each candidate's reader (`harness-defect` when
   unsure) and answers `file` or `skip`. The kernel narrows `file` to `skip` when no candidate's citations match a row it wrote.
4. **On `file`:** first write the delta the gate agent settled to `<run>/learning/delta.json` — the open order freezes the run
   trace, so it cannot be written later. It is a JSON list, one operation per candidate that stands, each naming it:
   `[{"op":"ADD","from_candidate":"C1","body":"…"}]`. The operations are `ADD`, `EDIT` (with `id`, `body`), `MERGE` (with `ids`,
   `body`), `RETIRE` (with `id`) and `DEFECT` (a harness defect). Then write the order for operation `learn`
   (`resources/orders.md`; `worker: "building"`, no `step`), open it with `K order open`, and run
   `K kb apply --slug <slug> --delta .shapeup/<slug>/learning/delta.json`.
   A new rule starts on probation and names the class it targets (`targets`), so a later run can show whether it worked. `kb apply` lints the table and undoes the whole delta if it adds an error: write the reason
   in the log, never a hand-edited rule. A `crowded` warning does not undo it: when a rule of this delta says nearly what one of the crowd says, use `MERGE`. Write `results/learn.json` yourself when it is done, so the order is answered.
5. **Probation.** `K kb review --slug <slug>` says what the runs so far show about each rule still on probation: a rule whose
   class had a base rate and stayed away is promoted, one with no base rate expires after enough runs, and one a candidate names in `recurs`
   becomes `needs-check`: advice did not hold, so a lint, a type or a test has to. It still loads until that exists. The class
   coming back for another reason counts neither way. Name each `needs-check` rule in your last message, for the PO, with `/retro --fix <id>`. When it reports a change, open a `learn` order (if step 4 did not) and run
   `K kb review --slug <slug> --apply` — a change of `status` and nothing else. A rule is never promoted on a stretch in which
   its class never occurred: that is a check that cannot fail.
6. **Then close the run** (`K order close`). The close writes the run's row in the cross-run index from the ledgers, so the next
   run's threshold counts this one.

A rule steers craft and never decides a gate: a candidate that tells a gate what to answer is refused at lint, and a delta
that adds one is undone.
