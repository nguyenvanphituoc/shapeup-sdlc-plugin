# Putting a gate to the gate agent

1. **The kernel first**: `K gate --resolve <gate> --auto --slug <slug>`, with `--round R` when the step has a round, and
   `--verdict pass|fail` from the evaluation when `answers` has `pass`. Exit 0: answered. Exit 4 gives a `reason`.
2. **Then the agent** `shapeup-sdlc-plugin:gate-agent`, started anew each time with the step's `model`. Send the step's
   `gate`, `name`, `goal` and `answers`, the round, that reason, the paths in `read`, those in `absent` as absent, the output of each command in `ask` (run
   it with `K`), `rounds`, and the kernel command with its absolute path. Never your own opinion of the answer. It
   decides, writes the decision log and records the answer itself.

A question with no gate goes to the same agent, with the files it is about.

| It returns | You |
|---|---|
| a decision | ask what is next |
| findings, each naming a file | repair them and start it again. Findings a second time: the run cannot go on |
| a refusal by the kernel | a refused `fix-findings` is answered again, without it. Any other: write the ship report if the census exists; the run cannot go on |
| nothing | start it once more; then the run cannot go on |

A kernel refusal, a fence denial, a failed preflight and a permission prompt are not questions: never send one. A
guidance rule (`kb.path` in the launch record) may add a check to what you send, never an answer.
