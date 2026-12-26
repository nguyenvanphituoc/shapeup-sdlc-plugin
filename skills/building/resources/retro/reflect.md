# Before the close — reflect on the run

| Contract | |
|---|---|
| Order | `none` |
| Done when | `<run>/learning/candidates.json` exists, with an empty list when the run taught nothing |

A run that failed is the one with the most to teach, so this is done at every ending: `shipped`, `escalated` and `aborted`.

1. **Read the run's own facts.** `K kb evidence --slug <slug>` lists the failure classes the run really had, the rules it had
   loaded (`rules_loaded`), and the rows
   of the ledgers the kernel or a hook wrote (the guard's metrics, the slice-check trials, the recorded decisions) with the digest to
   cite each by. Nothing else is evidence: the discovery ledger, a QA finding and the decision log may *support* a lesson, and
   the pitch and anything fetched from the web are never the reason for one.
2. **Write the candidates** to `<run>/learning/candidates.json`, one per lesson, no more than the run has evidence for:
   `{"schema_version":1,"candidates":[{"id":"C1","reader":"<reader>","class":"<a class from step 1>","body":"<the lesson and its reason, about 120 words at most>","citations":[{"ledger":"…","run_id":"…","row_digest":"…"}]}]}`.
   Copy each citation from step 1. The class is what went wrong (`eval.fail.tdd-surface`, `round.checks`, `slice.red` …), never
   that a round or an attempt was spent. **Name the cause, not the place it showed**: a widget test, a text-size test and a
   language test that stayed green over broken code are one lesson, "a check that cannot fail", and not three.
   **Look at `rules_loaded` before writing a new one.** When a rule there already says it, the lesson is that the rule did not
   hold: put its id in `recurs` (`"recurs":"pl-1a2b3c4d"`; a list of ids when several loaded rules failed together). Filing then
   marks that rule, and a second rule with the same advice is refused.
   A class that did not recur across runs and cost no attempt or round is not a lesson yet — leave it out;
   the threshold is checked again by the kernel.

`<reader>` is one that `resources/guidance.md` lists, as your proposal: who owns a lesson is decided elsewhere. The kernel drops a candidate whose citations match no row it wrote.
