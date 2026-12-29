#!/usr/bin/env node
// RUN — what a person watching a run, and the run's own checks, ask of it.
//
//   harness.mjs run report --slug <slug>        each step that ran, its cost, and whether it changed anything
//   harness.mjs run feedback --slug <slug>      what the run says about the harness itself, written to one local file
//   harness.mjs run next --slug <slug> [--escalate]   the step the run is on, read off its files; writes nothing
//   harness.mjs run status --slug <slug>        the head of the decision log, the gates crossed, a person's override
//   harness.mjs run checks --slug <slug> --round <n>   the profile's `round_checks` and the plan's slow checks, once a round
//   harness.mjs run checks --slug <slug> --round <n> --read   run nothing: say whether the recorded results still hold
//   harness.mjs run setup  --slug <slug>        the profile's `setup_probe`, once; a failure refuses the run
//   harness.mjs run warm   --slug <slug> [--stop]  serve the app once (`serve_cmd`, ready when `ready_probe` exits 0)
//
// EXIT CODES  0 ok · 1 the probe or the app failed, or no step fits what is on disk · 2 usage
import { readFileSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { spawnSync, spawn } from "node:child_process";
import { runArgs } from "./core/argv.mjs";
import { parseContract } from "./core/contract.mjs";
import { runFixtures, OUTPUT_LIMIT, commandEvidence } from "./core/t0.mjs";
import { roundChecks, onceARound, codeId, roundEvidence, roundRecord } from "./shapeup/state.mjs";
import { report } from "./shapeup/report.mjs";
import { next } from "./shapeup/blueprint.mjs";
import { writeFeedback } from "./shapeup/feedback.mjs";
import { projectProfile, localRoot, gates as gatesLedger, readRunId } from "./shapeup/paths.mjs";

/** A person's note to the run, read by the gate agent at the next gate. */
export const overridePath = (cwd, slug) => join(localRoot(cwd, slug), "override.md");

const jsonl = (p) => { try { return readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

/**
 * Run once each what a round runs once — the profile's `round_checks`, then the plan's slow checks — and record how
 * they came out; a red one is run again, as in a slice check. A red whole-tree check already fails the round, so the
 * slow ones are not paid for. The record names the code it is about, unless the checks themselves changed it.
 */
export function runRoundChecks(cwd, slug, round) {
  const all = onceARound(cwd, slug);
  if (!all.length) return { ok: true, ran: false };
  const wide = roundChecks(cwd, slug);
  const slow = all.filter((c) => !wide.includes(c));
  const code = codeId(cwd);
  const first = runFixtures(wide, cwd).results;
  const skipped = first.every((r) => r.pass) ? [] : slow;
  const results = [...first, ...(skipped.length ? [] : runFixtures(slow, cwd).results)];
  const record = { run_id: readRunId(cwd, slug), round, results: results.map(commandEvidence), pass: results.every((r) => r.pass),
    code: code && code === codeId(cwd) ? code : null, ...(skipped.length ? { not_run: skipped } : {}) };
  record.at = new Date().toISOString();
  const file = roundRecord(cwd, slug, round);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  return { ok: record.pass, ran: true, ...record };
}

const profile = (cwd, slug) => { try { return parseContract(readFileSync(projectProfile(cwd, slug), "utf8"), { tables: {} }); } catch { return {}; } };
const sh = (cmd, cwd) => spawnSync(cmd, { shell: true, cwd, encoding: "utf8", timeout: 120000, maxBuffer: OUTPUT_LIMIT });

/** Run the profile's `setup_probe`. No probe is a pass: nothing was promised. */
export function setupProbe(cwd, slug) {
  const cmd = profile(cwd, slug).setup_probe;
  if (!cmd) return { ok: true, ran: false };
  const r = sh(String(cmd), cwd);
  return { ok: r.status === 0, ran: true, cmd, ...(r.status === 0 ? {} : { stderr: String(r.stderr).slice(-400) }) };
}

/** Start the app once (`serve_cmd`) and wait for `ready_probe`; `stop` ends it. Both write `warm.json` in the run. A second start while it is up reuses it. */
export function warm(cwd, slug, action, { waitMs = 30000 } = {}) {
  const file = join(localRoot(cwd, slug), "warm.json");
  if (action === "stop") {
    try { const w = JSON.parse(readFileSync(file, "utf8")); try { process.kill(-w.pid); } catch { /* already gone */ } } catch { /* never started */ }
    rmSync(file, { force: true });
    return { ok: true, stopped: true };
  }
  const p = profile(cwd, slug);
  if (!p.serve_cmd) return { ok: true, ran: false };
  // Already serving (a step that warms after another did): a second copy would fight the first for its ports.
  try {
    const w = JSON.parse(readFileSync(file, "utf8"));
    process.kill(w.pid, 0);
    if (w.cmd === p.serve_cmd && (!p.ready_probe || sh(String(p.ready_probe), cwd).status === 0)) return { ok: true, ran: false, already: true, pid: w.pid };
  } catch { /* nothing live to reuse: serve it */ }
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
  usage: "harness.mjs run <next|report|feedback|status|checks|setup|warm> --slug <slug> [--escalate] [--round <n>] [--read] [--stop] [--cwd <dir>]",
  _: { arity: 1, max: 1, name: "next | report | feedback | status | checks | setup | warm" },
  round: { type: "int", min: 1 },
  cwd: { type: "path" }, slug: { type: "str", required: true }, stop: { type: "flag" }, read: { type: "flag" }, escalate: { type: "flag" },
};

const out = (obj, code = 0) => { console.log(JSON.stringify(obj, null, 2)); process.exit(code); };

export function cli(rawArgv) {
  const args = runArgs(ARGV_SPEC, rawArgv);
  const cwd = args.cwd || process.cwd();
  const verb = args._[0];
  const slug = args.slug;
  if (verb === "checks" && args.read) {
    const { holds, reason, record } = roundEvidence(cwd, slug, args.round ?? 1);
    out({ ok: holds, reason, results: holds ? record.results : [] }, holds ? 0 : 1);
  }
  if (verb === "checks") { const r = runRoundChecks(cwd, slug, args.round ?? 1); out(r, r.ok ? 0 : 1); }
  if (verb === "setup") { const r = setupProbe(cwd, slug); out(r, r.ok ? 0 : 1); }
  if (verb === "warm") { const r = warm(cwd, slug, args.stop ? "stop" : "start"); out(r, r.ok ? 0 : 1); }
  if (verb === "next") { const r = next(cwd, slug, { escalate: !!args.escalate }); out(r, r.step ? 0 : 1); }
  if (verb === "report") out(report(cwd, slug));
  if (verb === "feedback") { const r = writeFeedback(cwd, slug); out(r ?? { ok: false, reason: `no run of ${slug} to read` }, r ? 0 : 1); }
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
