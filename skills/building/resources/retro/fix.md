# Fix — turn advice that did not hold into a check

| Contract | |
|---|---|
| Phase | `sub-command` |
| Order | `none` |
| Gate | `none` |
| Done when | each rule the PO chose is `enforced` by a command the kernel saw catch the old mistake, or the PO said to leave it, and the report of step 5 is printed |

`/retro --fix [rule id]` runs **outside** a run, with a PO present. A rule marked `needs-check` was loaded and its failure
came back all the same: saying it again, louder, changes nothing. Something in the project has to refuse the mistake.
This is the one part of the retro that edits the project, so nothing is written before the PO agrees to that change.

1. **Choose the rule.** `K kb enforce` lists the `needs-check` rules with the runs their failure came back in, and the others
   under `others`. An id the PO typed is taken whatever its status, a `retired` one included. With no id and nothing marked,
   say so, show `others` in one line each, and ask which to take; none is an answer. Take one rule at a time.
2. **Find the mistake as it was made.** The code of a run in `came_back_in`, its report, or the commit that repaired it
   (`git log -S`). Name the file and the lines. If no real instance can be found, say so and ask the PO for one: a check
   built against an invented mistake catches the invention.
3. **Propose, and wait.** Take the highest step of this ladder that the mistake allows, and say why the ones above it do not fit:

   | Step | The mistake … |
   |---|---|
   | 1. structure | cannot be written any more: one owner, one way in, the wrong call gone |
   | 2. types | does not compile |
   | 3. lint | is refused by the linter the project already runs |
   | 4. test | turns a test red, one that asserts the behaviour and not the text of the code |

   Show the PO the files that would change, the command that would fail, and what else the check might refuse by accident.
   No new dependency and no new tool unless the PO asks for it. A rule that is a matter of judgement fits no step: say so, and
   offer to reword it, retire it, or leave it as it is.
4. **Build it, then let the kernel measure it.** Make the agreed change and nothing beside it. If the check finds the same
   mistake elsewhere in the project, list the places and ask before repairing them. Then write a copy of the file **with the old
   mistake in it** to `.shapeup/_kb/enforce/<rule id>.txt` (the project's own file is not touched) and run
   `K kb enforce --id <rule id> --by "<command>" --file <the project file> --mistake .shapeup/_kb/enforce/<rule id>.txt`.
   The kernel runs the command on the project as it is, puts the mistake in, runs it again, and puts the file back. Read the
   `red` it prints: it must fail on *this* mistake, not on a syntax error in the copy. When it is refused, repair the check and
   not the copy; after two refusals tell the PO and leave the rule as it was.
   `--by` is a command the project already runs on every change (its lint, type check or test script), or part of one. When no such
   script reaches the check, tell the PO: a check nobody runs enforces nothing. `round_checks` in the project profile is one place.
5. **Report**, one line per rule: the step taken, the files changed, the command, and the line that failed. The rule is now
   `enforced`: it stays on file with the command that holds it and is no longer loaded into orders. Commit nothing unless the PO asks.
   To undo it, set the rule's `status` back to `active` and delete its `enforced_by` line.
