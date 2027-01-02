# Upgrading an existing install

Updating an install **replaces code, and only code**: `migrate.sh` re-runs the plugin install, which
brings the current version. It touches none of your project's files, so re-running it is free and always safe.

**Data migration has been removed.** Earlier versions carried a set of versioned migration scripts
that rewrote a project's own harness artifacts in place and recorded each in a committed ledger.
Every one of them existed to carry a project across a layout change that no supported version is
still on, so the machinery is gone rather than left running over nothing — a runner that reports
"nothing pending" on every invocation cannot be told apart from one that has quietly stopped
working. The consequence is stated here rather than left to be discovered: **an install old enough
to predate the current layout is not converted for you.** Run `install-harness.sh` against it
instead and treat it as a fresh install.

## To 8.8 — surfaces, seeds, and a judge that can be asked again

- Nothing to do. A project profile without `Surfaces` or `Seeds` tables runs as before.
- To have slow checks start a browser, simulator or service with known data, add the two tables to `project-profile.md` and name `surface` and `seed` on the plan's slow cases.
- Finish or close a run before upgrading.

## To 8.7 — Native Antigravity target (replaces Gemini CLI)

- Existing Claude Code and Codex installs need no action.
- Gemini CLI (`--target gemini` / `--host gemini`) was removed in `8.7.0`. Stay on `shapeup-sdlc@8.6.0` if you still need Gemini CLI.
- To install natively into Antigravity CLI (`agy`), run `npx shapeup-sdlc init --target antigravity` (or `agy plugin install <path>`).

## To 8.6 — Gemini CLI target and interactive installer

- Existing Claude Code and Codex installs need no action.
- To add Gemini CLI support, run `npx shapeup-sdlc init --target gemini` (or run `npx shapeup-sdlc init` in a terminal without `-y` to use the new interactive wizard with plan preview and step customization).

## To 8.5 — the same words as the field

- Nothing to do. Almost all of it is wording: a rule that did not hold is said to need a structure change, a type, a *lint rule* or a test, and a builder's *proof* is said to be a check seen to fail, not a formal proof. Two things a run does differ: `run warm` reuses an app that is already served instead of starting a second copy, and the judge's confidence is `high` only for a re-probe that agreed.

## To 8.4 — screens seen early, built in the project's look

- Finish or close a run before upgrading. A plan written by an earlier version has no `design_source`, `states`, `shows` or `picture`, so `plan check` refuses it where it has screens, and a slice built earlier lacks its call-site proof.
- A project whose checks cannot draw a screen writes `n/a: <reason>` in a case's `picture` cell. Where it can (snapshots, screenshots), the planner adds the check that does.
- Verdict no longer records `pass` while a picture the plan names is on disk and the evaluation does not list it.

## To 8.3 — the workflow is data

- Run `npx shapeup-sdlc init` (or `/shapeup-sdlc-plugin:init`) once. It replaces the harness block of your `AGENTS.md`, which goes from about 28 KB to 4 KB. Your own text around it stays. Without this the old block still loads and still describes how a run works, only at its old length.
- An open 8.2 run can be resumed: `/ship` on the same pitch reads its files and goes on from there. A round that had already failed is asked for its feedback note first.
- An order or a result with a field the schema does not name is refused. If you write orders by hand, `order draft` writes one that passes.
- After a failed round, `feedback/r<n>.md` may start with `rebuild: S2` to say which slices change. Without it every slice the failure could be in is built again.
- New: `run next`, `order draft`, `/retro --score`, and `off_course` in a run's feedback file.

## To 8.2 — checks that can fail, lessons that hold

- Finish or close a run before upgrading. In an open run a slice built by the earlier version has no `proofs`, so Round Close goes to the gate agent.
- A builder now shows each quick check failing without the behaviour it stands for. Mark a check that takes more than about a minute `runs: round` in the plan: it is left out.
- `round.ge2` and `attempt.ge2` are no longer accepted as the class of a lesson. A rule already filed under either stays as it is and waits for you.
- A rule an earlier version `retired` because its class came back may have been retired for another rule's failure. Set its `status` back to `active` where it still holds, or name it in `/retro --fix`.
- New: `/retro --fix`, and `.shapeup/_feedback/<run id>.json` after each run.

## To 8.1 — one slice by default

- Finish or close a run before upgrading. The kept snapshot moved to `refs/shapeup/<run id>/<slice>/kept`; a run opened
  by an earlier version finds none there, so its revert restores nothing.
- A new plan has one slice unless part of the work can be built at the same time. A plan of one slice has no partial ship.
- After a failed round the feedback goes into the plan as cases before the builder runs again.

## To 8.0 — a run holds more of its own evidence

- Verdict refuses `pass` unless the round's evaluation says PASS; a `--no-eval` run records `not-evaluated`.
- `init run --force` moves the replaced run's orders, results and reports to `.shapeup/<slug>/archive/<run id>/`.
- Opening a run no longer crosses Intake & Config: the gate agent's answer does.
- A later `hold` at Ship Sign-off withdraws an earlier `ship`.
- One of the plugin's worker agents started without `--order` is denied. Use the skill of the same name by hand.
- New: `order abandon`, which answers an order whose worker never returned.
- `--spec-folder` is accepted and ignored.
- A knowledge-base rule conditioned on `topology_type` is now refused by `kb lint`; nothing ever matched it.

## To 7.0 — one workflow

A run now plans into one `plan.md` and takes the same steps for every pitch. What this changes for a project that
used 6.x:

- A committed spec tree, wiring map or scope contracts are no longer read. Leave them or delete them; the next run
  writes a plan.
- The `/orient` skill and its worker are gone: reading the code is part of planning.
- Orient Review, Wiring Review and Board Review are one gate, Plan Review. A committed knowledge-base rule that
  names one of them, a planning step, or the `orient` reader is read as the new one.
- `--full` is accepted and ignored. The `lean` command is gone; `gate --auto`, `plan` and `run` replace it.

## Upgrading to 6.0

6.0 changes the knowledge base's layout, what the `kb_rules_path` of an order means, and what the Retro Ownership gate may answer. It is a major release for those three reasons; a project with no knowledge base notices nothing.

- **One rule per file.** The knowledge base is now `shapeup/knowledge-base/rules/<reader>/<id>.<slug>.md`, each file a rule with a condition, a status and a body, chosen by the kernel when an order opens instead of loaded whole. Run `npx shapeup-sdlc init` (or `/shapeup-sdlc-plugin:init`) once: it splits your old `<reader>.md` files into rule files, keeps your old files exactly as they are, and skips a rule it already split, so running it again adds nothing. Until a reader has a `rules/<reader>/` folder, its old whole file is read as before, and one line says so.
- **`kb_rules_path` names a file the kernel compiled.** Do not write it, or `kb_rules_paths`, into an order by hand; the kernel sets both and adds `kb_load_set`, the revisions it chose, which the dispatch receipt copies.
- **Retro Ownership answers `file` as well as `skip`.** A run reflects on itself before it closes, at every ending. The kernel narrows `file` to `skip` unless the lesson's citations match rows in the run's own records and its failure class recurred or cost an attempt. A rule a run files starts on probation.
- **New: the `kb` verbs.** `kb lint` (refuses a malformed rule), `kb select` (shows what an order would load), `kb migrate`, `kb add` (for a person's rule), and, inside a run, `kb evidence`, `kb apply` and `kb review`.
- **Check your own rules.** `kb lint` refuses a rule that tells a gate what to answer, names a run-trace path or a board id, or carries a URL or a shell command. Your migrated rules start with no condition, so they load for every order of their reader, as before.
- **Unchanged:** every gate's id and answers except Retro Ownership, the fence, the receipts' existing fields, and every exit code.

## Upgrading to 5.0

5.0 removes options, so it is a major release. 4.2 made every run unattended (a gate agent answers each of the ten gates in the PO's place, reads the run's decision log first, and writes a baseline and a decision for each; the ship report prints the log). 5.0 removes what that made redundant.

- **Answer sets are gone.** The `ci`, `guarded` and `interactive` presets, answer files, `gate --init`, `--list` and `--verify`, the `ask` answer and the answer-set schema are removed. A gate is answered with `gate --resolve <gate> --answer <decision> --by <who> --note "<reason>"`. An answer file on disk is no longer read.
- **Old command lines still open a run.** `--auto`, `--unattended`, `--gate-answers` and `--auto-level` on `/ship` and `init run`, and `--preset`, `--file`, `--out`, `--tiny` and `--no-qa` on `gate`, are accepted and ignored, with one line saying so.
- **The launch record no longer carries `autoLevel` or `answers`.** A record written by an older version is still read.
- **Unchanged:** the evidence checks (an empty board, a census that did not clear, an owed QA hunt, a worker below the model floor) and exit codes 0, 2, 4 (refused on the evidence) and 5 (an `abort` answer).

## Upgrading to 4.1

4.1 removes names, although it is a minor release. Nothing a run does changes, and no file in your project needs editing unless it types one of them.

### Eight commands are gone; each was a second name for something else

A removed name now answers `Unknown command`, at once. Every one has a name that was already there. Each carries the
`shapeup-sdlc-plugin:` prefix when typed in full, as before.

| Removed | Type instead | Note |
|---|---|---|
| Was `/shape` | `/shapeup` | the skill, by its own name |
| Was `/orient`, the command | `/orient` | the same name; the skill answers it now |
| Was `/build` | `/task-executor` | the skill |
| Was `/eval` | `/spec-evaluator` | the skill |
| Was `/qa` | `/qa-edge-hunter` | the skill |
| Was `/scopes` | `/ship plan` | stops once Board Review is crossed, as it did |
| Was `/wire` | `/ship plan` | to stop after the wiring map, stop at the Wiring Review gate; there is no flag for it |
| Was `/hammer` | `/ship stop` | |

`/ship` and `/retro` are unchanged. Your `AGENTS.md` carries a copy of the harness block that still names one of the
removed commands; re-run `npx shapeup-sdlc init` to refresh it.

### The `spike` operation is gone from the order schema

No version of the plugin wrote such an order. If something of yours does, the envelope gate now refuses it, where it
was accepted before. The Scout's spike, inside `orient`, is unchanged.

## Upgrading to 4.0

This release (4.0.0) removes the scripted decision engine. The loop that drives a run still lives in the `building`
skill, but it now reads the run's files and follows its own phase table instead of asking the kernel what
comes next, and it writes and applies orders itself. Nothing in your project's committed tree changes;
what changes is the command surface and what the runtime still checks.

**Removed kernel commands** — any script, CI step or note of yours that names one will fail:
`compile`, `reduce ingest`, `reduce board`, `reduce ship`, `reduce hill`, `verify spec`, `verify build`,
`verify budget`, `verify dispatch`, `probe resume | next | eval | owner | attempts | hunt | leg | requirements | t0 | digest`,
and `init fit`. **Kept:** `verify slice | envelope | skills`, `gate`, `init run`. **Added:** `order open | close`, which arms and retires the
write fence.

**Removed with them:** the `hill-chart` skill and the `/hill` command (their only writer was the removed hill
reducer); the wall-clock breaker and `--wall-clock-budget`; `--dimensions` and `--breadboard` on `init run`
(the dimension set goes in each evaluate order, the breadboard is copied to the run's trace by the loop);
`--lens` (carried in each plan order); and `--adversarial-verify`. The local `harness-run.md` ledger is no longer
written; the run's ending is `close.json`.

**What the runtime no longer checks** is stated in [how a run works](how-a-run-works.md): spec lint at the board review, single-writer
ingest with its send-back-once refusals, the attested-attempt census, the round build gate, and the ship-report
generator are now the loop's discipline. The write fence, the dispatch receipts, the slice check, the gate
resolver and the envelope check are unchanged in what they refuse.

## Running it

**Option A — remote one-liner** (no clone needed; auto-detects installed CLIs):

```bash
curl -fsSL "https://raw.githubusercontent.com/nguyenvanphituoc/shapeup-sdlc-plugin/main/scripts/migrate.sh" | bash -s -- --directory . --yes
```

> As with the installer, the piped form consumes stdin, so pass `--yes`. Omit it when running
> from a clone to get the interactive CLI prompt.

**Option B — local clone:**

```bash
/path/to/shapeup-sdlc-plugin/scripts/migrate.sh --directory .    # reinstall the plugin
```

## What the update does not do for you

Three things older installs used to get automatically. Each is now a manual check, and each is
worth making before your next run rather than at a gate.

### The knowledge base is per-reader and committed

`/retro` files each rule **by reader** under committed `shapeup/knowledge-base/rules/<reader>/`, and the
kernel chooses which rules each order loads. If
you still carry a single flat `.shapeup/knowledge-base.md`, it is gitignored, reaches no teammate
and is read by nothing. Move its rules into `shapeup/knowledge-base/_INBOX.md` and run `/retro`
to assign each one — the Retro Ownership gate asks which skill owns a rule, it never assumes — then commit
`shapeup/` so the team inherits it on `git pull`.

### Three skills are gone, and their work is the loop's

`scope-hammer`, `coach` and `translator` were folded into the `building` loop: the stop census, the retro and the
language gate are now steps and sub-commands of `/ship`: `/ship stop`, `/ship retro`, `/ship intake`. `/retro` (with
`--scan` and `--research <stack>`) keeps its own name too. A `shapeup/knowledge-base/scope-hammer.md`, `coach.md` or
`translator.md` is read by nothing — re-file its rules with `/retro` under one of the four readers.

### Metrics are sharded per machine, and local

The metrics feed now lives at `.shapeup/metrics/<machine-id>.jsonl` — per-machine shards under
the gitignored LOCAL root (a committed shard keyed on a hostname only grows and puts a
machine name in the repo). If you still carry a committed `shapeup/metrics.jsonl` or
`shapeup/metrics/`, stop tracking it; new rows land under `.shapeup/metrics/`.

> Per-release upgrade notes are in [`CHANGELOG.md`](../CHANGELOG.md) under the release that shipped
> each change. If your gitignored `.claude/settings.local.json` still names a model below the floor, change it:
> a run refuses to open on it.

## Older changes that are still in force

- **The `tech-lead` skill is gone.** A `Skill(...)` or command naming it resolves to nothing: use `/ship` (or the
  `building` skill). Rules filed in `shapeup/knowledge-base/tech-lead.md` are still read, as `building` guidance.
- **`/ship --tiny` is not served.** `init run` refuses `--tiny` and `--lane` as unknown flags (exit 2). Run the full
  loop and size it with the pitch's appetite instead: `~1 week` gives a two-round budget, and a small shape yields one scope.
- **The `Workflow` permission is not needed.** The installer neither adds nor removes it; `npx shapeup-sdlc init
  --no-native-workflow` is accepted and does nothing. The whole grant is two Bash rules:
  `Bash(node "*/kernel/harness.mjs" *)` and `Bash(node "*/kernel/harness.mjs")`. Two, because the trailing ` *` form needs at
  least one argument; the leading `*` spans the install root, so the grant survives a plugin upgrade.
- **A gate is answered where it is reached.** The loop starts the gate agent, which records the answer under its own name; to resume a killed run, run `/ship` again.
- **The model floor is enforced when a run opens.** `init run` refuses an `exec` or `eval` model below sonnet with
  exit 2, naming the role (`qa` is not checked, and `eval` is not under `--no-eval`). A model left unnamed is
  `$SHAPEUP_EXEC_MODEL` / `$SHAPEUP_EVAL_MODEL` / `$SHAPEUP_QA_MODEL`, else `sonnet`.

## Why the entrypoints live where they do

Source resolution, CLI selection, and the plugin install are factored into a shared
`scripts/shapeup-sdlc/lib/lib-harness.sh`, which both entry points source.

The `install-harness.sh` / `migrate.sh` entrypoints stay at a stable `scripts/` path on
purpose — an update mechanism that broke its own bookmarked URL on every refactor would
defeat the point of having one.
