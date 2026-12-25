# Score — whether the knowledge base is making later runs go better

| Contract | |
|---|---|
| Phase | `sub-command` |
| Order | `none` |
| Gate | `none` |
| Done when | the score the kernel printed has been read to the PO in the report of step 4, and nothing in the project was changed |

`/retro --score [--last <runs>] [--window <runs>]` runs **outside** a run, and writes nothing. A project that has shipped for
weeks holds dozens of rules and dozens of runs, and nobody can tell by looking whether the rules are earning their place. The
kernel answers from its own records, never from what a reflector said: which failure class each run had (the cross-run index),
which rules each run loaded, and how big the run was.

1. **Run it.** `K kb score` (`--last N` keeps the latest N runs; `--window N` sets the runs in each health window, default 10).
   It needs no slug and no open run. The counters live on this machine: say so when the PO works from several.
2. **Read `coverage` first.** `runs_with_rules_recorded` and `runs_sized` count the runs old enough to lack those facts; for
   them the score falls back to the effect rows or leaves the run out of the size-normalised line, and says which. A rule in
   `rules_unscorable` names no failure class, or names `round.ge2` / `attempt.ge2`, which only say a round or an attempt was
   spent: nothing can show it worked. That count is the first thing to fix, by giving the rule a class it targets (`/retro`
   edits a rule), not by trusting it.
3. **Read each class.** A class compares the runs that loaded a rule targeting it with the runs that did not, with the counts.
   | Verdict | Means | What to do |
   |---|---|---|
   | `holding` | runs with the rule had the class less often, and the difference is unlikely to be chance | keep it; the records are consistent with it working, not a proof |
   | `not-holding` | runs with the rule had the class as often or more | the case for `/retro --fix <id>`, or for rewording the rule |
   | `inconclusive` | a lower rate, but not clearly beyond chance | wait for more runs |
   | `too-few-runs` / `no-base-rate` | not enough runs on each side, or the class never occurred without the rule | wait; do not read it as working |
   | `no-rule` | a class that occurs and that no rule targets | where the next lesson may come from |
4. **Report**, in the PO's words, from `summary`: what holds, what does not, what cannot be told and why, and whether
   `health` shows runs getting cheaper (`improving`), costlier (`worse`) or neither (`flat`), by harness version where the
   runs recorded it. A drop in `health` that appears right where a harness version changed says more about the version than
   about the rules. Say the comparison is between runs, not an experiment: later runs differ from earlier ones in more than
   the rules they carry. Change nothing.
