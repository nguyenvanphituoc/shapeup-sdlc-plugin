# Feedback — what the last round showed goes into the plan

| Contract | |
|---|---|
| Order | `none` |
| Done when | `K plan check --slug <slug>` exits 0 and `<run>/feedback/r<R>.md` lists what failed and the cases added for it |

`<R>` is the round about to start. A failed round feeds the plan before it feeds a builder, so the next judge grades what
went wrong as a case and nobody has to remember it.

1. **Read what failed first**: `K plan trace --slug <slug> --round <R-1>` when a judge ran, the round's checks, the
   launch note, and the last entry of `<run>/decision-log.md`; where that sends findings back, those findings with
   their repros. Keep that list: once a case is added, the same trace calls it ungraded too.
2. **Add a case for each behaviour no case names yet**: a bug filed beyond its case, an earlier scenario this round
   broke, a reason given for going again over a pass, a finding sent back. It goes under the requirement it breaks, with a new id, the
   values that failed, and the check. Rows already there stay as they are. A red lint, typecheck, build or launch gets
   no row: it travels in the fix order.
3. **Name a check the slice already runs** where the test belongs in that file. A new command changes what the score is
   counted against, so that attempt is kept whatever it scores.
4. `K plan check --slug <slug>` exits 0. The plan is not reviewed again.
5. Write the list of step 1, each entry with the case that now covers it, to `<run>/feedback/r<R>.md`. Its first line says which
   slices have to change: `rebuild: S2, S4`. Leave out a green slice the failure is not in: a lint error in another slice's
   file, a case that failed because its own row in the plan named the wrong file. `rebuild: none` when no code has to change.
   When you cannot tell, leave the line out: every slice the failure could be in is then built again.
