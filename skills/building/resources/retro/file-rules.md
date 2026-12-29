# File — the rules a person agreed to, under the reader who will act on them

| Contract | |
|---|---|
| Order | `none` |
| Done when | every rule the PO assigned is a rule file under `shapeup/knowledge-base/rules/<reader>/`, and the report of step 3 is printed |

It starts from a list of candidate rules, wherever they came from, with a PO present: their assignment is the authority. A
scanned or researched rule is confirmed here like any other; nothing is filed on a scan's or a document's word alone.

## 1. Ask who owns each

**Do not infer which reader a rule belongs to**: a miscategorized rule lands in a file the wrong reader loads, or none.
The readers, and what each is good for, are in `resources/guidance.md`, and they are the complete set. Present every
candidate, then stop and wait:

```
⏸ Which reader should act on each rule?
Valid: <the readers> [harness-defect — the mechanism is at fault, filed as a raw idea] [skip — not coachable]

  R1. "<generalized rule>"   (why: <reason>)        → ?
  R2. "<generalized rule>"   (why: <reason>)        → ?

Reply with an assignment per rule, e.g. "R1→plan, R2→harness-defect, R3→skip". A rule may go to more than one reader.
```

- **No silent defaulting.** An ambiguous reply, or a rule left unassigned, is asked once more for that rule. Never
  pick a reader on the PO's behalf.
- **`skip` is a first-class answer.** One-off context with no general lesson is recorded as skipped in your summary and
  written nowhere.
- **The judge and the census take no rules.** Say a rule meant for one of them is not coachable (a coached judge is a second
  grader), and offer the nearest real reader, usually `plan`, or `skip`.
- **A rule steers and never decides.** It may add a question, a check or a warning. It may never answer, skip or reorder a review,
  widen a substrate, or alter a probe or a fixture. "Always insist on a launch probe for a mobile project" steers; "go on when
  the build is green even if a slice has no check" decides: say so, and offer `harness-defect` or `skip`.
- **Recommend `harness-defect` when the mechanism is at fault**: the rule asks a reader to compensate for something the
  harness was supposed to enforce ("cross-check X because the bookkeeping step gets skipped"). The PO still decides.

## 2. File each

One file per rule, whose id and revision the kernel derives from the text, so a teammate's `git pull` merges rules and not
one shared file.

1. **Look first.** `K kb select --reader <reader>` shows what the reader loads today. Sharpen an existing rule rather than adding a
   near-duplicate: say so in your summary, and retire the weaker one by editing the file's `status` to `retired`.
2. **File it:** `K kb add --reader <reader> --body "<generalized rule, its reason kept, about 120 words at most>"`, with
   `--when '{"operation":["fix"]}'` when it applies to one kind of order only (the keys are the ones `K kb lint` names).
   Its provenance goes in the body. There are three lineages: a rescan replaces only scan-provenance rules and a research
   re-run only research-provenance ones. One exception, deliberate and one-directional: a scan rule that says the same as a
   research rule, with disk evidence, supersedes it — retire the research rule and note the merge, because the project's own
   files outrank a document about the platform. `kb add` lints the table and refuses what would load wrong; it is also
   refused while a run is open.
3. **A suggested run value** (archetype, entry point, a probe, a run command, a stack hint) is filed with `--kind ask`, or
   left as a line in the report. You never write `project-profile.md`: it has one writer, and it is not you.
4. **A `harness-defect`** is appended to `shapeup/knowledge-base/harness-defects.md` (create it if missing): committed, **read by
   no reader**, the PO's backlog of drafted raw ideas for the Betting Table. A mention in a report would evaporate; a
   reader's file would steer the wrong actor.

   ```markdown
   # Harness Defect Register

   > Drafted raw ideas for the Betting Table, filed from feedback a person marked `harness-defect`.
   > **Read by no reader.** Remove an entry when its fix ships or its pitch is bet.

   ## Defects
   - **HD-001** — <symptom observed at ship>. Suspected mechanism: <hook/check/contract>.
     Raw idea: <one-paragraph pitch seed>. · from `<feature-slug>` (<date>)
   ```

You write only under `shapeup/knowledge-base/`: the `.shapeup/` run trace is gitignored, and a rule there never reaches the team.

## 3. Report back

Say which rules went to which file (with ids), which were consolidated, which were filed as harness defects (nothing acts on
these until the PO bets one), and which were skipped and why. The files are committed, so a teammate inherits them on `git
pull`. After a scan, add which run values are new, to agree when the next run opens. After research, add its confirmed /
contradicted / unknown table, and that the first feature is where its rules meet reality: once it has shipped, a scan reads the
toolchain it created and retires the research rules it confirms.
