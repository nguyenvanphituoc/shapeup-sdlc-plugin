#!/usr/bin/env node
// RUN — what a person watching a run, and the run's own checks, ask of it.
//
//   harness.mjs run report --slug <slug>        each step that ran, its cost, and whether it changed anything
//   harness.mjs run feedback --slug <slug>      what the run says about the harness itself, written to one local file
//   harness.mjs run next --slug <slug> [--escalate]   the step the run is on, read off its files; writes nothing
//   harness.mjs run status --slug <slug>        the head of the decision log, the gates crossed, a person's override
//   harness.mjs run checks --slug <slug> --round <n>   whole-tree checks first, then warm + seed + slow checks once a round
//   harness.mjs run checks --slug <slug> --round <n> --read   run nothing: say whether the recorded results still hold
//   harness.mjs run setup  --slug <slug>        validate profile, run `setup_probe` and default seed once; failure refuses the run
//   harness.mjs run seed   --slug <slug> [--profile <name>] [--fast]  reset/seed data safely and log to seed-log.jsonl
//   harness.mjs run warm   --slug <slug> [--surface <name>] [--stop]  start/reuse surface (`serve_cmd` or `## Surfaces`); `--stop` tears down cleanly
//
// EXIT CODES  0 ok · 1 the probe, seed or app failed, or no step fits what is on disk · 2 usage
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync, copyFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname, resolve } from "node:path";
import { spawnSync, spawn } from "node:child_process";
import { runArgs } from "./core/argv.mjs";
import { appendLedger } from "./core/ledger.mjs";
import { runFixtures, OUTPUT_LIMIT, commandEvidence } from "./core/t0.mjs";
import { roundChecks, planSlowChecks, onceARound, codeId, roundEvidence, roundRecord } from "./shapeup/state.mjs";
import { report } from "./shapeup/report.mjs";
import { next } from "./shapeup/blueprint.mjs";
import { writeFeedback } from "./shapeup/feedback.mjs";
import { projectProfile, localRoot, gates as gatesLedger, readRunId, seedLog, seedManifest } from "./shapeup/paths.mjs";
import { readProfile, profileSurfaces, profileSeeds, profileProblems } from "./shapeup/profile.mjs";

/** A person's note to the run, read by the gate agent at the next gate. */
export const overridePath = (cwd, slug) => join(localRoot(cwd, slug), "override.md");

const jsonl = (p) => { try { return readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const sh = (cmd, cwd) => spawnSync(cmd, { shell: true, cwd, encoding: "utf8", timeout: 120000, maxBuffer: OUTPUT_LIMIT });
const sha256File = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");

const PROD_ENV_KEYS = ["NODE_ENV", "ENVIRONMENT", "APP_ENV", "RAILS_ENV"];
const isProductionEnv = (env = process.env) => env.SHAPEUP_ALLOW_SEED === "0"
  || PROD_ENV_KEYS.some((k) => /^(prod|production)$/i.test(String(env[k] ?? "").trim()));

/**
 * Run a declared seed profile safely, copy its baseline manifest (when present) and record the
 * execution in `.shapeup/<slug>/seed-log.jsonl`. Uses `fast_command` when `fast` is true and set.
 */
export function runSeed(cwd, slug, { profile: seedName = "default", fast = false, env = process.env } = {}) {
  const p = readProfile(cwd, slug);
  const seeds = profileSeeds(p);
  if (!seeds.length) return { ok: true, ran: false };
  if (isProductionEnv(env)) {
    return { ok: false, ran: false, reason: "refused to run seed in a production environment (NODE_ENV/ENVIRONMENT is production or SHAPEUP_ALLOW_SEED=0)" };
  }
  const chosen = seeds.find((s) => s.profile === seedName) ?? (seedName === "default" ? seeds[0] : null);
  if (!chosen) return { ok: false, ran: false, reason: `seed profile "${seedName}" is not declared in project-profile.md (${seeds.map((s) => s.profile).join(", ")})` };
  const useFast = Boolean(fast && chosen.fast_command);
  const cmd = useFast ? chosen.fast_command : chosen.command;
  const r = sh(cmd, cwd);
  const ok = r.status === 0;
  let manifestSha = null;
  if (ok && chosen.manifest) {
    const src = resolve(cwd, chosen.manifest);
    if (existsSync(src)) {
      const dst = seedManifest(cwd, slug);
      mkdirSync(dirname(dst), { recursive: true });
      copyFileSync(src, dst);
      manifestSha = sha256File(dst);
    }
  }
  const row = {
    schema_version: 1, run_id: readRunId(cwd, slug), at: new Date().toISOString(),
    profile: chosen.profile, mode: useFast ? "fast" : "full", cmd, exit_code: r.status ?? 1, ok,
    ...(manifestSha ? { manifest_sha256: manifestSha } : {}),
  };
  try { appendLedger(seedLog(cwd, slug), row); } catch { /* best-effort */ }
  return {
    ok, ran: true, profile: chosen.profile, mode: row.mode, cmd,
    ...(manifestSha ? { manifest_sha256: manifestSha } : {}),
    ...(ok ? {} : { stderr: String(r.stderr || r.stdout || "").slice(-400) }),
  };
}

/**
 * Run once each what a round runs once — whole-tree checks first, then (if green and slow checks exist)
 * warm the declared surface, seed once per distinct seed group (using fast reset after the first), and
 * run the plan's slow checks. A red whole-tree check stops before warming or running slow checks.
 */
export function runRoundChecks(cwd, slug, round) {
  const all = onceARound(cwd, slug);
  if (!all.length) return { ok: true, ran: false };
  const wide = roundChecks(cwd, slug);
  const slowMeta = planSlowChecks(cwd, slug).filter((c) => !wide.includes(c.cmd));
  const slow = slowMeta.map((c) => c.cmd);
  const code = codeId(cwd);
  const first = runFixtures(wide, cwd).results;
  const skipped = first.every((r) => r.pass) ? [] : slow;
  let slowResults = [];
  if (!skipped.length && slowMeta.length) {
    // Phase 2 (single command, no extra blueprint step): ensure declared surface is warm before slow checks run.
    const p = readProfile(cwd, slug);
    const hasWarmTarget = Boolean(p.serve_cmd || profileSurfaces(p).some((s) => s.start));
    if (hasWarmTarget) {
      const w = warm(cwd, slug, "start");
      if (!w.ok) {
        slowResults = [{ cmd: p.serve_cmd || "warm", pass: false, exit_code: 1, stdout_tail: "", stderr_tail: w.reason || "failed to warm surface" }];
      }
    }
    if (!slowResults.length) {
      // Group slow checks by seed profile so each seed runs once per group instead of per check.
      const seedsDeclared = profileSeeds(p).length > 0;
      const groups = new Map();
      for (const c of slowMeta) {
        const key = /^none$/i.test(c.seed ?? "") ? "__none__" : (c.seed || (seedsDeclared ? "default" : "__none__"));
        (groups.get(key) ?? groups.set(key, []).get(key)).push(c.cmd);
      }
      let seededOnce = false;
      for (const [seedKey, cmds] of groups) {
        if (seedKey !== "__none__" && seedsDeclared) {
          const s = runSeed(cwd, slug, { profile: seedKey, fast: seededOnce });
          if (!s.ok) {
            slowResults.push({ cmd: s.cmd || `seed:${seedKey}`, pass: false, exit_code: 1, stdout_tail: "", stderr_tail: s.stderr || s.reason || "seed failed" });
            break;
          }
          seededOnce = true;
        }
        slowResults.push(...runFixtures(cmds, cwd).results);
      }
    }
  }
  const results = [...first, ...slowResults];
  const record = { run_id: readRunId(cwd, slug), round, results: results.map(commandEvidence), pass: results.every((r) => r.pass),
    code: code && code === codeId(cwd) ? code : null, ...(skipped.length ? { not_run: skipped } : {}) };
  record.at = new Date().toISOString();
  const file = roundRecord(cwd, slug, round);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  return { ok: record.pass, ran: true, ...record };
}

/** Validate profile tables, run `setup_probe` (if declared) and verify default seed once (if declared). */
export function setupProbe(cwd, slug) {
  let md = null;
  try { md = readFileSync(projectProfile(cwd, slug), "utf8"); } catch { /* absent profile: nothing promised */ }
  if (md !== null) {
    const problems = profileProblems(md);
    if (problems.length) return { ok: false, ran: true, problems, reason: problems.map((p) => p.detail).join("; ") };
  }
  const p = readProfile(cwd, slug);
  const cmd = p.setup_probe;
  let ran = false;
  if (cmd) {
    ran = true;
    const r = sh(String(cmd), cwd);
    if (r.status !== 0) return { ok: false, ran: true, cmd, stderr: String(r.stderr).slice(-400) };
  }
  if (profileSeeds(p).length) {
    const s = runSeed(cwd, slug, { profile: "default", fast: false });
    ran = true;
    if (!s.ok) return { ok: false, ran: true, cmd: s.cmd, reason: s.reason || `default seed failed`, stderr: s.stderr };
  }
  return { ok: true, ran, ...(cmd ? { cmd } : {}) };
}

/** Resolve which surface/serve targets `warm` manages. */
function warmTargets(p, surfaceName) {
  const fromTable = profileSurfaces(p).filter((s) => s.start && (!surfaceName || s.surface === surfaceName));
  if (fromTable.length) {
    // Deduplicate identical start commands (e.g. browser and container sharing `docker compose up -d`).
    const seen = new Set();
    return fromTable.filter((s) => { if (seen.has(s.start)) return false; seen.add(s.start); return true; })
      .map((s) => ({ surface: s.surface, start: s.start, ready: s.ready || null, stop: s.stop || null }));
  }
  if (!surfaceName && p.serve_cmd) {
    return [{ surface: "default", start: String(p.serve_cmd), ready: p.ready_probe ? String(p.ready_probe) : null, stop: null }];
  }
  return [];
}

const killGroup = (pid) => { if (!pid) return; try { process.kill(-pid); } catch { try { process.kill(pid); } catch { /* already gone */ } } };

/**
 * Start declared surface(s) once (`serve_cmd` or `## Surfaces`) and wait for `ready_probe` / `ready`;
 * `stop` runs every explicit `stop` command (e.g. `docker compose down`) and terminates background process groups.
 * A second start while already live and ready reuses it.
 */
export function warm(cwd, slug, action, { waitMs = 30000, surface = null } = {}) {
  const file = join(localRoot(cwd, slug), "warm.json");
  if (action === "stop") {
    try {
      const w = JSON.parse(readFileSync(file, "utf8"));
      const entries = Array.isArray(w.surfaces) ? w.surfaces : [w];
      const ranStop = new Set();
      for (const e of entries) {
        if (e.stop && !ranStop.has(e.stop)) { ranStop.add(e.stop); try { sh(String(e.stop), cwd); } catch { /* best-effort */ } }
        killGroup(e.pid);
      }
    } catch { /* never started */ }
    rmSync(file, { force: true });
    return { ok: true, stopped: true };
  }
  const p = readProfile(cwd, slug);
  const targets = warmTargets(p, surface);
  if (!targets.length) return { ok: true, ran: false };

  // Reuse already-warm target(s) when still live and passing readiness.
  let existing = null;
  try { existing = JSON.parse(readFileSync(file, "utf8")); } catch { /* none */ }
  if (existing) {
    const prev = Array.isArray(existing.surfaces) ? existing.surfaces : [existing];
    const allLive = targets.every((t) => {
      const match = prev.find((e) => e.cmd === t.start);
      if (!match) return false;
      if (t.ready) return sh(t.ready, cwd).status === 0;
      try { process.kill(match.pid, 0); return true; } catch { return false; }
    });
    if (allLive) return { ok: true, ran: false, already: true, pid: prev[0]?.pid };
  }

  mkdirSync(dirname(file), { recursive: true });
  const started = [];
  for (const t of targets) {
    const child = spawn(t.start, { shell: true, cwd, detached: true, stdio: "ignore" });
    child.unref();
    started.push({ surface: t.surface, pid: child.pid, cmd: t.start, ...(t.stop ? { stop: t.stop } : {}), at: new Date().toISOString() });
    writeFileSync(file, JSON.stringify({ pid: started[0].pid, cmd: started[0].cmd, at: started[0].at, surfaces: started }));
    const until = Date.now() + waitMs;
    let ready = !t.ready;
    while (!ready && Date.now() < until) {
      if (sh(t.ready, cwd).status === 0) { ready = true; break; }
      spawnSync("node", ["-e", "setTimeout(()=>{},500)"]);
    }
    if (!ready) {
      warm(cwd, slug, "stop");
      return { ok: false, ran: true, reason: `ready_probe never exited 0 within ${waitMs} ms (${t.surface})` };
    }
  }
  return { ok: true, ran: true, pid: started[0].pid, surfaces: started.map((s) => s.surface) };
}

export const ARGV_SPEC = {
  usage: "harness.mjs run <next|report|feedback|status|checks|setup|seed|warm> --slug <slug> [--escalate] [--round <n>] [--read] [--stop] [--profile <name>] [--fast] [--surface <name>] [--cwd <dir>]",
  _: { arity: 1, max: 1, name: "next | report | feedback | status | checks | setup | seed | warm" },
  round: { type: "int", min: 1 },
  cwd: { type: "path" }, slug: { type: "str", required: true }, stop: { type: "flag" }, read: { type: "flag" }, escalate: { type: "flag" },
  profile: { type: "str" }, fast: { type: "flag" }, surface: { type: "str" },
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
  if (verb === "seed") { const r = runSeed(cwd, slug, { profile: args.profile || "default", fast: !!args.fast }); out(r, r.ok ? 0 : 1); }
  if (verb === "warm") { const r = warm(cwd, slug, args.stop ? "stop" : "start", { surface: args.surface || null }); out(r, r.ok ? 0 : 1); }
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
