# Security

This plugin installs **four hook entries (three Node scripts + the kernel's `verify envelope`)**: three in a
`PreToolUse` position, **all three of which can deny a tool call**, and one `PostToolUse` hook that has no
deny path at all. No hook can block a session from ending. That is the
product — and it is also exactly the kind of surface a careful reviewer should want spelled out
before installing. This page is that spelling-out.

Count them yourself:

```bash
node -e "const h=require('./hooks/hooks.json').hooks;
  for (const [e,gs] of Object.entries(h)) for (const g of gs) for (const x of g.hooks)
    console.log(e, g.matcher||'*', x.command.match(/[^/ ]+\.mjs/)?.[0])"
```

## Reporting a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/nguyenvanphituoc/shapeup-sdlc-plugin/security/advisories/new)
for anything exploitable — especially anything that would let a run **escape a deny** (write
outside a substrate, dispatch without a schema-valid order, widen its own safety overrides) or
exfiltrate data.
For non-sensitive hardening ideas, an ordinary issue is fine.

In scope: the hooks, the kernel (`kernel/harness.mjs` and every subcommand beneath it), the
install and upgrade shell scripts the repository publishes (`install-harness.sh`, `migrate.sh`), and any prompt-injection path through skill files. Please do not
test against machines you don't own.

## The claims, stated so they can be falsified

1. **No hook or kernel subcommand makes a network request.** There is no `fetch`, no
   `node:http(s)`, no `node:net`, no shelling out to `curl`/`wget` anywhere in `hooks/` or
   `kernel/`. Verify: `grep -rnE "fetch|node:http|node:net|curl|wget" hooks/ kernel/` — the hits are the rule lint's own
   pattern for refusing a URL or a shell command in a knowledge-base rule, and a schema description that names `curl`
   as an example of a surface's driver. This is about the plugin's own code. The kernel also runs the commands a project
   declares (build and check commands, and a profile's setup, serve, surface and seed commands), in a shell, under the
   kernel's one permission grant: what those commands do, including on the network, is what the committed
   `project-profile.md` and `plan.md` say. Review them as you would any script in the repository.
2. **No hook has dependencies.** Plain `.mjs`, Node standard library only, no `node_modules`,
   no install-time scripts. What you read is what runs.
3. **Every hook is fail-open by design.** Unparseable input, missing state files, or an
   unrecognized invocation shape → the hook defers and the normal permission flow proceeds. A
   hook denies only when it can positively prove its condition (a matched destructive command, a
   path no live order's substrate permits, an invalid order file).
4. **The model cannot widen its own safety envelope.** The escape hatch
   (`.shapeup/safety-overrides.json`) is human-authored; `safety-spine` itself denies any
   write/move/delete touching that file, a malformed overrides file is treated as absent
   (override channel fails closed), and every exercised override is logged. The same principle
   covers `.shapeup/active-order`, which `sandbox-guard` reads to find the run whose orders fence
   a worker's writes: it sits outside the run-trace carve-out, so a worker cannot repoint its own
   sandbox. The `close.json` a terminal close writes beside the run's records names the ending and arms nothing: liveness is derived from the order set and the pointer, never from that file, and the close retires the pointer. Every hook resolves that pointer, the decision ledger and the substrate globs against
   the project root it finds above the tool call's working directory (a run pointer, the committed
   tier, or a git boundary) — a worker that `cd`s into a sub-folder is fenced exactly as one at the
   top, and its receipts land in the same ledger. A folder inside the project that has a committed tier of its
   own and no repository of its own (a copy of a plugin, a vendored package) is looked past while a run is
   open above it. Two cases fail open, on purpose: a shell inside a nested git repository is judged as that
   repository's, not the run's, and a run pointer in a folder that is neither a repository nor a project with
   a committed tier is not followed. Reaching across either would let one project's order refuse another's writes.
5. **No hook can block a session from ending.** A session that narrates a run instead of opening one
   is not stopped by the runtime; `building` opens its run as its first act and the receipt it writes is
   what every later guard reads.
6. **Every hook decision is recorded.** The hook runtime (`kernel/core/hook.mjs`, reached through `hooks/lib/decision.mjs`) is the only exit path a hook
   has, so allow, deny, block and error each leave a row in `.shapeup/decisions.jsonl`. An
   inert hook and a permitting hook are therefore distinguishable — which matters, because
   "exit 0, no output" is what both used to look like. A permitted Bash call's row names the
   programs the command runs, by basename (`hdc`, `curl | jq`) — never the arguments, which is
   where a secret, a token or a private path would be. A denied call's row keeps the first 200
   characters of the command, as it always has, because a denial must be reviewable.

If you find any of these to be false, that is a vulnerability — report it as claim #ⁿ.

## What each hook does

Wired in [`hooks/hooks.json`](hooks/hooks.json); every script is short enough to read in one
sitting, and reading them is the recommended review.

| Hook | Event (matcher) | Reads | Can deny | Never does |
|---|---|---|---|---|
| [`safety-spine.mjs`](hooks/safety-spine.mjs) | PreToolUse (`Bash\|Read\|Write\|Edit\|MultiEdit\|AskUserQuestion`) | The proposed command/path; `.shapeup/safety-overrides.json` | Yes — provably destructive ops only: `rm -rf` on unrecoverable targets, `git push --force` / push to main, `git reset --hard`, `git clean -fdx`, `DROP TABLE`/`TRUNCATE`, reads of `.env`/keys/cloud credentials, and any write to its own overrides file. Also a question to the user (`AskUserQuestion`) from the session driving an open run, which it learns from that session's own kernel commands and records in `.shapeup/run-session`; and, while an order is live, a heredoc by the `task-executor` agent that writes into the project | Never blocks an unmatched command; `--force-with-lease` stays allowed; never refuses another session's question |
| [`harness verify envelope`](kernel/verify/envelope.mjs) | PreToolUse (`Skill\|Agent`) | The `--order` file named in the dispatch; the JSON schemas | Yes — a worker dispatch whose order file is missing, schema-invalid or never opened, and a dispatch of one of the plugin's own worker agents that names no order | Never gates a skill used by hand, or any other agent, without `--order` |
| [`sandbox-guard.mjs`](hooks/sandbox-guard.mjs) | PreToolUse (`Edit\|Write\|MultiEdit`) | The target path, resolved through the filesystem before it is compared — symlinks followed, the unborn tail re-attached to its real ancestor, case folded where the filesystem folds case — so a spelling variant of a frozen file is the frozen file; the `substrate` block of every LIVE order — opened through the kernel, with no result at least as new as the order's own `compiled_at`, and, for a run-level phase dispatch, not yet superseded by a later phase's order | Yes — any write no live order permits: inside any `frozen`, outside every `allowed`/`shared`, or a `Write` to an `append_only` path. An order's own paths are judged first, and only against the order that declared them (see below); then `frozen`, across every live order, which outranks the run-trace carve-out. An order file with no live dispatch may be written by the loop's session (no sub-agent id) past a build order's freeze. An order's own paths (its result first) are writable only by the sub-agent its dispatch receipt names, so one live leg cannot write another's result; a write with no sub-agent id, or an order with no receipt, keeps the path-only rule. Independently of any order, a write into `shapeup/<slug>/` whose content names a `.shapeup/` path or a `TASK-NNN` board id: the tier-direction rule, refused at the moment of writing with the offending token quoted back | The substrate fence is a no-op unless an order is live, which a finished run no longer is: the pointer names the run, never a dispatch. The active feature's own `.shapeup/<slug>/` run trace is writable EXCEPT where a live order freezes a path inside it. Appends denials to the local pathology log. The tier check is a no-op outside `shapeup/<slug>/`, on file forms the lint does not scan, and on `shapeup/knowledge-base/` (instructions to a worker, not references); it never inspects a file it is not being asked to write |
| [`dispatch-receipt.mjs`](hooks/dispatch-receipt.mjs) | PostToolUse (`Skill\|Agent`) | The `--order` file named in the dispatch; the tool result's own report of which skill ran | **No — it has no deny path at all.** It records that the shipped skill ran, so the loop counts an attempt only against a dispatch that produced it | Never writes an attestation for a result that does not name a resolved skill; never fails the call it observes (every write is inside `try`/`catch`) |

## Codex CLI and the ChatGPT desktop app

Installed as a plugin (or with `init --target codex`), the same hooks run under Codex from `hooks/codex-hooks.json`:
the write fence and the safety spine on `apply_patch` and the shell (`Bash`), the order check on `spawn_agent` (under any namespace, such
as `collaborationspawn_agent`), the dispatch receipt on the same and on `SubagentStop`, and a session-start hook that tells the session where the
plugin is. They answer with the same deny decision, which carries no key Codex would reject. What differs:

- **Read from source, not recorded.** The payload shapes come from the Codex CLI's own source at release
  `rust-v0.174.0`; a later CLI that changes them is not yet accounted for. OpenAI itself calls hooks "a useful guardrail, not a complete enforcement boundary".
- **Off until trusted.** Codex skips a hook nobody has reviewed and trusted, without an error, and asks again after
  an update that changes it. A run on Codex therefore opens with a canary: one write the fence always refuses. If the
  write is not refused and recorded, the run closes `aborted` before anything is planned.
- **Which hooks file is loaded.** A host that loads the Claude manifest instead of `plugin.json` gets the Claude hooks
  file. A payload naming a tool only Codex sends (`apply_patch`, `spawn_agent`) is then judged as Codex's, never waved
  through.
- **The receipt says less.** Codex reports the agent it started and the model it ran on, not which skill it loaded,
  so the receipt is labelled `host-dispatch` and names no skill; the worker's own `attest` row names the skill and is
  labelled as its word. Neither can nominate a lesson.
- **Reads go through the shell.** Codex has no file-read tool; a secret read through a shell command is refused by the
  safety spine, as on Claude Code.
- **No tool list per worker.** Codex cannot restrict a worker's tools; the write fence and the safety spine are what
  bound it.

## Antigravity CLI

Installed natively with `npx shapeup-sdlc init --target antigravity` (which runs `agy plugin install`), the same
hooks run under Antigravity (`agy`) from root `hooks.json`: the safety spine and write fence on `PreToolUse`
(`run_command`, `read_file`, `write_file`, `edit_file`, `ask_question`), the order check on `PreToolUse`
(`invoke_subagent` and the worker subagent tools), the dispatch receipt on `PostToolUse`, and
`hooks/antigravity-session-start.mjs` on `SessionStart`. They answer with Antigravity's top-level `decision` JSON
(`"deny"` with `reason`/`systemMessage`, or `"allow"`).

- **Documented shapes, not yet recorded.** Antigravity payloads (`toolCall.name` / `toolCall.args`) are mapped from
  the public Antigravity hooks specification and have not yet been recorded from a live session.
- **Native plugin loading.** `agy plugin validate .` loads `skills/`, `agents/` (YAML `tools:` list), and root
  `hooks.json` directly with no copied runtime.
- **Fail-open caveat.** Antigravity `PreToolUse` hooks fail open on non-zero exit, timeout, or unparseable JSON;
  verify `.shapeup/decisions.jsonl` records rows on the first tool call.

## Data handling

- **Nothing leaves the machine.** Run state lives in the gitignored `.shapeup/`; telemetry
  is a per-machine JSONL shard under `.shapeup/metrics/`, inside that same gitignored root,
  so it travels only if you deliberately un-ignore and commit it. There is no phone-home of
  any kind.
- **The safety-spine actively blocks secret reads** (`.env`, `*.pem`, `*.key`, ssh/cloud
  credentials) rather than merely not making them.
- **Nothing is copied into your project to run.** The run is driven by the loop in your session
  through two kernel Bash rules, so there is no script staged into your tree, no launch to authorise,
  and no unscoped `Workflow` permission to grant: the only permissions the installer writes are the two rules,
  and a `Workflow` token you already have is yours and is left alone.
- The installers (`npx shapeup-sdlc init`, or `scripts/install-harness.sh` from a clone or `curl`) write into the
  target project (`.claude/`, `.shapeup/`, `AGENTS.md` or `CLAUDE.md`, `.gitignore`, the example env file) and say
  what they are going to do first; the `curl | bash` form requires an explicit `--yes` for exactly that
  reason. For Codex they also write under your home directory, as the install guide describes.

## Supported versions

Pre-1.0-ecosystem project, solo-maintained: fixes land on `main` and ship in the next tag.
Report against the latest release.
