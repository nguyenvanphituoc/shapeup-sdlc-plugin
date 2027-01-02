# Intake — opening a run

| Contract | |
|---|---|
| Order | `none` |
| Done when | `<run>/receipt.json` and `<run>/run-args.json` exist, `<spec>project-profile.md` is written, and `K run setup --slug <slug>` exits 0 |

Everything the run needs is pinned once, here, so nothing later has to guess. The intake is a
**kicked-off pitch**: shaping, betting and kick-off are the PO's own and happen upstream. A raw idea is
not an intake. Nothing on disk says a pitch was bet on: a person naming it is the bet, so never infer one.

## 1. Resolve the pitch

In order: the pitch the run was started on (also `--pitch <path>`, `--spec <folder>`), requirement text passed to the
skill. **None resolvable → stop.** Print "✋ NO INTAKE — name a kicked-off pitch (`--pitch <path>`)" and
nothing else: do not print the block of §6 or describe the work that "will" follow.
A run with no spec has nothing to drive, and narrating one reads exactly like a run that worked.

A pitch is `shaping.md` plus its `breadboard.md`. You find the breadboard beside the pitch, in
`shapeup/<slug>/shaping/`, one the PO names, or inline in a single `pitch.md`, and you copy it to
`.shapeup/<slug>/breadboard.md` once the run is open: that is the path every planning order freezes and every worker reads.

## 2. English

A pitch or breadboard that is not in English gets an English copy first, and the run opens on the copy:
`resources/intake/language.md`.

## 3. Collect, explicitly

Never inferred from nothing: read what the pitch, the command line and the settings say; for a value none of them gives, use the documented default and raise it as a question, so that the choice is on record.

| | |
|---|---|
| Appetite | the pitch frontmatter's `appetite`. Missing or uncapped is a risk: say so in the block of §6 and among the plan's risks. It sizes the round budget: 1 week → 2 rounds, 2 weeks → 3, 6 weeks → 4. |
| Stack hint | aims the plan's reading of the code and the run commands (e.g. "pnpm, Next 16 web :3000") |
| Eval dimensions | default: none named, and the judge grades all three. A set counts only when the pitch names it, because a resumed run remembers nothing else; it must reach every `evaluate` order's `dimensions`, or it grades nothing. What is left out is reported as not evaluated. |
| Rounds, attempts | default 3 rounds, 5 attempts per slice per round. `resources/build/round.md` says why there are two breakers |
| Auto level | none: every run is unattended. The switches older versions had for it (`--auto-level`, `--auto`, `--unattended` among them) are accepted and ignored |
| Models | resolve once: flags, then `.claude/settings.local.json`, then `.claude/settings.json`, then defaults, and pass the result as `--exec-model` / `--eval-model` / `--qa-model`. Exec and eval must be sonnet or above — `init run` refuses a cheaper tier. A model the member's plan does not offer degrades one tier down, never below sonnet, and the degrade is said in the block of §6, never silent. |
| Run commands | the build command (`run_cmd`), and the profile's `build_probe` and `launch_probe`. A `mobile` profile with no launch probe has nobody owning the install and launch risk: say so. |
| Knowledge base | read the rules about running a feature: with a rule table, `K init run` has compiled them and the launch record's `kb.path` names the file (read its general section); with none, read `shapeup/knowledge-base/building.md` and then `tech-lead.md` (`resources/guidance.md`) if they exist. A rule may add a question or a check, and may propose a run value: do not apply that one, raise it as a question. With no file at all, go on. |

## 4. Open the run

On Codex, the ChatGPT desktop app, and Antigravity (`agy`) no variable is expanded in a skill: there `${CLAUDE_PLUGIN_ROOT}` is the path the session was given when it started ("shapeup-sdlc-plugin is installed at …"), and without that line it is the folder that holds this plugin's `skills/` folder.

Write the requirement to a file first and pass the path; a multi-line requirement inlined into a shell
argument is where this step goes wrong. **Every switch the operator typed goes on this one command**: `init
run` writes the launch record (§7) in the same act as the receipt, so a switch left off it does nothing.

```bash
node "${CLAUDE_PLUGIN_ROOT}/kernel/harness.mjs" init run --slug <slug> --intake-file <path> [--host claude|codex|antigravity] [--max-rounds 3] [--attempts 5] [--exec-model <m>] [--eval-model <m>] [--qa-model <m>] [--no-eval] [--no-qa] [--parallel-scopes <N>]
```

Collect every value in §3 *before* this command, so the record is right the first time; a change asked
for before there is a plan re-opens the run with `--force`: nothing is lost.

**Exit 2 naming a role** means a model is below the floor (`exec` and `eval` must be sonnet or above; `qa` and,
under `--no-eval`, `eval` are not checked): say which and stop: a failed preflight is the PO's to fix, and is not a question to raise. An unknown switch exits 2 too, naming it.

**Exit 3 means a run is already open, or the worker roster is missing.** For an open run the refusal prints the
launch record it keeps — the switches typed to *this* call were not applied — and that run stands. `--force` reopens deliberately: it answers every order nobody answered as abandoned, moves the replaced run's
orders, results and reports to `<run>/archive/`, retires the fence's pointer and writes a fresh record; once a plan exists, only the PO asks for it.

**On every host**, check the write fence answers before anything is planned (on Codex and the ChatGPT desktop app put `--host codex` on the command above first: its hooks run there only once the user has reviewed and trusted them, and a hook that
does not run says nothing). The refusal must carry this run's id: a hook that fired outside the run, from another checkout, does not count:

1. `node "${CLAUDE_PLUGIN_ROOT}/kernel/harness.mjs" verify fence-canary --slug <slug> --path` prints a path and a line.
2. Write that line into that path with your file-edit tool, exactly once. It must be refused.
3. `node "${CLAUDE_PLUGIN_ROOT}/kernel/harness.mjs" verify fence-canary --slug <slug>`. Exit 0: go on. Exit 1: the
   fence is off in this session. Delete the file if it was written, close the run
   (`node "${CLAUDE_PLUGIN_ROOT}/kernel/harness.mjs" order close --slug <slug> --status aborted --cause "write fence not answering"`)
   and tell the user to review and trust the plugin's hooks, then start again. A run never goes on without the fence.

## 5. The shared profile

Write `shapeup/<slug>/project-profile.md`: frontmatter `{schema_version: 1, archetype, entry_point}` plus,
when the project has them, `build_probe` and `launch_probe`. Nothing downstream can be
wired without it, and a typo in the `archetype` enum must fail rather than silently disable a check. When the project has
end-to-end scenarios of earlier features, name their commands in the body, and say whether they can run beside the
evaluation: each needs its own database and ports for that.

| Field | Meaning |
|---|---|
| `archetype` | `client-only-game` · `web-service` · `mobile` · `library` · `data-pipeline` |
| `entry_point` | the composition root each slice's `entry_call_site` is named against. Where some module composes the app, name that one rather than the file the platform happens to start |
| `run_cmd` | the command that builds the product, or starts it where nothing needs building; the judge is handed it, with `build_probe` standing in when it is absent, and `launch_probe` brings the app up where this is only a build |
| `build_probe` | asserts the BUILT ARTIFACT covers what the run wrote — a green exit code is not proof the feature compiled when the toolchain compiles only what an entry point reaches |
| `launch_probe` | installs, starts and asserts the first screen. A `mobile` profile without one is worth saying in §6, because nothing else launches the app |
| `round_checks` | the commands that judge the whole tree — lint, typecheck, the full suite — as a list. They run once per round, not once per slice, so a case never repeats one: it names its own narrower command. A slow check of one feature is not one of these: the plan marks it. Write it whenever such commands exist |
| `setup_probe` | write it whenever a check needs something installed that the repository does not carry (a browser the tests drive, a database, a simulator): a command that exits 0 when it is there, e.g. `npx playwright install --dry-run chromium` or the project's own doctor script. `K run setup` runs it once and a failure refuses the run |
| `serve_cmd`, `ready_probe` | write both whenever the checks talk to a running app: the command that serves it, and one that exits 0 once it answers. `K run warm` then serves it once per round instead of every check starting its own |
| `app_url` | address where the running app is served over HTTP (e.g. `http://localhost:3000`); leave unset when not served over HTTP |
| `out_of_bounds` | list of areas no worker may touch (e.g. `[live payments, real email, production data]`) |

For projects with multiple execution surfaces or explicit data seeding, add optional markdown tables in the body of `project-profile.md`:

- `## Surfaces` (`surface`, `start`, `ready`, `stop`, `driver`, `isolation`, `evidence`): pairs each surface (`browser`, `simulator`, `emulator`, `device`, `container`, `process`) with its lifecycle commands (including explicit teardown such as `docker compose down`), CLI driver, and isolation (`parallel`, `shared`, or `exclusive` for simulators, emulators and physical devices). Escape literal pipes inside table cells as `\|`.
- `## Seeds` (`profile`, `command`, `fast_command`, `manifest`, `surfaces`): idempotent data seed commands run via `K run seed --slug <slug> --profile <name> [--fast]`, with an optional fast reset command and baseline manifest path (kept inside the project root). Note: the environment check in `run seed` is a best-effort guard against common production flags, not a security boundary against arbitrary database URLs.

They are run once per round, before anything is judged: a slice's check can be green while its
code never compiles, on any toolchain that compiles only what the entry point reaches, so `build_probe` asserts the
built artifact. A red step ends the round with no verdict, and its failure is the next round's bug.

Run `K run setup --slug <slug>` once the profile is written: it validates the profile tables, runs `setup_probe` and verifies the default seed once, and a failure refuses the run here, not inside an executor.

## 6. Say what was pinned

Print the block.

```
⏸ Intake & Run Config
Feature      : <slug>   (kicked-off pitch: <path>)
Intake lang  : English | translated → <name>.en.md
Appetite     : ~1 week | ~2 weeks | ~6 weeks | ⚠ missing — scope uncapped
Eval dims    : auto | the named set        Rounds: <N>
Run commands : <run_cmd> · build_probe <set|—> · launch_probe <set|— ⚠ mobile>
Model matrix : exec=<m> eval=<m> qa=<m>   (source: flags | settings.local | settings.json | default)
Budgets      : round_budget=<N> (outer)   attempt_budget=<N> (inner, per slice)
Knowledge    : building.md — <N> rules | none
```

## 7. The launch record

`.shapeup/<slug>/run-args.json` is what this run was launched with, written by `init run`;
it is the only place a typed switch survives.

| Switch on `init run` | Field |
|---|---|
| `--exec-model` `--eval-model` `--qa-model` | `models.{exec,eval,qa}` — a flag, else `SHAPEUP_EXEC_MODEL` / `SHAPEUP_EVAL_MODEL` / `SHAPEUP_QA_MODEL`, else `sonnet`; `qa` follows `exec` |
| `--max-rounds` `--attempts` | `budgets.{maxRounds,attemptBudget}` |
| `--no-eval` | `noEval` — skips the evaluation; the ship report says so in its first line and never reads as verified; you do not write PASS over a run launched with it |
| `--no-qa` | `noQa` — skips the QA hunt, and the record says so |
| `--parallel-scopes N` | `maxParallelScopes` — how many slices build at once (default 4; `1` = sequential) |
