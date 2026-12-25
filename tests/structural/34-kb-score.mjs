// The score, executed over synthetic histories. What it must get right is the refusals: a class that never occurred
// without the rule, a handful of runs, and a rule that names no class must not read as "the rule works". And it must
// still say so when a long history does show it — and when it shows the advice did not hold.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { scratch, put, kernel } from "../lib/fixture.mjs";

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (cond, msg) => (cond ? ok(msg) : fail(msg));
  const S = await import(join(ROOT, "kernel/shapeup/score.mjs"));
  const kb = await import(join(ROOT, "kernel/shapeup/kb.mjs"));
  const CLASS = "eval.fail.integration";
  const RULE = "pl-11111111";

  section("kb score — the arithmetic");
  check(Math.abs(S.fisherLess(0, 10, 10, 0) - 1 / 184756) < 1e-9, "Fisher: no occurrence in 10 covered runs against 10 of 10 uncovered is 1 in C(20,10), as the table says");
  check(S.fisherLess(5, 5, 5, 5) > 0.5, "equal rates give no evidence of a drop");
  check(S.welchZ([1, 1, 1, 1, 1], [1, 1, 1, 1, 1]) === 0 && S.welchZ([1, 1, 1, 1, 1], [0, 0, 0, 0, 0]) === -Infinity, "two constant windows: equal is 0, different is decisive");

  // A project whose cross-run index is written by hand: `n` runs, the first `before` without the rule.
  const project = (rows, { effect = [], rules = [{ id: RULE, targets: CLASS, status: "probation" }] } = {}) => {
    const s = scratch("kbscore");
    for (const r of rules) put(s.dir, `shapeup/knowledge-base/rules/plan/${r.id}.r.md`, kb.renderRule({ id: r.id, reader: "plan", kind: "guide", when: {}, status: r.status, ...(r.targets ? { targets: r.targets } : {}) }, "Trace the user's surface down to every file."));
    put(s.dir, ".shapeup/_learning/index.jsonl", rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
    if (effect.length) put(s.dir, ".shapeup/_kb/effect.jsonl", effect.map((r) => JSON.stringify(r)).join("\n") + "\n");
    return { ...s, score: (o) => S.score(s.dir, o) };
  };
  const day = (i) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString();
  const history = (flags, extra = {}) => flags.map(([covered, occurred], i) => ({ run_id: `r${i}`, slug: `f${i}`, at: day(i), status: "shipped", classes: occurred ? [CLASS, "round.ge2"] : [], attempts_cost: 0, ...(covered ? { rules: [RULE] } : {}), ...extra }));
  const flat = (n, c, o) => Array.from({ length: n }, () => [c, o]);

  section("kb score — a class says 'holding' only when the runs show it");
  {
    // 20 runs without the rule had the class in 14; 20 runs with it had it in 3.
    const flags = [...flat(14, false, true), ...flat(6, false, false), ...flat(3, true, true), ...flat(17, true, false)];
    const p = project(history(flags));
    try {
      const c = p.score().classes.find((x) => x.class === CLASS);
      check(c.verdict === "holding" && c.covered.with_class === 3 && c.covered.runs === 20 && c.uncovered.with_class === 14 && c.p < 0.01, `a drop from 14/20 to 3/20 is called holding, with its counts (p=${c.p})`);
    } finally { p.done(); }
  }
  {
    const p = project(history([...flat(14, false, true), ...flat(6, false, false), ...flat(14, true, true), ...flat(6, true, false)]));
    try { check(p.score().classes.find((x) => x.class === CLASS).verdict === "not-holding", "runs that had the rule having the class as often as runs without it: not holding, the case for a check"); } finally { p.done(); }
  }
  {
    const p = project(history([...flat(3, false, true), ...flat(2, false, false), ...flat(1, true, false), ...flat(2, true, false)]));
    try {
      const c = p.score().classes.find((x) => x.class === CLASS);
      check(c.verdict === "too-few-runs" && /5 runs on each side/.test(c.needs), "a handful of runs is told it needs more, not scored");
    } finally { p.done(); }
  }
  {
    // The class never occurred in a run without the rule: nothing can show it went down.
    const p = project(history([...flat(8, false, false), ...flat(8, true, false), ...flat(2, true, true)]));
    try { check(p.score().classes.find((x) => x.class === CLASS).verdict === "no-base-rate", "a class that never occurred without the rule has no base rate to fall from"); } finally { p.done(); }
  }
  {
    // Exposure kept only in the effect rows (a run from before the index named its rules) still counts as covered.
    const rows = history([...flat(10, false, true), ...flat(10, true, false)]).map((r) => { const { rules, ...rest } = r; return rest; });
    const p = project(rows, { effect: rows.slice(10).map((r) => ({ run_id: r.run_id, rule_id: RULE, targets: CLASS, loaded: true, occurred: false })) });
    try { const c = p.score().classes.find((x) => x.class === CLASS); check(c.covered.runs === 10 && c.verdict === "holding", "a run whose only record of the rule is its effect row is still covered"); } finally { p.done(); }
  }

  section("kb score — what cannot be scored is said so, and never read as working");
  {
    const p = project(history(flat(12, true, true)), { rules: [{ id: RULE, status: "active" }, { id: "pl-22222222", targets: "round.ge2", status: "active" }, { id: "pl-33333333", targets: CLASS, status: "retired" }] });
    try {
      const s = p.score();
      const why = Object.fromEntries(s.rules.map((r) => [r.id, r.reason]));
      check(s.coverage.rules_in_play === 2 && s.coverage.rules_unscorable === 2 && /names no failure class/.test(why[RULE]) && /round or an attempt/.test(why["pl-22222222"]), "a rule with no class and one that targets `round.ge2` are listed as unscorable, with the reason; a retired one is not in play");
      check(!s.classes.some((c) => ["round.ge2", "attempt.ge2"].includes(c.class)), "a round or an attempt that was only spent is never scored as a failure class");
      check(s.summary.some((l) => /cannot be scored/.test(l)), "and the summary says so in a sentence");
    } finally { p.done(); }
  }
  {
    const p = project([]);
    try { const s = p.score(); check(s.coverage.runs === 0 && s.classes.length === 0 && s.health.metrics.lost_round.verdict === "too-few-runs", "a project with no run yet gets an empty score, not an error"); } finally { p.done(); }
  }

  section("kb score — health over a long history, window by window");
  {
    // Twenty runs: the first ten each lose a round and spend two attempts, the latest ten none.
    const rows = Array.from({ length: 20 }, (_, i) => ({ run_id: `r${i}`, slug: `f${i}`, at: day(i), status: "shipped", classes: i < 10 ? ["round.ge2"] : [], attempts_cost: i < 10 ? 2 : 0, plugin_version: i < 10 ? "8.1.0" : "8.2.0", slices: 4 }));
    const p = project(rows);
    try {
      const h = p.score().health;
      check(h.metrics.lost_round.verdict === "improving" && h.metrics.attempts_cost.verdict === "improving" && h.metrics.attempts_per_slice.verdict === "improving", "runs that stopped losing rounds read as improving, per run and per slice");
      check(h.by_version.find((v) => v.version === "8.1.0")?.lost_round === 1 && h.by_version.find((v) => v.version === "8.2.0")?.lost_round === 0, "and are split by the harness version that ran them");
      check(p.score({ last: 8 }).coverage.runs === 8 && p.score({ last: 8 }).health.metrics.lost_round.verdict === "too-few-runs", "--last keeps only the latest runs, and eight runs make no two windows of five");
      check(p.score({ window: 5 }).health.window === 5, "--window sets the size of the windows");
    } finally { p.done(); }
  }
  {
    const rows = Array.from({ length: 20 }, (_, i) => ({ run_id: `r${i}`, slug: `f${i}`, at: day(i), status: "shipped", classes: i % 2 ? ["round.ge2"] : [], attempts_cost: i % 2 }));
    const p = project(rows);
    try { check(p.score().health.metrics.lost_round.verdict === "flat", "the same mix in both windows reads as flat"); } finally { p.done(); }
  }

  section("kb score — the close writes what a later score reads");
  {
    const s = scratch("kbscore2", { git: true }); const cwd = s.dir; const SLUG = "w";
    try {
      const k = (args) => kernel(ROOT, [...args, "--cwd", cwd], { cwd });
      put(cwd, `shapeup/knowledge-base/rules/plan/${RULE}.r.md`, kb.renderRule({ id: RULE, reader: "plan", kind: "guide", when: {}, targets: CLASS, status: "probation" }, "Trace it."));
      const rev = kb.loadRules(cwd)[0].rev;
      k(["init", "run", "--slug", SLUG, "--intake-text", "x"]);
      const runId = JSON.parse(readFileSync(join(cwd, ".shapeup/w/receipt.json"), "utf8")).run_id;
      put(cwd, ".shapeup/w/orders/build-r1-a1.json", { schema_version: 1, order_id: "w/build-r1-a1", run_id: runId, worker: "task-executor", mode: "orchestrated", operation: "execute", payload: { kb_load_set: [rev] }, substrate: { allowed: ["src/**"], frozen: [], own: [] } });
      k(["order", "close", "--slug", SLUG, "--status", "escalated", "--cause", "t"]);
      const row = readFileSync(join(cwd, ".shapeup/_learning/index.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).at(-1);
      check(JSON.stringify(row.rules) === JSON.stringify([RULE]) && typeof row.plugin_version === "string", "the index row names the rules the run had and the harness version that ran it");
      const cli = k(["kb", "score"]);
      check(cli.status === 0 && cli.out?.coverage?.runs === 1 && cli.out.coverage.runs_with_rules_recorded === 1, "kb score reads that row back, with no run open and no slug");
    } finally { s.done(); }
  }
}
