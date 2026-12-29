# Candidates from feedback — what a person said, as rules

| Contract | |
|---|---|
| Order | `none` |
| Done when | the candidate rules are listed, or the PO said there is nothing to record |

A run that shipped has closed and frozen its report: nothing is signed off again here.

1. Print how it ended, from the report and the run's own record:

   ```
   Feature   : <slug> — <how the run ended: shipped | escalated | aborted>, as `close.json` records it
   Rounds    : <rounds_used>
   Verdict   : <verdict> (dims: <dims_evaluated>; not evaluated: <the dimensions left out>)
   QA        : <qa_findings> findings | skipped | not-hunted
   Report    : shapeup/<slug>/REPORT.md
   ```

2. When no feedback was given yet, ask once: "Anything to record?" A bare "no" ends it; nothing is filed. End with
   `✅ <slug> — <verdict>, <rounds> round(s)`.
3. Substantive feedback is usually a blob. Split it into atomic rules and generalize each incident into a habit ("DTO had
   9 fields nobody used" → "prefer the minimum DTO that satisfies the AC; do not add speculative fields"). Keep the *why*
   with each: a rule without its reason gets ignored or misapplied.

List the candidates, 15 per reader at most: fewer, sharper rules survive. Provenance: `from <feature-slug> (<date>)`.
