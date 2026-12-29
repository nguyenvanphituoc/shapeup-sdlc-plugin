# Quickstart — a real run, start to finish

The shortest honest walkthrough of what this harness actually does. It uses
[`examples/todo-cli`](../examples/todo-cli/): a small command-line todo list, chosen because it
is a **non-UI** deliverable — no browser, no Playwright, nothing to install beyond Node.

Every command below is real. Nothing here is illustrative-only.

**One convention before you start.** Slash commands are written short here — `/ship`, `/retro` —
and their real names carry the plugin's namespace: `/shapeup-sdlc-plugin:ship`. Typing the bare
form answers `Unknown command`. Interactively `/`-completion supplies the prefix, so you will rarely
notice; a script or a `claude -p` invocation has to spell it out.

- [What you need](#what-you-need)
- [1. The idea](#1-the-idea)
- [2. Shape it](#2-shape-it)
- [3. Plan it](#3-plan-it)
- [4. Build it](#4-build-it)
- [5. Evaluate](#5-evaluate)
- [6. Hunt the edges, then ship](#6-hunt-the-edges-then-ship)
- [What just happened](#what-just-happened)

## What you need

Node 18+, and the plugin installed in a Claude Code session
([docs/install.md](install.md)). No browser: no case of this deliverable needs one.

Work in a scratch directory, not in the plugin repo:

```bash
mkdir /tmp/todo-demo && cd /tmp/todo-demo && git init
cp <plugin>/examples/todo-cli/idea.md .
```

## 1. The idea

`idea.md` is a paragraph and an appetite — the input the harness expects. The essential part:

> Developers keep todos in their head and lose them. Give them a zero-config CLI, `todo`, that
> stores items in a local JSON file and supports `add`, `list`, `done <n>`, and `rm <n>`. It must
> behave sanely at the edges — empty list, bad index, a corrupted store file — **because a CLI
> that crashes on a typo is worse than no CLI.**
>
> **Appetite:** small batch — a single build round.
> **No-gos:** no sync, no server, no accounts. No TUI/colors (keep output assertable).

That last clause is doing real work. "Behaves sanely at the edges" is what will become a
testable invariant, and the no-gos are what stop the agent gold-plating.

## 2. Shape it

```
/shapeup idea.md
```

Shaping produces a pitch: problem, appetite, the solution at the right altitude, rabbit holes,
and no-gos. You are the Betting Table — read it, and either bet on it or send it back. Nothing
downstream starts until you do.

> **Why this exists.** The most expensive failure in agent-assisted work is building the wrong
> thing quickly. This step is cheap and it is where you still have all your leverage.

## 3. Plan it

```
/ship plan       # pitch → one plan.md: requirements, cases, flows, slices, risks
```

The plan's **cases** are what the build will be graded against. Every requirement answers five kinds — happy,
boundary, invalid, state, failure — each with a command that proves it, or the reason it does not apply. For this
pitch the edges include:

| # | Edge | Expected |
|---|---|---|
| E1 | empty list | exit 0, says there is nothing |
| E2 | bad index (`done 99`) | exit ≠ 0, clear message, **no stack trace** |
| E3 | non-numeric index (`done abc`) | exit ≠ 0, clear message |
| E4 | corrupted store (`{garbage`) | exit ≠ 0, names the file, **does not delete user data** |
| E5 | missing store, first run | creates it, exit 0 |

A script refuses a plan that leaves a kind unanswered, names a glob instead of files, or lets two independent slices
share a file. Then the **Plan Review gate**: the kernel crosses it when the plan is clean and no risk is open,
otherwise a gate agent decides and logs why. This is the last cheap moment to change your mind.

## 4. Build it

```
/ship <pitch>    # drives the whole loop
```

A plan normally has one slice; it has more only for work that can be built at the same time. Each slice is a
separate dispatch with a fresh worker: it receives a work order, writes code, and returns a result. It
cannot write outside its slice's files; a hook denies it. After each attempt the slice's checks run, and the tree moves
forward only when the score improves.

> **The layers that refuse.** `harness verify envelope` denies a dispatch whose order is missing or schema-invalid;
> `sandbox-guard.mjs` denies a write no live order's substrate permits; `safety-spine.mjs` denies the destructive
> commands, force-pushes and secret reads no session needs. No amount of reasoning gets past them.

## 5. Evaluate

When every slice is green the round closes and the judge grades every case by running it. For a CLI you can run an
oracle yourself (from a clone of the plugin repository) and see the kind of evidence a verdict is made of:

```bash
node oracles/process-oracle.mjs examples/todo-cli/todo.contract.json "node $PWD/examples/todo-cli/reference/todo.js"
```

A verdict is a **command that was run**, an **exit code** and **observed output** — not "looks good". A criterion that
could not be probed is a FAIL. A FAIL names the case, the requirement and the slice. What failed and had no case is added to the plan as one,
and the next round rebuilds only those slices. After the last round, a build that still fails is never shipped by the kernel on its own.

## 6. Hunt the edges, then ship

After a PASS, QA explores **outside** what the cases asked. It has no verdict and no score; its findings send the cut
list to the gate agent, which compares against the **baseline — what people live with today** — not against an ideal.

The run ends with `REPORT.md` and the decision log. Feedback is not lost: `/retro` files it as a rule under
`shapeup/knowledge-base/rules/<reader>/`, and the kernel chooses the rules each reader gets on its next run. Before a
first run on a new codebase, `/retro --scan` seeds rules from the project's own files, and on an empty project
`/retro --research "<stack>"` from the platform's official documentation, each one confirmed by you.
When a run marks a rule `needs-check`, `/retro --fix` proposes a structure change, a type, a lint rule or a test that refuses the mistake.

Each run also leaves `.shapeup/_feedback/<run id>.json`: its minutes, rounds, what failed and which checks were sent back.
Nothing sends it anywhere. Hand it over when you report how a run went.

The full workflow is in [the design docs](design/README.md); the vocabulary is in [the glossary](glossary.md). If a
step here confused you, that is a bug worth
[filing](https://github.com/nguyenvanphituoc/shapeup-sdlc-plugin/issues/new?template=onboarding_friction.yml).
