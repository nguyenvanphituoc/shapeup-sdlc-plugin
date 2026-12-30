# 03 — System Design

[← Back to index](README.md)

## Components and their contracts

The loop (`building`, run by `/ship` in your own session) is the only stateful component, and its state is the artifacts on disk. Every worker skill is a **pure worker**: it
receives a structured order, does its craft, and returns a structured result — it never reads
or writes the run's shared files directly. Four plugin subagents (`agents/*.md`) carry the workers: each names its tools and preloads exactly one skill, and a dispatch names the agent.

What the runtime holds is five things — the receipt, the gate resolver, the slice check, the write fence and the dispatch receipts — and nothing else. Sequencing the phases, applying a result, counting attempts, the census and the ship report are the loop's discipline.

## 3.1 — The envelope port

Every worker dispatch is two JSON documents and two checks, living inside the kernel (`kernel/`, schemas in `kernel/schemas/`):

```mermaid
sequenceDiagram
    participant TL as building (the loop)
    participant OR as harness order open
    participant VE as harness verify envelope (hook)
    participant W as worker agent (fresh)
    participant RC as dispatch-receipt (hook)
    participant FS as run trace<br/>(ledgers · orders · results)

    TL->>FS: write orders/<stem>.json (substrate + payload)
    TL->>OR: order open — name the live order to the fence
    TL->>W: Agent → shapeup-sdlc-plugin:<worker> --order <path>
    W-->>VE: PreToolUse fires before the dispatch
    VE->>FS: read + schema-validate the order
    alt malformed or missing order
        VE--xTL: deny — never reaches the worker
    else valid
        VE-->>W: allow
        W->>FS: write results/<stem>.json (WorkResult only)
        RC->>FS: append the dispatch receipt (agent, tokens, duration)
        TL->>FS: verify envelope on the result; send back once if invalid
        TL->>FS: apply it — discovery ledger, verdict ledger
    end
```

Workers never write ledgers or run state. Everything a worker used to write into shared files directly, it **returns as data** in its `WorkResult`; the loop is the single writer, and because it is the only holder of those paths the property is structural even though no script enforces it for the loop itself.

### WorkOrder (in) — key fields

| Field | Purpose |
|---|---|
| `worker` | One of the 3 enumerated worker skills — the order names its own destination — or `building`, the loop itself, on a fence-only `plan` order no sub-agent answers |
| `operation` | The caller knows the pipeline position, the worker never re-derives it |
| `substrate` | The write contract for this order — data the fence enforces, not prose asking the worker to behave |
| `payload` | Worker-specific inputs, as paths where a path will do: the slice and its plan, prior decisions, digested errors, KB rules path |

### WorkResult (out) — key fields

| Field | Purpose |
|---|---|
| `status` | Done, escalated or failed |
| `files_touched`, `artifacts` | What was written, for the loop to check |
| `discoveries[]` | Raw discovered lines — appended to the discovery ledger by the loop, never by the worker |
| `assumptions`, `deviations` | What the worker decided on its own, said out loud |
| `verdict` | `spec-evaluator` only — overall PASS/FAIL and a result per case, each FAIL with a `file:line` |

## 3.2 — Runtime-enforced guardrails (hooks)

Two `PreToolUse` hook scripts and the kernel's envelope check turn the harness's load-bearing rules from things the model is asked to respect into things it cannot get past:

| Hook | Fires on | Enforces |
|---|---|---|
| `safety-spine.mjs` | `Bash` / `Read` / `Edit` / `Write` / `MultiEdit` / `AskUserQuestion` | Denies the provably destructive operations no session ever legitimately needs: `rm -rf` on unrecoverable targets, force-push and push-to-main, `git reset --hard`, `DROP TABLE`/`TRUNCATE`, and secret-file reads (`.env`, `*.pem`, ssh keys, cloud credentials) via shell readers or the `Read` tool. It guards the **machine**, not the pipeline. The only escape hatch is the human-authored `.shapeup/safety-overrides.json` — mechanically self-protected, and every exercised override is logged. It also refuses a question to the user from the session driving an open run, and a builder's heredoc into the project. |
| `harness verify envelope` | `Skill` / `Agent` | Denies any worker dispatch whose `--order` file is missing or fails the WorkOrder schema — a malformed envelope never reaches a worker. A dispatch that names no order is gated only when it names one of the plugin's worker agents, and then it is denied. |
| `sandbox-guard.mjs` | `Edit` / `Write` / `MultiEdit` | Denies a write that no **live order's `substrate` block** permits. The `.shapeup/active-order` pointer (set by `harness order open`, retired by `harness order close`) names the RUN; liveness is derived from that run's order set — opened (a row in `receipts/opened.jsonl` matching the order's `compiled_at`), with no result at least as new as that stamp — so a finished run fences nothing and a re-dispatch is fenced again. `allowed` + `shared` permit, `append_only` permits `Edit` but denies `Write`, and `frozen` denies outright and outranks everything. A written, unopened order is a draft and counts for nothing; the loop's session may also write a not-in-flight order past a build leg's freeze, so scopes can be released while others build. The dispatch gate refuses an unopened order. An order's own paths — its WorkResult first — answer to the sub-agent its dispatch receipt names, so a concurrently-live leg cannot write a sibling's result. It also carries the committed-tier write check: a write into `shapeup/<slug>/` whose **content** names a path into the gitignored `.shapeup/` tier or a `TASK-NNN` board id is refused at the write. |

All of them are deliberately **fail-open** when there is nothing to verify (no active order, unparseable input) and **fail-closed** the instant they can prove a violation. A guard that broke legitimate standalone runs would just get disabled, defeating the point of having it. The one asymmetry is the safety spine's overrides file: a malformed one fails **closed** — treated as absent — because a parse error must never disable the spine.

**The pointer is the single point of failure.** The fence is enforced only while the pointer exists on disk, and with no pointer every write is allowed. So the loop arms and retires it through `harness order`, which reads the pointer back and refuses an order that is not parseable, and a close that cannot retire it says so. The tests arm the fence through the same command, so a fixture cannot pass by writing a pointer the loop never would.

> **Why the fence reads the order, not the plan.** Reading the order makes the write contract the loop wrote the same one the hook enforces, for every operation — build, fix, evaluate, hunt, plan, learn — with no per-operation code. The cost is that a substrate the loop writes by hand is only as right as the loop's copy of the contract; the fence still holds the worker to whatever is written.

## 3.3 — The dispatch receipt (PostToolUse, records only)

`dispatch-receipt.mjs` has no deny path. After a dispatch that names an order, it appends `{order_id, run_id, worker_declared, skill_invoked, dispatch_ok, agent_id, agent_type, usage, model_requested, at}` to `.shapeup/<slug>/receipts/dispatch.jsonl`. The agent is the one the host reports (`agentType`), or, for a background launch whose result carries only an id, the name the accepted call carried; a failed launch names nobody and leaves no row. The host-measured tokens, duration and model are copied as given — a figure the host did not give stays null, never zero — and `model_requested` is the model the call itself asked for (null when it carried none and the agent inherited the session's). The Ship Sign-off gate reads `usage.model` per role against the launch record: an `exec` or `eval` worker that ran below the model floor refuses `ship`; any other difference is written into the gate's row. The row exists because a dispatch that fails is answered by the sub-agent improvising the craft, which every other check accepts: the receipt's *existence* is the only evidence the shipped worker ran, so the loop counts an attempt against it.

## 3.4 — The run receipt and the gate answers

Opening a run writes the receipt and the launch record. A gate is resolved by `gate --resolve <id>` with either `--answer` (the gate agent, under its own name) or `--auto` (the kernel, over evidence nothing contests). Both go through the same evidence rules, and the row records the source. A Verdict `pass` needs an evaluation that says PASS; Ship Sign-off needs a census that
cleared, an owed QA hunt paid, and workers above the model floor; the latest sign-off is the one a `shipped` close rests on. It also refuses `ship` when a slice was built after the last passing Verdict, or when findings were sent back and no round has been judged since.
Re-opening a run with `--force` archives the replaced run's orders, results and reports, so none of them answers a gate
of the new run.

## 3.5 — The slice check and the ratchet

`harness verify slice plan.md --slice <id> --round R --attempt A` runs the slice's quick check commands and writes a verdict artifact — each command's exit code, its captured output tail (bounded, marked truncated), whether it ran at all, and an environment fingerprint — then prints its path and sha256. The evaluator must cite that artifact and re-hashes it itself.

The ratchet decides whether the attempt's tree survives: the score (fixtures passed of total) is compared with the last kept attempt, and the tree moves forward only on strict improvement — **including red-but-improved**, which is the point. A kept attempt snapshots the working tree under a shadow ref (`git stash create`); a reverted one restores the slice's own files from it, bounded by its substrate, from this run's snapshot only, and leaves a file another slice has worked on since (`left_unreverted`). The limit is real: the snapshot holds **tracked files only**, so a file an attempt *created* is not in it and a revert does not remove it — and an untracked edit is not rolled back. The exit code is not the branch selector: a kept red-but-improved attempt exits 1, so a caller reads `status` from the JSON.

A case marked `runs: round` is not among them. `harness run checks` runs those once per round, after the profile's `round_checks`, and records each result with an id of the code it ran over (a git tree hash of the working copy, the two storage roots left out). `run checks --read` runs nothing and exits 0 only when that record is this run's, green, and about the code on disk now; the evaluator then cites it instead of running the command again. A check that changes files leaves no id, so its record is never reused.

## 3.6 — One workflow and one plan

Every pitch takes the same steps. `shapeup/<slug>/plan.md` holds five tables (requirements, cases, flows, slices, risks); `harness plan check` reads the cross-table rules, `verify slice --slice` checks one slice, and `order open` refuses an order that reaches outside its slice or runs before the slices it depends on are green. `harness gate --auto` answers a gate with the source `mechanical` when the evidence on disk is enough and nothing contests it, and otherwise hands it to the gate agent. `harness run` carries the report, the status, the round checks, the setup probe and the served app.

## 3.7 — Two storage roots

Every artifact lives in one of two roots, split by one question: does it need to survive a `git pull` by a teammate?

| Root | Scope | Contents |
|---|---|---|
| **SHARED** — `shapeup/<slug>/` | Committed — the durable deliverable | `shaping/` (pitch, breadboard, spikes, glossary), `plan.md`, `project-profile.md`, `REPORT.md` (frozen at the Ship Sign-off gate), and — at the `shapeup/` root — `knowledge-base/` |
| **LOCAL** — `.shapeup/<slug>/` | Gitignored — run trace and machine state | `receipt.json`, `run-args.json` (the launch record), `intake.md`, `breadboard.md`, `orders/` + `results/`, `receipts/`, `t0/`, `rounds/`, `proofs.jsonl`, `build/`, `evaluation/`, `qa/`, `reports/`, `learning/`, `discovery/ledger.md`, `gates.jsonl`, `decision-log.md`, `override.md`, `warm.json`, `close.json`, `archive/`, and — at the `.shapeup/` root — `active-scope`, `active-order`, `last-run`, `run-session`, `decisions.jsonl`, `_feedback/`, `_learning/`, `_kb/`, `metrics/`, `_kb/`, `_learning/`, `safety-overrides.json` |

The knowledge base is committed although it is policy: its rules describe how an agent should work *in this codebase*,
which is a team property.

## 3.8 — Distribution

```mermaid
graph TD
    SRC["Single source of truth\nskills/ · agents/ · kernel/ · hooks/ · oracles/"]
    SRC --> CC["Claude Code plugin\n(.claude-plugin/plugin.json)"]
    SRC --> CX["Codex plugin or install — experimental\n(plugin.json, hooks/codex-hooks.json)"]
    SRC --> GM["Gemini CLI install — experimental\n(hooks/gemini-hooks.json, targets/gemini/)"]
    CC -.->|"npx shapeup-sdlc init"| PROJ1["Target repo\n.claude/settings.json, AGENTS.md, .gitignore"]
    CX -.->|"npx shapeup-sdlc init --target codex"| PROJ1
    GM -.->|"npx shapeup-sdlc init --target gemini"| PROJ1
```

`npx shapeup-sdlc init` (`installer/init.mjs`) is pure Node, works on Windows, and runs an interactive
plan/preview/confirm wizard (`installer/lib/prompt.mjs`) when invoked in a terminal without `-y`; `scripts/install-harness.sh` is the
published `curl` URL. Both wire the plugin and write the **permission grant** the pipeline needs (two Bash rules on
Claude Code, or `.gemini/policies/shapeup-sdlc.toml` on Gemini CLI): the kernel ships with
the plugin, outside the user's project, so a headless session has nobody to approve it. `migrate.sh` upgrades an install
by re-running the plugin install. The shell paths are a frozen URL contract (`scripts/FROZEN.md`).
