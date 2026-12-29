# Learn — file what the run taught, and settle the rules on probation

| Contract | |
|---|---|
| Order | `learn` |
| Done when | `<run>/results/learn.json` says `done`, or `failed` with what the lint refused |

1. **What changes.** `K kb review --slug <slug>` says what the runs so far show about each rule still on probation. A rule whose
   class had a base rate and stayed away is promoted; one with no base rate expires after enough runs; one a candidate names in
   `recurs` becomes `needs-check`: advice did not hold, so a structure change, a type, a lint rule or a test has to, and it still loads until that exists.
   The class coming back for another reason counts neither way. A rule is never promoted on a stretch in which its class
   never occurred: that is a check that cannot fail.
2. **When the decision log's last entry says `file`**: the delta first. Write what that entry settled to `<run>/learning/delta.json` — the open order freezes the run
   trace, so it cannot be written later. It is a JSON list, one operation per candidate that stands, each naming it:
   `[{"op":"ADD","from_candidate":"C1","body":"…"}]`. The operations are `ADD`, `EDIT` (with `id`, `body`), `MERGE` (with `ids`,
   `body`), `RETIRE` (with `id`) and `DEFECT` (a harness defect). Then draft the order
   (`K order draft --slug <slug>`), open it, and run
   `K kb apply --slug <slug> --delta .shapeup/<slug>/learning/delta.json`.
   A new rule starts on probation and names the class it targets (`targets`), so a later run can show whether it worked. `kb apply` lints the table and undoes the whole delta if it adds an error: write the reason
   in `deviations` of a `failed` result, never a hand-edited rule. A `crowded` warning does not undo it: when a rule of this delta says nearly what one of the crowd says, use `MERGE`.
3. **When step 1 reported a change**, with the order open (draft and open it here when step 2 was not due): `K kb review --slug <slug> --apply`, a change of `status` and
   nothing else. Name each `needs-check` rule in your last message, for the PO, as one that is owed a check.
4. **Answer the order**: `<run>/results/learn.json`, `{"schema_version": 1, "order_id": "<slug>/learn", "worker": "<the order's>", "status": "done"}`.

A rule steers craft and never decides: one that says what a review must answer is refused at lint, and a delta
that adds one is undone.
