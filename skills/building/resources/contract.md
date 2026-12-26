# The contract every activity file opens with

An activity is one thing the loop does itself: open the run, write the plan, do the census. Each is one file under a
folder of `resources/`, and it opens with the same two rows, directly under its title:

```markdown
| Contract | |
|---|---|
| Order | `plan` |
| Done when | `<spec>plan.md` exists and `K plan check --slug <slug>` exits 0 |
```

| Row | What it holds |
|---|---|
| Order | the operation of the order it opens, or `none` |
| Done when | what can be read on disk once it is finished |

**An activity does not know where it stands.** What runs before it, what gate follows it and what comes next are in the
workflow `K run next` reads, and nowhere else: a second copy here would be a second thing to keep true.

**Adding one** is this file and one step of the workflow that names it in `unit` and declares what it `reads` and `writes`, or a line under Sub-commands in
`SKILL.md` when a person starts it. Files that only explain, and templates, open with no contract.
