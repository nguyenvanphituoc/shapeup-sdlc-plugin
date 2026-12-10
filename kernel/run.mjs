#!/usr/bin/env node
// RUN — what a person watching a run, and the run's own checks, ask of it.
//
//   harness.mjs run report --slug <slug>        each step that ran, its cost, and whether it changed anything
//   harness.mjs run status --slug <slug>        the head of the decision log, the gates crossed, a person's override
//   harness.mjs run setup  --slug <slug>        the profile's `setup_probe`, once; a failure refuses the run
//   harness.mjs run warm   --slug <slug> [--stop]  serve the app once (`serve_cmd`, ready when `ready_probe` exits 0)
//
// EXIT CODES  0 ok · 1 the probe or the app failed · 2 usage
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { spawnSync, spawn } from "node:child_process";
import { runArgs } from "./core/argv.mjs";
import { parseContract } from "./core/contract.mjs";
import { projectProfile, dispatchReceipts, localRoot, gates as gatesLedger, readRunId, trials as trialsPath, resultsDir } from "./shapeup/paths.mjs";

const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

/** A person's note to the run, read by the gate agent at the next gate. */
export const overridePath = (cwd, slug) => join(localRoot(cwd, slug), "override.md");

const DEFAULT = { L1: "proceed", L2: "proceed", L3: "loop", QA: "skip", H: "accept-cut-list", L4: "ship", "COACH-1": "skip" };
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
  const failed = jsonl(gatesLedger(cwd, slug)).some((g) => g.gate === "L3" && g.verdict === "fail");
  // What a dispatch changed depends on what it was for: a build changed the tree when an attempt was kept, a judge
  // changed the run when it failed a round, a hunt when it filed something.
  const changedBy = (r) => {
    const worker = r.skill_invoked ?? r.worker_declared;
    if (worker === "task-executor") return t.some((x) => x.status === "kept" || x.status === "rebased");
    if (worker === "spec-evaluator") return failed;
    if (worker === "qa-edge-hunter") return Boolean(readJson(join(resultsDir(cwd, slug), "hunt.json"))?.discoveries?.length);
    return false;
  };
  for (const r of stops) rows.push({ step: `dispatch ${r.order_id}`, by: r.skill_invoked ?? r.worker_declared ?? "worker", minutes: r.usage.duration_ms ? +(r.usage.duration_ms / 60000).toFixed(1) : null, tokens: r.usage.tokens_total ?? null,
    changed: changedBy(r) ? "yes" : "no", evidence: "receipts/dispatch.jsonl" });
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

export const ARGV_SPEC = {
  usage: "harness.mjs run <report|status|setup|warm> --slug <slug> [--stop] [--cwd <dir>]",
  _: { arity: 1, max: 1, name: "report | status | setup | warm" },
  cwd: { type: "path" }, slug: { type: "str", required: true }, stop: { type: "flag" },
};

const out = (obj, code = 0) => { console.log(JSON.stringify(obj, null, 2)); process.exit(code); };

export function cli(rawArgv) {
  const args = runArgs(ARGV_SPEC, rawArgv);
  const cwd = args.cwd || process.cwd();
  const verb = args._[0];
  const slug = args.slug;
  if (verb === "setup") { const r = setupProbe(cwd, slug); out(r, r.ok ? 0 : 1); }
  if (verb === "warm") { const r = warm(cwd, slug, args.stop ? "stop" : "start"); out(r, r.ok ? 0 : 1); }
  if (verb === "report") out(report(cwd, slug));
  if (verb === "status") {
    const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return null; } };
    out({
      decision_log_head: read(join(localRoot(cwd, slug), "decision-log.md"))?.split("\n").slice(0, 40).join("\n") ?? null,
      override: read(overridePath(cwd, slug)),
      gates: jsonl(gatesLedger(cwd, slug)).map((r) => `${r.gate} ${r.decision} (${r.source})`),
    });
  }
  console.error(ARGV_SPEC.usage);
  process.exit(2);
}
