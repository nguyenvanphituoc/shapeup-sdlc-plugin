---
name: retro
argument-hint: "<feedback> | --scan | --research <stack> | --fix [rule id] | --score"
description: File feedback as team-shared knowledge-base rules, one rule per file
---
Use the **building** skill's `retro` sub-command on $ARGUMENTS; this skill only hands over the arguments. The files are that skill's:
the candidates come from `resources/retro/from-feedback.md`, `resources/retro/from-scan.md` or `resources/retro/from-research.md` and are filed by
`resources/retro/file-rules.md`; `--fix` is `resources/retro/fix.md` and `--score` is `resources/retro/score.md`.

- `/retro <feedback>` — turn what the PO said (usually at the Ship Sign-off gate) into rule files, one rule per file,
  under committed `shapeup/knowledge-base/rules/<reader>/`.
- `/retro --scan` — draft the same kind of rules from the project on disk (build and toolchain files, CI config,
  CLAUDE.md, README), before the first feature or after the toolchain changes.
- `/retro --research <stack>` — draft them from the platform's official documentation only, for a project with
  nothing on disk yet, or as a second opinion on a scan. The stack is required and never guessed.
- `/retro --fix [rule id]` — for a rule whose failure came back although it was loaded (`needs-check`), or one you name:
  propose a lint, a type or a test that refuses the mistake, build it once the PO agrees, and prove it catches the old one.

- `/retro --score` — say, from the runs' own records, whether the knowledge base is making later runs go better: per failure
  class, whether runs that had a rule for it had it less often, and which rules cannot be scored. It changes nothing.

Whatever the source, every candidate rule goes through the Retro Ownership gate, where the PO — never you — says which
reader owns it; a mechanism-at-fault lesson is filed as a `harness-defect`, and guidance never decides a gate.
Inside a run you do not file rules by hand: the run reflects on itself before it closes.

_On Codex and the ChatGPT desktop app, where skills take no argument list, `$ARGUMENTS` means whatever the user typed after the skill's name (flags such as `--no-qa` included)._
