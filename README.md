# ShapeUp SDLC

**Shape Up for coding agents — with gates the agent can't talk its way past.**

[![CI](https://github.com/nguyenvanphituoc/shapeup-sdlc-plugin/actions/workflows/ci.yml/badge.svg)](https://github.com/nguyenvanphituoc/shapeup-sdlc-plugin/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)
![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-6f42c1)
[![Live tour](https://img.shields.io/badge/Live%20tour-open-c6ff3d)](https://nguyenvanphituoc.github.io/nvptuoc-marketplace/)

Your agent says it's done. It isn't. This is a [Claude Code](https://code.claude.com) plugin
that runs a full Shape Up lifecycle — idea → pitch → build → evaluate → ship — where the
important rules are enforced by the runtime instead of asked for in a prompt.

**[Take the interactive tour →](https://nguyenvanphituoc.github.io/nvptuoc-marketplace/)** — scroll through one idea becoming a verified result.

`/ship` runs the full gated loop for every pitch. A small one has a shorter plan and can take a shorter
round budget — the gates and the verification floor are the same.

<p align="center">
  <img src="docs/assets/demo-gate.svg" alt="Terminal recording: a worker tries to edit a file outside the scope it was given, a PreToolUse hook denies the write and names the path, and the next edit inside the scope is permitted." width="700">
</p>

<p align="center"><sub>
The denial above is <b>verbatim stdout</b> from <code>hooks/sandbox-guard.mjs</code> —
<a href="tools/demo/record-demo.mjs">the recorder runs the real hook</a> and fails rather than
draw a picture. <a href="docs/assets/demo-gate.txt">Plain-text transcript.</a>
</sub></p>

## What it does to your agent

Every framework in this category answers *"the agent ignored the spec"* with better prose.
This one answers it with a runtime. Four things are true of a run here that are not true of a
prompt-based harness:

**1. A worker cannot act on an order nobody opened.** Every dispatch carries a schema-validated
WorkOrder, and a `PreToolUse` hook hard-denies the call when that order is missing or malformed —
the tool call never reaches the worker. The same layer denies any write the order's own substrate
does not permit. A run that left no receipt did not happen.
→ *Prevents: an agent inventing its own brief, then reporting against it.*

(The Round Close gate is advisory over unfinished slices: it records a warning and names them. A round with no green slice cannot cross it.)

**2. Progress is measured, not claimed.** A slice counts as built only when the kernel (`verify slice`) runs
its checks and writes an artifact to disk — with each command's exit code,
its captured output, and whether it ran at all. The evaluator must cite that artifact, and a worker's own account of its progress counts for nothing.
One limit, stated here because the point of this section is that a claim without a mechanism
behind it is the thing this harness exists to prevent: the evaluator is told to re-hash each artifact it cites, and
no script checks that it did. What the runtime does hold is that the judge's own write fence freezes the verdicts
directory. A slice-check artifact is
also evidence about the machine that produced it, and now says so: each verdict carries where it
ran — the absolute path, the git tree, the resolved toolchain, lockfile digests, declared cache
directories and a digest over an allowlist of environment values — so a disagreeing re-run can be
told from a regression. That block measures and judges nothing.
→ *Prevents: "done" asserted with nothing behind it.*

**3. Parallel work can't corrupt shared state.** Each slice gets a write-whitelist of files
enforced by a hook, and the loop alone applies every ledger change.
→ *Prevents: two parallel executors rewriting one file, and one's work vanishing.*

**4. A run learns from itself, and the kernel decides what it learned.** Before a run closes — at every ending —
the loop proposes lessons from the kernel's own records (the guard's metrics, the slice-check trial ledger, the gate ledger,
the dispatch receipts). The gate agent answers `file` or `skip`, and the kernel narrows `file` to `skip` unless the
lesson's citations match rows it wrote and its failure class recurred or cost an attempt or a round. A filed lesson is one rule
file on **probation**: promoted only after later runs show its failure class staying away, expired if the class never
had a base rate, and marked **needs-check** when a run that had it reports the same failure again, which says advice is not enough; `/retro --fix` then replaces it with a structure change, a type, a lint rule or a test that was seen to catch the old mistake. When an order opens,
the kernel chooses which rules it loads, within a token budget, and records the set on the dispatch receipt. A rule
steers craft; it never decides a gate.
→ *Prevents: a lesson that is the loop's own say-so, and a rule nobody can show ever helped.*

Under the hood this rests on a typed worker envelope and a single-writer state layer. Those
are load-bearing plumbing, and you should not have to think about them to use the harness —
they are documented for [contributors](CONTRIBUTING.md), not for users.

## Quickstart

```
/plugin marketplace add nguyenvanphituoc/nvptuoc-marketplace
/plugin install shapeup-sdlc-plugin@nvptuoc-marketplace
/shapeup-sdlc-plugin:ship "add dark mode to the settings screen"
```

That last one walks the whole lifecycle unattended: each gate is answered for you, by the kernel when the evidence on disk is enough and by a gate agent otherwise, and you read its decision log afterwards. That's the whole
quickstart.

> **The `shapeup-sdlc-plugin:` prefix is not optional.** A plugin's commands are namespaced by the
> plugin that ships them, so the bare `/ship` is not a command and answers `Unknown command: /ship`
> — measured on both a marketplace install and a `--plugin-dir` checkout. Interactively you will
> normally pick the command off `/`-completion and never type the prefix yourself; it matters when
> you are writing the command down, which is exactly what a headless `claude -p` invocation or a CI
> step does. **Everything below writes commands in the short form for readability — prepend
> `shapeup-sdlc-plugin:` to any of them you actually type.**

> **Running unattended?** The plugin install grants no permissions — every pipeline step is a Node
> script that ships *with* the plugin and therefore lives outside your project, so it needs
> approval. You click once interactively; headless there is nobody to click. Scaffold instead, which
> writes the grant:
>
> ```bash
> npx shapeup-sdlc init -d . -y
> ```
>
> Installed the plugin from the marketplace already? Run `/shapeup-sdlc-plugin:init` once in each project
> instead, in an interactive session: it writes the same grant from the plugin's own copy of the installer
> and does not register the plugin a second time at project scope.
>
>
> The loop runs in your own session, in the foreground, so print mode's background-task ceiling does
> not apply to it. A killed session loses nothing: `/ship` again over the open run reads the artifacts on
> disk and carries on from the first step that is not done.

Want to see a full run before installing anything? **[docs/quickstart.md](docs/quickstart.md)**
walks one small feature end to end: the plan, a build, what the hooks refuse, the evaluation and the ship.

<sub>No prerequisites for non-UI work — a browser (`npx playwright install chromium`) is needed
only when a run actually reaches a case that needs one. Team installs, the scaffolding
installer, and troubleshooting are in
**[docs/install.md](docs/install.md)**; upgrading is **[docs/upgrading.md](docs/upgrading.md)**.</sub>

## Agent support

**Claude Code is the supported harness.** Hooks are the row that never travelled when we compiled to other
CLIs: the 6 skills, 3 slash commands and the kernel are portable prose and plain Node, but hook-enforced gates
(envelope validation, the substrate fence, the safety spine, dispatch receipts) are a per-CLI mechanism, and
without them a gate degrades from **enforced** to **instructed**.

**Codex CLI and the ChatGPT desktop app install it as a plugin** from the same marketplace
(`codex plugin marketplace add nguyenvanphituoc/nvptuoc-marketplace`, then `/plugins`); `npx shapeup-sdlc init
--target codex` remains for a machine without plugins. Its hook payloads are read from the Codex CLI's own source,
not recorded from a session. The write fence, the safety spine (secret reads through the shell included), the
order check before a dispatch and the dispatch receipt are wired; on Codex the receipt says the host started the
agent and the model it ran on, while which skill the worker loaded stays the worker's own word. Codex runs a
plugin's hooks only once they are reviewed and trusted, so a run there first checks that the write fence answers
and refuses to go on if it does not. The table in [how a run works](docs/how-a-run-works.md#enforcement-by-host) and [SECURITY.md](SECURITY.md) say what differs.
**Gemini CLI (experimental) installs through the scaffolding wizard** (`npx shapeup-sdlc init --target gemini`, or
run `npx shapeup-sdlc init` interactively to pick the directory, target, preview changes, and confirm or customize
each step). Its hook payloads are mapped from the public Gemini CLI specification and have not yet been recorded from
a live session. `hooks/gemini-hooks.json` wires `SessionStart`, `BeforeTool` (safety spine, write fence, envelope
gate) and `AfterTool` (dispatch receipt) into `~/.gemini/settings.json`; rendered workers land under
`~/.gemini/agents/`, skills under `~/.gemini/skills/`, TOML slash commands under `~/.gemini/commands/`, and the
project receives `GEMINI.md` (`@AGENTS.md`) plus `.gemini/policies/shapeup-sdlc.toml` so unattended runs use
`--approval-mode=auto_edit` instead of `--yolo`. See [docs/install.md](docs/install.md#gemini-cli-experimental) and
[SECURITY.md](SECURITY.md#gemini-cli).

ChatGPT on the web runs no hooks and no local kernel, and is not supported. A model other
than Claude (for example DeepSeek through Claude Code's Anthropic-compatible endpoint) must be ranked in the model
floor or named with `--accept-unranked-models` at launch; no such run has been measured yet.

## Glossary

This harness has its own vocabulary. Here is all of it, in plain English — you can read the
rest of this README after this table and nothing will be a surprise.

| Term | In plain English |
|---|---|
| **round** | One build → evaluate cycle. A FAIL verdict starts round *r+1*. |
| **slice check** | The kernel's own run of a slice's quick checks, after each build attempt. A slice counts as built only when it passes. It writes an artifact to disk that the evaluator must cite. |
| **slow check** | A case's check that builds an app or drives a device. The plan marks it `runs: round`, and it runs once per round instead of at every attempt. |
| **substrate** | The exact list of files one dispatch is allowed to write, stamped into its work order. A hook blocks anything outside it — and anything the order marks frozen. |
| **slice** | One row of the plan: the requirements it owns and the files it may write. What one worker builds. A plan has one unless parts of the work can be built at the same time. |
| **plan** | The one committed planning file: requirements, the cases each answers at its edges, the flows a user touches, the slices, the risks. |
| **mechanical** | The source a gate's ledger row carries when the kernel answered it from evidence on disk, with nothing contesting it. |
| **affordance** | The thing a user can actually click, type or call. UI is graded on affordances, not on looks. |
| **gate** | A checkpoint in a run, called by its plain name: Intake & Config, Plan Review, Round Close, Verdict, QA Edge Hunt, Cut-List Review, Ship Sign-off and Retro Ownership. [Gate names](docs/how-a-run-works.md#gate-names) says what each one checks. The kernel answers when the evidence is enough, a gate agent otherwise. |
| **case** | One behaviour of a requirement (happy, boundary, invalid, state, failure) with the command that proves it, or the reason it does not apply. |
| **rule / probation** | One file of guidance in the knowledge base, with a reader, a condition and a status. A rule a run files from its own lessons starts on probation and is promoted, expired or marked `needs-check` by what later runs show. It never decides a gate. |
| **discovery ledger** | The one file everything found mid-run gets written to, so nothing is lost between rounds. |

A longer version, including the internals, is in [docs/glossary.md](docs/glossary.md).

## The workflow

The harness walks a pitch from idea to ship. The full annotated pipeline — the build round,
the gate walkthrough, the circuit breaker — is
[`docs/design/04-functional-design.md`](docs/design/04-functional-design.md), and the design
document as a whole starts at [`docs/design/`](docs/design/README.md).

```mermaid
flowchart LR
    Pitch --> Plan["Plan Review"] --> Build --> Close["Round Close"] --> Verdict
    Verdict -- "FAIL: feedback into the plan" --> Plan
    Verdict -- PASS --> QA["QA Edge Hunt"] --> Cut["Cut-List Review"] --> Ship["Ship Sign-off"] --> Retro["Retro Ownership"]
    Cut -- "finding breaks a requirement, once" --> Plan
```

**There is one workflow.** `/ship <pitch>` reads the pitch and the code and writes one `plan.md`: requirements, the cases each one answers at its edges, the flows a user touches, the slices to build and the risks. A script refuses a plan with a requirement that leaves a kind of case unanswered, an affordance with no flow, or two independent slices sharing a file. Then the work is built and witnessed (as one slice, unless parts of it can be built at the same time), the evaluator grades the cases once per round, the finished work is hunted for edge cases, and it ships. A large pitch has a longer plan, not more steps.

## What's included

### Skills

| Phase | Skill | What it does |
|-------|-------|--------------|
| Shaping | `shapeup` | Frame the problem, breadboard affordances, spike risks, write the pitch. Sub-commands: `full`, `shaping`, `spike`, `breadboarding`, `framing-doc`, `kickoff-doc`, `breadboard-reflection`. |
| Intake (ahead of Intake & Config) | `building` | The `intake` sub-command, done by the loop itself: a non-English intake (pitch/PRD/transcript) becomes a faithful English `<name>.en.md` plus a persisted glossary, verified (residual-language scan, structural diff) before the run opens on it. The harness is English-only downstream. |
| Plan (Plan Review) | `building` | The loop that drives a run in your session, reading the run's files to decide what comes next. Planning is its `plan` activity, done in the loop's own context — no sub-agent — under a write fence: one `plan.md`, checked by `plan check`. |
| Build | `task-executor` | Pure worker: work order in → code out. Assumption scan, minimum-code/surgical-change discipline, Layer 1/2/3 UI rules, substrate-sandboxed, zero-memory. Never writes ledgers or run state. |
| Evaluate (Verdict) | `spec-evaluator` | The single judge (pure worker). Grades the plan's cases, the integration of each slice and the test files against the running app — skeptical, files `file:line` bugs, runs exactly once per build round. Requires a slice-check artifact citation, grades UI affordance-only; verdict + refuted boxes return as data. |
| QA (post-PASS) | `qa-edge-hunter` | Exploratory edge hunt on the running app through six fixed lenses, charting edges *outside* what the evaluator probed. Findings go to the ledger; one that breaks a requirement may go back to the build once. Never blocks ship by itself. |
| Every gate | `gate-agent` | The PO's stand-in during a run: reads the decision log, decides, records the answer under its own name. Not a pipeline worker. |
| Stop (Cut-List Review) | `building` | The `stop` sub-command — the census and cut list the Cut-List Review gate reads, done by the loop itself (the gate is answered by the kernel or the gate agent): must-have census (every ownership, exhaustion and requirement claim names the file it came from) → baseline comparison (never vs. the ideal) → cut list + ship verdict, written as data that the Ship Sign-off gate reads. Handles the normal stop and both circuit-breaker triggers. |
| Reflect and retro (before every close; `/retro` by hand) | `building` | A run reflects on itself before it closes, at every ending: lessons proposed from the kernel's own records, the Retro Ownership gate answered by the gate agent (`file` or `skip`), each lesson filed as one rule file on probation under committed `shapeup/knowledge-base/rules/<reader>/` (readers: `task-executor`, `qa-edge-hunter`, the `plan` activity, and the loop itself — workflow guidance, never a gate answer). The kernel chooses which rules an order loads, within a token budget, and records the set on the dispatch receipt. The `retro` sub-command files what a person decided; `--scan` seeds rules from the project on disk and `--research <stack>` from the platform's official documentation, every rule confirmed by the PO. Mechanism defects go to the harness-defect register instead. |

### Commands

`/ship` runs the whole lifecycle, and with a sub-command one activity of it. `/retro` files feedback and seeds the
knowledge base. `/init` sets a project up for a plugin you already installed. Every other step is a skill, typed by its own name, so the pipeline is still learnable from
`/`-completion alone. Names are written short here; the real name of each carries the
`shapeup-sdlc-plugin:` prefix, which `/`-completion fills in for you and a script must spell out.

| Type this | Phase | What it does |
|-----------|-------|--------------|
| `/ship` | all | Run the whole workflow on a pitch (unattended: the kernel or a gate agent answers each gate). |
| `/ship status` | any | The head of the decision log, the gates crossed and by whom, and a person's `override.md` if one was left. |
| `/ship plan` | Plan Review | Write the plan and stop once Plan Review is crossed. |
| `/ship stop` | Cut-List Review | Must-have census, baseline comparison, cut list + ship verdict. |
| `/ship intake` | before Intake & Config | The language step alone: a non-English pitch becomes a faithful English copy plus a glossary. |
| `/retro` | outside a run | File feedback as knowledge-base rules, one rule per file; `--scan` and `--research <stack>` seed it; `--fix` turns a rule that did not hold into a check of your project; `--score` says from the runs' own records whether the rules are making later runs go better. A run reflects on itself before it closes. |
| `/init` | before the first run | Set up a project for an already-installed plugin: the kernel grant, the harness block, the ignore rules. Does not register the plugin again; `--dry-run` and `--check` write nothing. Type it in full, `/shapeup-sdlc-plugin:init`: the bare `/init` is Claude Code's own command, which rewrites `CLAUDE.md`. |
| `/shapeup` | Shaping | The skill. Shape a raw idea into a pitch: boundaries → spike (for unknowns) → breadboard → `shaping.md` + `breadboard.md`. |
| `/task-executor` | Build | The skill. Build one slice of a plan. |
| `/spec-evaluator` | Verdict | The skill. The single judge. By hand it grades the plan of the feature named. |
| `/qa-edge-hunter` | post-PASS | The skill. Exploratory edge hunt; findings never block ship. |

### What is enforced, and by what

The honest version of this table matters more than a long one. A guarantee is only as strong as
the layer that carries it, and the three layers here fail differently:

| Layer | Works when | Fails how |
|---|---|---|
| **Wall** — a hook | Under every permission mode, including `bypassPermissions`. The CLI runs it; the model cannot decline it. | Fail-OPEN on anything ambiguous, and every evaluation writes a decision row, so "permitted" never looks like "never ran". |
| **Runtime** — the kernel | When the run goes through the harness. A schema rejection or a non-zero exit stops the step. | A lane that never calls the kernel is never checked — which is why the hooks below cover the doors, not the steps. |
| **Advisory** — a report section | When somebody reads the artifact. | Silently, if nobody does. It is a cleanup list, never a verdict. |

**Four walls.** These are hooks because nothing in the runtime can substitute for them:

- `PreToolUse` (`Skill|Agent`) — **`harness verify envelope` denies any worker dispatch whose order
  file is missing or fails the WorkOrder schema.** A malformed envelope never reaches a worker.
- `PreToolUse` (`Edit|Write|MultiEdit`) — **`hooks/sandbox-guard.mjs` blocks a write that no LIVE
  order's substrate permits.** It reads every order that is opened and not yet answered rather than
  a pointer to one, so scopes building concurrently are each held to their own contract and a finished
  run fences nothing. `frozen` is checked first and outranks everything, across every live contract,
  and an order's own result answers to the sub-agent that took its dispatch, so with two legs live
  neither can write the other's. The fence is armed by a pointer the loop sets with `harness order open`
  and retires with `harness order close`; with no pointer it allows every write, which is why those are
  commands that read the pointer back rather than a file the loop edits. The close that records a
  `shipped` ending refuses unless a Ship Sign-off row of the same run says `ship`, so the gate's
  refusals cannot be walked around by ending the run.
- `PreToolUse` (`Edit|Write|MultiEdit`) — **the same hook also refuses a committed-tier write whose
  content names a path into the local run trace or a `TASK-` id.** It is refused at the write, while the writer
  still knows what it meant to say. The knowledge base is outside it — those files are instructions, not references a
  reader has to resolve.
- `PreToolUse` (`Bash|Read|Write|Edit|MultiEdit|AskUserQuestion`) — **`hooks/safety-spine.mjs` denies destructive
  commands** (`rm -rf` on unrecoverable targets, force-push/push-to-main, `git reset --hard`,
  `DROP TABLE`) and secret-file reads. A machine guard, not a pipeline guard; the escape hatch is
  the human-authored `.shapeup/safety-overrides.json`.
  It also refuses a question to the user from the session driving an open run — a run never waits for a person — and
  leaves every other session free to ask. While a build is in flight it refuses the builder a heredoc into the
  project (`cat > file <<EOF`), which would go round the write fence.

**One recorder**, which denies nothing and is what makes a wall possible one layer down:

- `PostToolUse` (`Skill|Agent`) — **`hooks/dispatch-receipt.mjs` writes down which agent actually
  ran.** Until it existed, a dispatch that failed — plugin absent, disabled, or a different version
  loaded — was indistinguishable from one that succeeded: the sub-agent would do the craft itself from
  the prose in its own prompt, the artifacts landed where the order permitted, so the order gate and the
  fence both passed and the run advanced having applied none of the shipped craft. The hook appends
  `{order_id, worker_declared, skill_invoked, dispatch_ok, usage, model_requested, at}` to `.shapeup/<slug>/receipts/`,
  with the tokens, duration and model the host measured beside the model the call asked for (the
  agents inherit the session's model unless the dispatch names one, and Ship Sign-off reads what ran
  against the launch record). A failed dispatch never reaches `PostToolUse`
  at all, so the receipt's *existence* is the evidence. The loop counts an attempt against a receipt, not
  against the artifact. It has no deny path and every write is guarded.

**What the runtime does not check.** Sequencing the phases, applying a worker's result, counting attempts
against the budget, the census and the ship report are the loop's own discipline, written in the `building`
skill and checked by the PO and the evaluator.

**Nothing load-bearing depends on permission mode.** The walls run
under every mode. The kernel needs a grant to be *invoked* — two Bash lines `npx shapeup-sdlc init`
writes — but a session that never gets that grant is a session that cannot run the pipeline at all,
not one that runs it unguarded.

No hook makes a network request, none has dependencies, and all are plain, readable `.mjs`
files. **[SECURITY.md](SECURITY.md)** states what each hook reads, what it can deny, and what
it never does — as claims written to be falsified, with the grep to check them.

## Architecture invariants

These hold across the harness and are the reason it stays predictable:

- **One judge only** — the verdict belongs to `spec-evaluator`. QA has no verdict and no score.
- **EVAL exactly once per round** — QA is not a second evaluation pass; it runs once, after PASS. A finding that breaks a requirement can open one more round, once.
- **Ledger is the single source of truth** — the builder and QA both report into `discovery/ledger.md`, by returning their discoveries as data that the loop appends.
- **QA is a level-up, not a blocker** — `--no-qa` skips it; the circuit breaker outranks the hunter; findings default to `~`.
- **Role separation** — evaluator grades, task-executor fixes, QA discovers; no one does another's job.
- **Two circuit breakers** — an outer `round_budget` (build+eval cycles) nests an inner per-slice
  `attempt_budget` (build attempts); an exhausted slice queues a Cut-List Review proposal instead of
  blocking the round, and running out of rounds routes to the Cut-List Review too, so a run out of budget ships what is
  green instead of being killed and shipping nothing.
- **The witness is mechanical** — a slice check is a command's exit code and a hash, not a report; the
  evaluator re-hashes the artifact it cites.
- **A check has to be able to fail** — the builder shows each quick check red without the behaviour it names, and the
  evaluator repeats a few; a case with no proof takes Round Close to the gate agent.
- **One writer per shared file** — the loop applies every ledger change; workers return data
  and never touch shared state.

## Known rough edges

Stated plainly, because you will hit them:

- **Nothing here measures skill quality or activation.** There is no number for whether a
  skill's description makes it fire on the right request, no measured craft delta, and no CI
  check enforcing the honesty invariant on such numbers. The structural suite is the coverage
  that exists, and it is about mechanism rather than quality — it proves a gate denies and an
  oracle discriminates, never that a skill's output is good.
- **The gates are verified; the craft is not.** A hook that denies is proven by a test that
  watches it deny. A skill that writes a good plan is, past what `plan check` reads, taken on trust.

- **The learning loop records lessons; it has not been shown to improve a run.** The
  mechanics are proven by `npm run verify:learning`, which drives the real kernel and hooks with the loop's moves scripted.
  Whether a filed lesson makes the next run better has not been shown: that a rule's failure came back is the run's own
  report, checked against its records only for having happened.
  A rule has one reader; file it once per reader.
- **Codex is experimental.** Its hook payloads are read from the Codex CLI's source at release `rust-v0.174.0`, not recorded from a live session.

Contributions to any of these are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## Develop

```bash
npm test                             # structural tests
npm run demo                         # re-record the demo asset from the real hook
npm run verify:cross-dir             # fire a changed hook from a git-archive copy at another path (release check)
npm run verify:learning              # drive the learning loop through the real kernel and hooks, loop moves scripted
npm run test:grant                   # check the permission grant the installer writes actually executes
claude plugin validate . --strict    # the same check CI runs
claude --plugin-dir .                # load this working copy without installing
```

## Layout

```
.claude-plugin/
  plugin.json         # plugin manifest (Claude Code)
plugin.json           # plugin manifest (Codex and the ChatGPT desktop app): same name and version, hooks → hooks/codex-hooks.json
skills/<name>/SKILL.md # the 6 harness skills (+ references/ and resources/)
agents/<name>.md      # the 3 workers (task-executor, spec-evaluator, qa-edge-hunter) and the gate agent as plugin subagents:
                      #   each preloads its skill; a dispatch names the agent
kernel/harness.mjs    # ONE entry point for every deterministic step; the whole permission grant
kernel/{verify,init}/ #   its subcommands (the slice check, the envelope check, the roster check, the fence canary, init run), each binding the core to Shape Up
kernel/{gate,order,run,plan,attest}.mjs #   the gate resolver, the verb that arms and retires the fence, `run` (what comes next), `plan` (the plan check) and `attest`
kernel/kb/            #   the rule table: lint, select (what an order loads), add, apply, evidence, review, migrate, enforce, score
kernel/core/          # the mechanism, free of any workflow: run trace + run key, hook runtime, ledger, gate resolver,
                      #   the slice check + ratchet, contract parser, envelope check, roster, argv (the typed CLI boundary), model floor,
                      #   host seam (which harness's payload a hook is reading, and the deny it answers with)
kernel/shapeup/       # the data this plugin hands the core: root names, gate table + evidence rules, contract layouts, ratchet names, floor,
                      #   and the learning loop's vocabulary (signals, failure classes, probation, closed checks)
kernel/lib/paths.mjs  # the path resolver every hook and `installer/init.mjs` import (a facade over kernel/shapeup/paths.mjs)
kernel/schemas/       # the envelope port: WorkOrder, WorkResult, domain registry
skills/{ship,retro,init}/  # the 3 slash commands (/ship, /retro and /init), skills that take an argument list; on Codex, $ship …
hooks/                # hooks.json (Claude Code), codex-hooks.json (Codex) and gemini-hooks.json (Gemini CLI),
                      #   each with its host session-start hook where needed + the three walls: safety-spine,
                      #   sandbox-guard (the substrate fence and the committed-tier write check) — PreToolUse/BeforeTool,
                      #   beside the kernel's `verify envelope`
                      #   + dispatch-receipt (PostToolUse/AfterTool, denies nothing, attests which worker ran and what the host measured)
                      #   + lib/decision.mjs (the hook runtime: every hook records allow / deny / error)
oracles/              # the evaluation-contract oracle registry (test · snapshot · http · process)
installer/init.mjs    # `npx shapeup-sdlc init` — interactive plan/preview/confirm wizard (or `-y` unattended):
                      #   the AGENTS.md harness block, the ignore rules, and per target (`--target claude|codex|gemini|both`)
                      #   the grant and plugin wiring, or the Codex/Gemini runtime, hooks, agents, commands and skills
installer/init-plugin.mjs # what `/init` runs from the installed plugin: the same steps, without registering the plugin at project scope
installer/lib/run-init.mjs #   the installer both entry points share (with zero-dependency prompts in installer/lib/prompt.mjs)
scripts/install-harness.sh, migrate.sh   # stable public entrypoints (fresh install / update)
scripts/shapeup-sdlc/lib/                # shell libs both entrypoints source
tools/                # repo-only: demo/record-demo.mjs (regenerates docs/assets/demo-gate.svg),
                      #   verify-cross-dir.mjs and verify-learning-loop.mjs (release-candidate checks)
tests/structural.mjs, tests/structural/*.mjs   # Tier 0 — structural modules, zero LLM calls
tests/grant/          # the permission grant, executed rather than read
docs/install.md, upgrading.md, glossary.md, vocabulary.md
docs/design/          # the design document (pipeline, gates, circuit breaker, ERD)
.github/workflows/    # CI + release (release publishes to npm via OIDC)
```

## Release

1. Bump `version` in `.claude-plugin/plugin.json`, `plugin.json` and `package.json` — the release
   workflow fails if either disagrees with the tag.
2. Update `CHANGELOG.md`.
3. Tag and push: `git tag vX.Y.Z && git push origin main --follow-tags`.

The workflow validates the plugin, checks the tag against both manifests, publishes a GitHub
release, and publishes to npm through **trusted publishing (OIDC)** — no `NPM_TOKEN`, no OTP, with
a SLSA provenance attestation attached automatically.

## Credits

- The `shapeup` skill (shaping, breadboarding, spike, framing/kickoff docs) is inspired by and
  reuses material from [rjs/shaping-skills](https://github.com/rjs/shaping-skills) by Ryan Singer.
- The Shape Up methodology is from [*Shape Up*](https://basecamp.com/shapeup) by Basecamp.

This project carries Shape Up's *building* apparatus — appetite, slice state, the scope hammer,
"QA is for the edges", comparing against baseline rather than the ideal — into a mechanized
loop. The shaping half is Ryan Singer's work, gratefully used.

## License

MIT — see [LICENSE](LICENSE).
