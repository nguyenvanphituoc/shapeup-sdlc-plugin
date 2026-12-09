#!/usr/bin/env node
// LEAN — the default run: plan → do → check → act, with every other step an escalation a measured signal asks for.
//
// A run's plan is ONE file, `shapeup/<slug>/plan.md`, written as a scope contract (so T0 and the write fence read it
// unchanged) plus a `## Requirements` table: one row per REQ, each with a runnable check. This verb reads that file
// and the run's own ledgers and does three things, none of which a model can talk its way past:
//
//   check    the plan is well formed: files named, every REQ carries a check, fixtures declared.
//   signals  which heavier steps this run has earned — computed from the plan, the diff and the trial ledger.
//   report   the table a ship report carries: each step that ran, its cost, and whether it changed anything.
//   setup    run the profile's `setup_probe` once; a failure is a preflight refusal, not something an executor finds.
//   warm     start | stop: serve the app once per round (`serve_cmd`, ready when `ready_probe` exits 0).
//   status   the head of the decision log and the person's override, for whoever watches the run.
//   gate     answer a gate mechanically (source `mechanical`) when its evidence is on disk and no signal asks for
//            the gate agent; otherwise exit 4 and say so. The answer still passes the resolver's evidence rules.
//
// EXIT CODES  0 ok · 1 `check` found problems · 2 usage · 4 the gate needs the gate agent (or the resolver refused)

import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync, spawn } from "node:child_process";
import { writeFileSync, rmSync } from "node:fs";
import { runArgs } from "./core/argv.mjs";
import { parseContract } from "./core/contract.mjs";
import { readTrials } from "./core/t0.mjs";
import { projectProfile, dispatchReceipts, sharedRoot, localRoot, gates as gatesLedger, runArgsPath, readRunId, trials as trialsPath, resultsDir } from "./shapeup/paths.mjs";
import * as gates from "./shapeup/gates.mjs";

// Provisional thresholds: they stand until a measured baseline moves them.
export const MAX_FILES = 8;
export const MAX_USE_CASES = 3;
export const RISK = /auth|login|session|token|password|secret|pay|billing|charge|money|migrat|delete|remove|destroy|lock|queue|concurren|user/i;
const LAYERS = [/\b(ui|view|component|page|screen|web|client)s?\b/i, /\b(api|route|controller|server|handler)s?\b/i, /\b(db|model|schema|migration|repo|store)s?\b/i];

// The signal that, when present, hands a gate to the gate agent.
export const GATE_SIGNAL = { L1a: "orient", "L1a.5": "spec", L1b: "scopes", QA: "qa", H: "cutlist", "COACH-1": "retro" };
const MECHANICAL = new Set(["L1a", "L1a.5", "L1b", "L2", "L3", "QA", "H", "L4", "COACH-1"]);

const SPEC = { tables: { requirements: "Requirements" }, signatures: { requirements: ["req", "check"] } };
const NO_CHECK = /^\s*(—|-|tbd|none|n\/a)?\s*$/i;
const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const list = (v) => (Array.isArray(v) ? v : []);

const DEFAULT = { L1a: "proceed", "L1a.5": "proceed", L1b: "proceed", L2: "proceed", L3: "loop", QA: "skip", H: "accept-cut-list", L4: "ship", "COACH-1": "skip" };
const jsonl = (p) => { try { return readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

/**
 * One row per step the run took, and whether it changed anything — read off the ledgers, never remembered.
 * A gate changed the run when something other than the kernel answered it AND the answer differs from the default;
 * T0 changed it when it reverted an attempt; the evaluator when it failed a round; a dispatch carries its minutes and tokens.
 */
export function report(cwd, slug) {
  const runId = readRunId(cwd, slug);
  const mine = (r) => !runId || !r.run_id || r.run_id === runId;
  const rows = [];
  for (const g of jsonl(gatesLedger(cwd, slug)).filter(mine)) {
    const usual = g.gate === "L3" ? ["pass", "loop"].includes(g.decision) : g.decision === DEFAULT[g.gate];
    const changed = DEFAULT[g.gate] && String(g.source).startsWith("agent") && !usual ? "yes" : "no";
    rows.push({ step: `gate ${g.gate}${g.round && ["L2", "L3"].includes(g.gate) ? ` r${g.round}` : ""}`, by: g.source, minutes: null, tokens: null, changed, evidence: `gates.jsonl: ${g.decision}` });
  }
  const t = jsonl(trialsPath(cwd, slug)).filter(mine);
  if (t.length) rows.push({ step: "T0 witness", by: "kernel", minutes: +(t.reduce((n, r) => n + (r.duration_ms ?? 0), 0) / 60000).toFixed(1), tokens: 0,
    changed: t.some((r) => r.status === "reverted") ? "yes" : "no", evidence: `trials.jsonl: ${t.length} attempt(s), ${t.filter((r) => r.status === "reverted").length} reverted${t.some((r) => r.flaky) ? ", flaky fixture" : ""}` });
  const stops = jsonl(dispatchReceipts(cwd, slug)).filter(mine).filter((r) => r.usage && (r.usage.duration_ms || r.usage.tokens_total));
  for (const r of stops) rows.push({ step: `dispatch ${r.order_id}`, by: r.skill_invoked ?? r.worker_declared ?? "worker", minutes: r.usage.duration_ms ? +(r.usage.duration_ms / 60000).toFixed(1) : null, tokens: r.usage.tokens_total ?? null,
    changed: /evaluat/.test(String(r.order_id)) && jsonl(gatesLedger(cwd, slug)).some((g) => g.gate === "L3" && g.verdict === "fail") ? "yes" : "no", evidence: "receipts/dispatch.jsonl" });
  const md = ["| step | by | minutes | tokens | changed anything | evidence |", "|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.step} | ${r.by} | ${r.minutes ?? "—"} | ${r.tokens ?? "—"} | ${r.changed} | ${r.evidence} |`)].join("\n");
  return { rows, markdown: md };
}

const profile = (cwd, slug) => { try { return parseContract(readFileSync(projectProfile(cwd, slug), "utf8"), { tables: {} }); } catch { return {}; } };
const sh = (cmd, cwd) => spawnSync(cmd, { shell: true, cwd, encoding: "utf8", timeout: 120000 });

/** Run the profile's `setup_probe`. No probe is a pass: nothing was promised. */
export function setupProbe(cwd, slug) {
  const cmd = profile(cwd, slug).setup_probe;
  if (!cmd) return { ok: true, ran: false };
  const r = sh(String(cmd), cwd);
  return { ok: r.status === 0, ran: true, cmd, ...(r.status === 0 ? {} : { stderr: String(r.stderr).slice(-400) }) };
}

/** Start the app once (`serve_cmd`) and wait for `ready_probe`; `stop` ends it. Both write `warm.json` in the run. */
export function warm(cwd, slug, action, { waitMs = 30000 } = {}) {
  const file = join(localRoot(cwd, slug), "warm.json");
  if (action === "stop") {
    try { const w = JSON.parse(readFileSync(file, "utf8")); try { process.kill(-w.pid); } catch { /* already gone */ } } catch { /* never started */ }
    rmSync(file, { force: true });
    return { ok: true, stopped: true };
  }
  const p = profile(cwd, slug);
  if (!p.serve_cmd) return { ok: true, ran: false };
  const child = spawn(String(p.serve_cmd), { shell: true, cwd, detached: true, stdio: "ignore" });
  child.unref();
  writeFileSync(file, JSON.stringify({ pid: child.pid, cmd: p.serve_cmd, at: new Date().toISOString() }));
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    if (!p.ready_probe || sh(String(p.ready_probe), cwd).status === 0) return { ok: true, ran: true, pid: child.pid };
    spawnSync("node", ["-e", "setTimeout(()=>{},500)"]);
  }
  warm(cwd, slug, "stop");
  return { ok: false, ran: true, reason: `ready_probe never exited 0 within ${waitMs} ms` };
}

/** A person's note to the run, read by the gate agent at the next gate. */
export const overridePath = (cwd, slug) => join(localRoot(cwd, slug), "override.md");
export const planPath = (cwd, slug) => join(sharedRoot(cwd, slug), "plan.md");

/** The parsed plan, or null when there is none. */
export function readPlan(cwd, slug) {
  try { return parseContract(readFileSync(planPath(cwd, slug), "utf8"), SPEC); } catch { return null; }
}

/** What is wrong with a plan, as sentences; [] when it is well formed. */
export function planProblems(plan) {
  if (!plan) return ["there is no plan.md"];
  const out = [];
  if (!list(plan.allowed_file_substrate).length) out.push("the plan names no file it will touch (allowed_file_substrate)");
  if (!list(plan.e2e_verification_fixtures).length) out.push("the plan declares no fixture T0 can run (e2e_verification_fixtures)");
  const reqs = list(plan.requirements);
  if (!reqs.length) out.push("the plan has no requirement rows");
  for (const r of reqs) {
    if (!/^REQ-[\w.-]+$/.test(String(r.req ?? "").trim())) out.push(`a requirement row's first cell must be only its id (REQ-<n>); put the clause in a list below the table`);
    else if (NO_CHECK.test(String(r.check ?? ""))) out.push(`${r.req} has no runnable check`);
  }
  return out;
}

const diffNames = (cwd) => {
  const r = spawnSync("git", ["diff", "--name-only", "HEAD"], { cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout.split("\n").filter(Boolean) : [];
};

/** Every signal the run has earned, each with the evidence that earned it. */
export function signals(cwd, slug, { full = false } = {}) {
  const plan = readPlan(cwd, slug) ?? {};
  const declared = list(plan.allowed_file_substrate);
  const wild = declared.filter((f) => /[*?{]/.test(f));
  const out = [];
  const add = (signal, why) => out.push({ signal, why });
  if (full || readJson(runArgsPath(cwd, slug))?.full) add("full", "launched with --full");
  // A glob hides how many files the work touches, so the count is taken from what the work actually changed too.
  const touched = diffNames(cwd).filter((f) => !/^\.?shapeup\//.test(f) && f !== "package.json");
  const files = [...new Set([...declared.filter((f) => !wild.includes(f)), ...touched])];
  if (!declared.length) add("orient", "the plan names no file it will touch");
  if (wild.length && !touched.length) add("orient", `the plan names ${wild.length} glob(s), not files: ${wild.slice(0, 2).join(", ")}`);
  if (list(plan.unresolved_risks).length) add("orient", `${list(plan.unresolved_risks).length} unresolved risk(s) in the plan`);
  const ucs = list(plan.use_cases).length;
  const layers = LAYERS.filter((re) => files.some((f) => re.test(f))).length;
  if (files.length > MAX_FILES) add("spec", `${files.length} files > ${MAX_FILES}`);
  if (ucs > MAX_USE_CASES) add("spec", `${ucs} use cases > ${MAX_USE_CASES}`);
  if (layers >= 3) add("spec", "UI, API and data layers all touched");
  if (plan.parallel === true) add("scopes", "the plan asks for parallel scopes");
  const risky = [...files, ...diffNames(cwd)].filter((f) => RISK.test(f));
  if (risky.length) add("qa", `risky paths: ${[...new Set(risky)].slice(0, 3).join(", ")}`);
  const rows = readTrials(trialsPath(cwd, slug)).filter((t) => !t.run_id || t.run_id === readRunId(cwd, slug));
  const budget = readJson(runArgsPath(cwd, slug))?.budgets?.attemptBudget ?? 3;
  if (rows.length && rows.length >= budget && !green(rows.at(-1))) add("cutlist", `${rows.length} attempts, still red`);
  if (planProblems(plan).some((p) => /runnable check/.test(p))) add("cutlist", "a requirement cannot be proven");
  if (rows.some((t) => t.status === "reverted" || t.status === "crash" || t.attempt > 1)) add("retro", "an attempt was spent or reverted");
  return out;
}

/** A T0 trial row is green when every fixture passed and the probe, if any, did. */
export function green(row) {
  const s = row?.score;
  return Boolean(s && s.fixtures_total > 0 && s.fixtures_passed === s.fixtures_total && s.db_probe !== 0);
}

export const ARGV_SPEC = {
  usage: "harness.mjs lean <check|signals|status|report|setup|warm|gate> --slug <slug> [--gate <id|stop>] [--round <n>] [--verdict <v>] [--full] [--cwd <dir>]",
  _: { arity: 1, max: 1, name: "check | signals | gate" },
  cwd: { type: "path" }, slug: { type: "str", required: true }, gate: { type: "str" },
  round: { type: "int", min: 1 }, verdict: { type: "str" }, full: { type: "flag" },
};

const out = (obj, code = 0) => { console.log(JSON.stringify(obj, null, 2)); process.exit(code); };

/** The mechanical answer for one gate, or `{needs}` when only the gate agent may give it. */
export function mechanicalAnswer(cwd, slug, gate, { round = 1, verdict = null, full = false } = {}) {
  if (!MECHANICAL.has(gate)) return { needs: `GATE ${gate} has no mechanical answer` };
  const sig = signals(cwd, slug, { full });
  const asked = sig.filter((s) => s.signal === "full" || s.signal === GATE_SIGNAL[gate] || (gate === "L1b" && s.signal === "spec"));
  if (asked.length) return { needs: `a signal asks for the gate agent: ${asked.map((s) => `${s.signal} (${s.why})`).join("; ")}` };
  const plan = readPlan(cwd, slug);
  const trial = readTrials(trialsPath(cwd, slug)).filter((t) => t.round === round || t.round === undefined).at(-1);
  switch (gate) {
    case "L1a": case "L1a.5": case "L1b": {
      const p = planProblems(plan);
      return p.length ? { needs: p.join("; ") } : { decision: "proceed", note: "plan well formed, no signal" };
    }
    case "L2": return green(trial) ? { decision: "proceed", note: "T0 green on the last kept attempt" } : { needs: "T0 is not green" };
    case "L3": {
      if (!verdict) return { needs: "L3 needs --verdict" };
      if (!existsSync(join(resultsDir(cwd, slug), `evaluate-r${round}.json`))) return { needs: `no results/evaluate-r${round}.json` };
      const v = String(verdict).toLowerCase();
      return { decision: v === "pass" ? "pass" : "loop", verdict: v, note: `evaluator verdict ${verdict}` };
    }
    case "QA": return { decision: "skip", note: "no signal asked for a hunt" };
    case "H": return { decision: "accept-cut-list", note: "nothing is out of attempts" };
    case "L4": return { decision: "ship", note: "census, QA record and models cleared the resolver" };
    case "COACH-1": return { decision: "skip", note: "no attempt was spent" };
  }
  return { needs: "unreachable" };
}

export function cli(rawArgv) {
  const args = runArgs(ARGV_SPEC, rawArgv);
  const cwd = args.cwd || process.cwd();
  const verb = args._[0];
  const slug = args.slug;
  if (verb === "check") {
    const problems = planProblems(readPlan(cwd, slug));
    out({ ok: !problems.length, problems }, problems.length ? 1 : 0);
  }
  if (verb === "status") {
    const log = (() => { try { return readFileSync(join(localRoot(cwd, slug), "decision-log.md"), "utf8").split("\n").slice(0, 40).join("\n"); } catch { return null; } })();
    const override = (() => { try { return readFileSync(overridePath(cwd, slug), "utf8"); } catch { return null; } })();
    out({ decision_log_head: log, override, gates: (() => { try { return readFileSync(gatesLedger(cwd, slug), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).map((r) => `${r.gate} ${r.decision} (${r.source})`); } catch { return []; } })() });
  }
  if (verb === "setup") { const r = setupProbe(cwd, slug); out(r, r.ok ? 0 : 1); }
  if (verb === "warm") { const r = warm(cwd, slug, args.gate === "stop" ? "stop" : "start"); out(r, r.ok ? 0 : 1); }
  if (verb === "report") out(report(cwd, slug));
  if (verb === "signals") out({ signals: signals(cwd, slug, { full: args.full }), thresholds: { MAX_FILES, MAX_USE_CASES } });
  if (verb !== "gate" || !args.gate) { console.error(ARGV_SPEC.usage); process.exit(2); }
  const round = args.round ?? 1;
  const a = mechanicalAnswer(cwd, slug, args.gate, { round, verdict: args.verdict, full: args.full });
  if (a.needs) out({ gate: args.gate, status: "needs-gate-agent", reason: a.needs }, 4);
  const r = gates.narrowToEvidence(gates.resolve(args.gate, a.decision, "mechanical", a.note), cwd, slug);
  if (r.status !== "ok") out({ ...r, status: r.status === "ask" ? "needs-gate-agent" : r.status }, 4);
  gates.appendGateLedger(cwd, slug, {
    at: new Date().toISOString(), run_id: readRunId(cwd, slug), gate: r.gate, status: r.status, decision: r.decision,
    source: "mechanical", note: gates.gateNote(r, a.verdict ?? null), round, ...(a.verdict ? { verdict: a.verdict } : {}),
    ...(r.models ? { models: { asked: r.models.asked, ran: r.models.ran, unreported: r.models.unreported, unattested: r.models.unattested, mismatch: r.models.mismatch } } : {}),
  });
  out({ ...r, ok: true });
}
