// score — did the loop's feedback make later runs go better? Answered from the kernel's own records, at read time.
//
// A rule is advice, and the question a long-lived project asks is whether the runs that had it fared better than
// the runs that did not. Nothing here depends on what a reflector said happened: a class occurred or not by the
// run's ledgers (the cross-run index), a rule was loaded or not by the orders (the index's `rules`, or the effect
// rows older runs left). Three questions, each answered with counts so the reader can weigh them:
//
//   classes    for each failure class a rule targets — did runs that loaded such a rule have it less often than
//              runs that did not? (one-sided Fisher exact test; a verdict only with enough runs on both sides)
//   health     are runs getting cheaper — lost rounds, attempts spent, escalations — comparing the latest window
//              of runs with the one before it, by harness version too
//   rules      which rules can be scored at all, and which cannot (a rule that names no class, or names a round
//              or an attempt that was only spent, leaves nothing to compare)
//
// This is an observational comparison, not an experiment: later runs differ from earlier ones in more than the
// rules they carry, so a verdict says "the records are consistent with the rule working", never "proved". What it
// refuses to do is the opposite error — to call a rule effective on a class that never occurred, or on a handful of runs.
import { readFileSync } from "node:fs";
import { loadRules } from "./kb.mjs";
import { readIndex } from "./learning.mjs";
import { kbEffect } from "./paths.mjs";
import { CONSEQUENCES } from "./signal-names.mjs";

/** Runs needed on each side of a comparison before it may be called anything but "too few". */
export const MIN_SIDE = 5;
/** Largest one-sided p at which fewer occurrences among covered runs are called a rule that holds. */
export const P_HOLD = 0.1;
/** z beyond which a change between two windows of runs is more than noise (one-sided, about 95%). */
export const Z_CHANGE = 1.645;
/** Runs in the latest window of the health series. */
export const WINDOW = 10;

const jsonl = (p) => { try { return readFileSync(p, "utf8").split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }); } catch { return []; } };
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const round = (x, d = 3) => (x === null || !Number.isFinite(x) ? x : Number(x.toFixed(d)));

/** log(n!) for n up to `max`, built once per call. */
const logFact = (max) => { const f = [0]; for (let i = 1; i <= max; i++) f[i] = f[i - 1] + Math.log(i); return f; };

/**
 * One-sided Fisher exact p for "the first group has fewer occurrences than chance gives".
 * @param {number} a - Occurrences among covered runs.  @param {number} b - Covered runs without it.
 * @param {number} c - Occurrences among uncovered runs.  @param {number} d - Uncovered runs without it.
 * @returns {number} P(X <= a) with X hypergeometric over the table's margins.
 */
export function fisherLess(a, b, c, d) {
  const n = a + b + c + d; const K = a + c; const m = a + b;
  const lf = logFact(n);
  const lc = (x, y) => lf[x] - lf[y] - lf[x - y];
  let p = 0;
  for (let x = Math.max(0, m - (n - K)); x <= Math.min(a, K, m); x++) p += Math.exp(lc(K, x) + lc(n - K, m - x) - lc(n, m));
  return Math.min(1, p);
}

/** Welch z of (later − earlier) over two samples; ±Infinity when both are constant and differ, 0 when they are equal. */
export function welchZ(earlier, later) {
  const m1 = mean(earlier); const m2 = mean(later);
  const v = (a, m) => (a.length > 1 ? a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1) : 0);
  const se = Math.sqrt(v(earlier, m1) / earlier.length + v(later, m2) / later.length);
  if (se === 0) return m2 === m1 ? 0 : (m2 > m1 ? Infinity : -Infinity);
  return (m2 - m1) / se;
}

/** What a rule's `targets` leaves to measure. */
function scorable(rule) {
  const t = rule.meta.targets;
  if (!t) return { ok: false, reason: "names no failure class" };
  if (CONSEQUENCES.includes(t)) return { ok: false, reason: `targets ${t}, which says a round or an attempt was spent and not what went wrong` };
  return { ok: true };
}

/**
 * Score a project's rule table against its runs.
 * @param {string} cwd - Project root.
 * @param {{last?: number, window?: number}} [opts] - `last`: only the latest N runs. `window`: runs in the health windows.
 * @returns {object} coverage, classes, health, rules and a plain-language summary.
 */
export function score(cwd, opts = {}) {
  let index = readIndex(cwd).filter((r) => r.run_id).sort((x, y) => String(x.at).localeCompare(String(y.at)));
  if (opts.last > 0) index = index.slice(-opts.last);
  const effect = jsonl(kbEffect(cwd));
  const rules = loadRules(cwd).filter((r) => !r.errors.length);

  // Exposure: a run had a rule when its own record says so, or when an effect row of a run before the index kept `rules` says so.
  const had = new Map(index.map((r) => [r.run_id, new Set(r.rules ?? [])]));
  for (const e of effect) if (e.loaded && had.has(e.run_id)) had.get(e.run_id).add(e.rule_id);

  // ── classes ──
  const seen = new Set(index.flatMap((r) => r.classes ?? []).filter((c) => !CONSEQUENCES.includes(c)));
  const classes = [...seen].sort().map((klass) => {
    const ids = rules.filter((r) => r.meta.targets === klass).map((r) => r.meta.id);
    const occurs = (r) => (r.classes ?? []).includes(klass);
    if (!ids.length) return { class: klass, rules: [], verdict: "no-rule", runs_with_class: index.filter(occurs).length, of_runs: index.length };
    const cov = index.filter((r) => ids.some((id) => had.get(r.run_id)?.has(id)));
    const unc = index.filter((r) => !cov.includes(r));
    const a = cov.filter(occurs).length; const c = unc.filter(occurs).length;
    const b = cov.length - a; const d = unc.length - c;
    const out = { class: klass, rules: ids, covered: { runs: cov.length, with_class: a, rate: cov.length ? round(a / cov.length) : null }, uncovered: { runs: unc.length, with_class: c, rate: unc.length ? round(c / unc.length) : null } };
    if (cov.length < MIN_SIDE || unc.length < MIN_SIDE) return { ...out, verdict: "too-few-runs", needs: `${MIN_SIDE} runs on each side; has ${cov.length} that loaded a rule for it and ${unc.length} that did not` };
    if (c === 0) return { ...out, verdict: "no-base-rate", needs: "the class has not occurred in a run without the rule, so nothing can show it went down" };
    const p = fisherLess(a, b, c, d);
    const lower = a / cov.length < c / unc.length;
    return { ...out, p: round(p), verdict: lower && p <= P_HOLD ? "holding" : (a / cov.length >= c / unc.length ? "not-holding" : "inconclusive") };
  });

  // ── health ──
  const lostRound = (r) => ((r.classes ?? []).includes("round.ge2") ? 1 : 0);
  const series = {
    lost_round: { of: (r) => lostRound(r), unit: "share of runs that spent a second round" },
    attempts_cost: { of: (r) => Number(r.attempts_cost) || 0, unit: "attempts spent that did not move the tree, per run" },
    not_shipped: { of: (r) => (r.status === "shipped" ? 0 : 1), unit: "share of runs that ended escalated or aborted" },
  };
  const sized = index.filter((r) => r.slices > 0);
  const W = Math.max(0, Math.min(opts.window > 0 ? opts.window : WINDOW, Math.floor(index.length / 2)));
  const health = { window: W, runs: index.length, metrics: {} };
  const cut = (rows) => (W >= MIN_SIDE ? { earlier: rows.slice(-2 * W, -W), later: rows.slice(-W) } : null);
  const compare = (rows, f) => {
    const win = cut(rows);
    if (!win || win.earlier.length < MIN_SIDE || win.later.length < MIN_SIDE) return { verdict: "too-few-runs", needs: `${MIN_SIDE} runs in each of two windows` };
    const e = win.earlier.map(f); const l = win.later.map(f); const z = welchZ(e, l);
    return { earlier: { runs: e.length, mean: round(mean(e)) }, later: { runs: l.length, mean: round(mean(l)) }, z: Number.isFinite(z) ? round(z, 2) : z > 0 ? "+inf" : "-inf", verdict: z <= -Z_CHANGE ? "improving" : z >= Z_CHANGE ? "worse" : "flat" };
  };
  for (const [k, s] of Object.entries(series)) health.metrics[k] = { unit: s.unit, ...compare(index, s.of) };
  health.metrics.attempts_per_slice = { unit: "attempts spent that did not move the tree, per slice (runs that recorded their size)", ...compare(sized, (r) => (Number(r.attempts_cost) || 0) / r.slices) };
  const byVersion = new Map();
  for (const r of index) { const v = r.plugin_version ?? "unrecorded"; byVersion.set(v, [...(byVersion.get(v) ?? []), r]); }
  health.by_version = [...byVersion].map(([version, rows]) => ({ version, runs: rows.length, lost_round: round(mean(rows.map(lostRound))), attempts_cost: round(mean(rows.map((r) => Number(r.attempts_cost) || 0))) }));

  // ── rules ──
  const perRule = rules.filter((r) => ["active", "probation", "needs-check"].includes(r.meta.status)).map((r) => {
    const s = scorable(r); const mine = effect.filter((e) => e.rule_id === r.meta.id);
    const loaded = index.filter((x) => had.get(x.run_id)?.has(r.meta.id)).length;
    return { id: r.meta.id, status: r.meta.status, targets: r.meta.targets ?? null, scorable: s.ok, ...(s.ok ? {} : { reason: s.reason }), loaded_runs: loaded, failure_came_back_in: new Set(mine.filter((e) => e.recurred).map((e) => e.run_id)).size };
  });
  const unscorable = perRule.filter((r) => !r.scorable);

  // ── coverage and summary ──
  const coverage = {
    runs: index.length, runs_sized: sized.length, runs_with_rules_recorded: index.filter((r) => Array.isArray(r.rules)).length, effect_rows: effect.length,
    rules_in_play: perRule.length, rules_scorable: perRule.length - unscorable.length, rules_unscorable: unscorable.length,
    note: "counters live on this machine; runs made elsewhere are not in them",
  };
  const summary = [];
  const hold = classes.filter((c) => c.verdict === "holding"); const bad = classes.filter((c) => c.verdict === "not-holding");
  summary.push(`${index.length} run(s) read; ${perRule.length - unscorable.length} of ${perRule.length} rule(s) in play can be scored.`);
  if (unscorable.length) summary.push(`${unscorable.length} rule(s) in play cannot be scored (${[...new Set(unscorable.map((r) => r.reason))].join("; ")}): give each a failure class to target, or say its worth by hand.`);
  summary.push(hold.length ? `Consistent with working: ${hold.map((c) => c.class).join(", ")}.` : "No class shows a rule working yet.");
  if (bad.length) summary.push(`Not holding (runs that had the rule had the class as often or more): ${bad.map((c) => c.class).join(", ")} — the case for \`/retro --fix\`.`);
  const few = classes.filter((c) => ["too-few-runs", "no-base-rate"].includes(c.verdict));
  if (few.length) summary.push(`Cannot be told yet: ${few.map((c) => c.class).join(", ")}.`);
  const bare = classes.filter((c) => c.verdict === "no-rule");
  if (bare.length) summary.push(`Failure classes no rule targets: ${bare.map((c) => `${c.class} (${c.runs_with_class}/${c.of_runs})`).join(", ")}.`);
  for (const [k, m] of Object.entries(health.metrics)) if (["improving", "worse"].includes(m.verdict)) summary.push(`${k}: ${m.verdict} (${m.earlier.mean} → ${m.later.mean}).`);

  return { ok: true, coverage, classes, health, rules: perRule, summary };
}
