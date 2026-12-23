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
  "worker": "<task-executor | spec-evaluator | qa-edge-hunter | building>",
  "mode": "orchestrated",
  "operation": "<execute | fix | evaluate | hunt | plan | learn>",
  "interaction": { "pause_gates": false },
  "substrate": { },
  "payload": { }
}
```

`compiled_at` is not yours to get right: `order open` overwrites it with the clock, because the fence compares it with the result's age and a time typed by hand that runs ahead of the clock keeps the order live after its worker returned. `kernel` is the absolute path, never a variable: a worker runs it as a command, and a command that spells it through a
variable is refused in a headless session. A `plan` order takes `"worker": "building"` and `"mode": "standalone"` —
no sub-agent answers it, it only opens the fence.

The stem is the file name without `.json`: `plan-plan`, `<slice>-r<R>-a<A>`, `evaluate-r<R>`, `hunt`. The
order's own `order_id` is `<slug>/<stem>`, and the result is written to `results/<stem>.json`. **An opened order with no result is
live**, and a live order keeps its substrate in force — so a worker that never answers stays fenced until the result
lands or `K order abandon --slug <slug>` answers it with a self-labelled marker.

## Substrate per operation

`allowed` is what the worker may write; `shared` is the sanctioned escape for a path two slices declare;
`frozen` outranks everything; `own` is the worker's own result and bookkeeping, and only the dispatch that took the order may write it.

| Operation | `allowed` | `frozen` | `own` |
|---|---|---|---|
| `execute` / `fix` | exactly the slice's `files` in `<spec>plan.md` | `.shapeup/<slug>/**` | `results/<stem>.json`, `.shapeup/<slug>/discovery/**` |
| `evaluate` | none | `shapeup/<slug>/plan.md`, `.shapeup/<slug>/**` | `.shapeup/<slug>/evaluation/**`, `results/evaluate-r<R>.json` |
| `hunt` | none | `shapeup/<slug>/plan.md`, `.shapeup/<slug>/**` | `.shapeup/<slug>/qa/**`, `results/hunt.json` |
| `plan` (`plan`) | `shapeup/<slug>/plan.md` | the run's intake, breadboard, project profile, orders, results, receipts and slice-check verdicts | `results/plan-plan.json` |
| `learn` | `shapeup/knowledge-base/rules/**`, `shapeup/knowledge-base/harness-defects.md` | `.shapeup/<slug>/**` | `results/learn.json` |

**Answer a phase order before you write the next one.** A live `plan`, `evaluate` or `hunt` order freezes `orders/**`, so writing the next order while it is unanswered is refused by the fence. Write the result first, then the next order. Build orders are different: you may write and open the next slice's order while other slices are building. An order in flight cannot be edited; a draft can, and an order you rewrite is a draft again until you open it.

A needed file outside the table is the PO's decision, not yours: widen a slice by amending its row in the plan, then write the order again.
Do not widen an order to make a worker's escalation go away.

## Payload per operation

Pass a path wherever a path will do; a worker reads files, and an embedded copy goes stale.

| Operation | Payload | Where each field comes from |
|---|---|---|
| `execute` | `slice`, `scope_contract` (path of `<spec>plan.md`), `verify.test_cmd`, `ledger`, `round` | the plan's Slices table; the quick checks of the slice's cases; the discovery ledger once it exists. The kernel adds `kb_rules_path` and `kb_load_set` when the order opens |
| `fix` | as `execute`, plus `bugs`, `digested_errors`, `trial_history` | the last verdict's FAIL criteria addressed to this slice's files, the red slow checks its cases name, or the findings sent back with their repros; the failing lines of the last slice-check verdict; the slice's rows in `t0/trials.jsonl`, oldest first, at most 8 |
| `evaluate` | `spec_folder`, `feature`, `dimensions`, `run_cmd`, `launch_cmd`, `t0_artifacts`, `proofs`, `build_gate`, `round` | the spec path; the slug; the dimensions the PO named at L0, else none (the judge takes its defaults); the run command collected at intake; the paths of each slice's latest `t0/verdicts/*.json` for the round; the paths of the build results of this run, whose `proofs` the judge samples; the note you wrote from your own build and launch this round (`.shapeup/<slug>/build/r<R>.md`: each step's command, exit code and output tail), omitted when you ran none |
| `hunt` | `feature`, `spec_folder`, `eval_report`, `app_url`, `launch_cmd`, `build_gate`, `ledger`, `round` | the slug; the spec path; the PASS evaluation report; the running app, or `null` when it is not served; the profile's launch probe when it has one; your build note; the discovery ledger. With neither `app_url` nor `launch_cmd` the hunter drives the built entry point |
| `plan` | `step` (`plan`), `feature`, `spec_folder` | the slug; the spec path. The kernel adds `kb_rules_paths` (one compiled file) and `kb_load_set` when the order opens |
| `learn` | `feature` | the slug. `worker: "building"`, no `step`: the loop's own fence-only order for filing what the run taught — `K kb apply` is the writer, and it runs only while this order is open |

A slice that did not go green in the round has its cases graded FAIL: name it in an `evaluate` order's `scopes_without_t0` rather than leaving the judge to find the gap.
A criterion the last verdict graded FAIL reaches the next round whether or not the judge filed a bug for it — a FAIL verdict with nothing to fix is how a run stalls.
