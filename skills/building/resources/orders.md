# Orders — what you write before every dispatch

An order is a JSON file at `.shapeup/<slug>/orders/<stem>.json`. Written, it is a draft; `K order open` makes it live.
When the dispatch leaves it is checked against the order schema and refused if it was not opened, and the write fence
reads its `substrate` from the opening until its result lands. Write it by copying the
template for the operation and filling the bracketed fields from the files named in the last column.

## The envelope — the same for every operation

```json
{
  "schema_version": 1,
  "order_id": "<slug>/<stem>",
  "kernel": "<absolute path of this plugin copy's kernel entry point>",
  "run_id": "<run_id from .shapeup/<slug>/receipt.json>",
  "compiled_at": "<any ISO time; `order open` replaces it with the real one>",
  "worker": "<orient | task-executor | spec-evaluator | qa-edge-hunter | building>",
  "mode": "orchestrated",
  "operation": "<orient | execute | fix | evaluate | hunt | plan>",
  "interaction": { "pause_gates": false },
  "substrate": { },
  "payload": { }
}
```

`compiled_at` is not yours to get right: `order open` overwrites it with the clock, because the fence compares it with the result's age and a time typed by hand that runs ahead of the clock keeps the order live after its worker returned. `kernel` is the absolute path, never a variable: a worker runs it as a command, and a command that spells it through a
variable is refused in a headless session. A `plan` order takes `"worker": "building"` and `"mode": "standalone"` —
no sub-agent answers it, it only opens the fence.

The stem is the file name without `.json`: `orient`, `plan-<step>`, `<scope>-r<R>-a<A>`, `evaluate-r<R>`, `hunt`. The
order's own `order_id` is `<slug>/<stem>`, and the result is written to `results/<stem>.json`. **An opened order with no result is
live**, and a live order keeps its substrate in force — so a worker that never answers stays fenced until the run is
re-opened with `--force` or the result lands.

## Substrate per operation

`allowed` is what the worker may write; `shared` is the sanctioned escape for a path two scopes declare;
`frozen` outranks everything; `own` is the worker's own result and bookkeeping, and only the dispatch that took the order may write it.

| Operation | `allowed` | `frozen` | `own` |
|---|---|---|---|
| `orient` | `.shapeup/<slug>/orient/**` | `shapeup/<slug>/spec/**` | `.shapeup/<slug>/results/orient.json` |
| `execute` / `fix` | the scope contract's `allowed_file_substrate`; `shared` = its `shared_substrate` | `.shapeup/<slug>/**` | `results/<stem>.json`, `.shapeup/<slug>/tasks/TASK-*.md`, `.shapeup/<slug>/discovery/**` |
| `evaluate` | none | `shapeup/<slug>/spec/**`, `.shapeup/<slug>/**` | `.shapeup/<slug>/evaluation/**`, `results/evaluate-r<R>.json` |
| `hunt` | none | `shapeup/<slug>/spec/**`, `.shapeup/<slug>/**` | `.shapeup/<slug>/qa/**`, `results/hunt.json` |
| `plan` (`requirements`) | `shapeup/<slug>/requirements.md` | the spec's domain model, use-case Steps, contracts, UX file; the run's intake, orders, results, receipts and T0 verdicts | `results/plan-requirements.json` |
| `plan` (`spec`) | `shapeup/<slug>/spec/**`, `.shapeup/<slug>/tasks/**`, `.shapeup/<slug>/working/**` | the intake, project profile, orders, results, receipts, T0 verdicts | `results/plan-spec.json` |
| `plan` (`wire`) | `shapeup/<slug>/wiring-map.md` | as `requirements`, plus `shapeup/<slug>/scopes/**` | `results/plan-wire.json` |
| `plan` (`lean`) | `shapeup/<slug>/plan.md` | the spec's domain model, the run's intake, orders, results, receipts and T0 verdicts, and `.shapeup/<slug>/tasks/**` | `results/plan-lean.json` |
| `plan` (`scopes`) | `shapeup/<slug>/scopes/*.md`, `shapeup/<slug>/scope-board.md` | as `requirements`, plus `.shapeup/<slug>/tasks/**` | `results/plan-scopes.json` |
| `learn` | `shapeup/knowledge-base/rules/**`, `shapeup/knowledge-base/harness-defects.md` | `.shapeup/<slug>/**` | `results/learn.json` |

**Answer a phase order before you write the next one.** A live `plan`, `evaluate` or `hunt` order freezes `orders/**`, so writing the next order while it is unanswered is refused by the fence. Write the result first, then the next order. Build orders are different: you may write and open the next scope's order while other scopes are building. An order in flight cannot be edited; a draft can, and an order you rewrite is a draft again until you open it.

A needed file outside the table is the PO's decision, not yours: widen a scope's substrate by amending its contract, then write the order again.
Do not widen an order to make a worker's escalation go away.

## Payload per operation

Pass a path wherever a path will do; a worker reads files, and an embedded copy goes stale.

| Operation | Payload | Where each field comes from |
|---|---|---|
| `orient` | `pitch`, `feature`, `spec_folder` | the intake path; the slug; the launch record's spec folder. The kernel adds `kb_rules_path` and `kb_load_set` when the order opens |
| `execute` | `scope_contract` (in a lean run `<spec>plan.md`, and `tasks` is `[]`: the plan's requirement rows are the work, and no board exists) (path of `<spec>scopes/<id>.md`), `tasks` (`[{id, body_path}]` for the scope's tasks), `verify.test_cmd`, `round` | the scope file; the board's tasks whose `scope_id` is the scope; the contract's `e2e_verification_fixtures`. The kernel adds `kb_rules_path` and `kb_load_set` when the order opens |
| `fix` | as `execute`, plus `bugs`, `digested_errors`, `trial_history` | the last verdict's FAIL criteria addressed to this scope's files; the failing lines of the last T0 verdict; the scope's rows in `t0/trials.jsonl`, oldest first, at most 8 |
| `evaluate` | `spec_folder`, `feature`, `dimensions`, `run_cmd`, `t0_artifacts`, `build_gate`, `round` | the spec path; the slug; the dimensions the PO named at L0, else the set the spec calls for (a Test Surface turns on test-surface-conformance, Invariants turn on completeness); the project profile's run command; the paths of each scope's latest `t0/verdicts/*.json` for the round; the note you wrote from your own build and launch this round (`.shapeup/<slug>/build/r<R>.md`: each step's command, exit code and output tail), omitted when you ran none |
| `hunt` | `feature`, `spec_folder`, `eval_report`, `app_url`, `round` | the slug; the spec path; the PASS evaluation report; the running app, or `null` for a deliverable that is not served |
| `plan` | `step`, `feature`, `spec_folder` | the substep; the slug; the spec path. The kernel adds `kb_rules_paths` (one compiled file) and `kb_load_set` when the order opens |
| `learn` | `feature` | the slug. `worker: "building"`, no `step`: the loop's own fence-only order for filing what the run taught — `K kb apply` is the writer, and it runs only while this order is open |

A scope that did not go green in the round has its test-surface rows graded FAIL: name it in an `evaluate` order's `scopes_without_t0` rather than leaving the judge to find the gap.
A criterion the last verdict graded FAIL reaches the next round whether or not the judge filed a bug for it — a FAIL verdict with nothing to fix is how a run stalls.
