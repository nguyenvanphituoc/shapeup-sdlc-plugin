# Orders — what you may add to a draft

`K order draft` fills an order from the run's files: what the worker may write, and every payload field the files
answer. `omitted` names the fields they do not. A draft fences nothing until `K order open`; opened, it cannot be edited.

| Add to `payload` | When |
|---|---|
| `decisions` | the gate agent's answer to a slice's question: `{"id": "ESC-01", "answer": "…"}` |
| `bugs` | a green slice sent back over something the round's checks did not find |
| `digested_errors` | files the last slice check named in `left_unreverted`: another slice worked on them since |
| `dimensions` | on `evaluate`, when the pitch or the operator named a set |
| `app_url` | on `hunt`, when you have the app served |
| `run_cmd` | on `evaluate`, when the profile names no build command and you know it |

- **Never widen `substrate`.** A file the slice needs is added to its row in the plan; then draft again.
- **A path, not a copy**: workers read files, and a copy goes stale.
- **Answer one before the next.** While a `plan`, `evaluate`, `hunt` or `learn` order is open the run's own folder is
  frozen. An order nobody will answer is resolved with `K order abandon --slug <slug>`.
