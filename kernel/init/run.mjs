#!/usr/bin/env node
// harness init run — open a run, or refuse.
//
// WHAT IT IS FOR. Whether a run has started has to be a fact on disk, written at t=0, because the
// other evidence (artifacts that appear later) cannot tell a run that never started from one that
// described itself and stopped. Opening a run writes four things and stages nothing in the project:
//
//   receipt.json    this run started, with THIS intake, at THIS time, under THIS plugin copy; carries
//                   the run id every later record (orders, trials, hook decisions) is keyed by
//   run-args.json   the launch record: the models, budgets and skip switches the run was opened with
//   intake.md       the intake verbatim, so "the spec was dropped on the hand-off" is checkable
//   active-scope    the pointer every hook reads to answer "is a run in flight?"
//
// It also refuses, before anything is written: a model below the floor for the roles that write code
// and grade it, and a plugin copy whose worker roster does not resolve. It ledgers that the run opened
// under GATE L0, with status `opened`: the gate itself is crossed by the gate agent's answer.
//
// USAGE
//   harness.mjs init run --slug <slug> --intake-file <path> [options]
//
//   --max-rounds N        outer breaker, rounds of build + evaluate     (default 3)
//   --attempts N          inner breaker, build attempts per scope          (default 5)
//   --exec-model/--eval-model/--qa-model <m>   role -> model (flag, then SHAPEUP_<ROLE>_MODEL, then sonnet)
//   --no-eval --no-qa --parallel-scopes N
//   --force               re-open over a run that is already open
//
// A run is unattended, so `--auto-level` and `--gate-answers` are retired: accepted, ignored, one line said.
//
// Exit 0 opened · 2 usage error · 3 refused (a run is already open, or the roster is missing).
// A run already open keeps its record: the refusal prints what is on disk and does not overwrite it.

import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, renameSync } from "node:fs";
import { join, resolve, relative, sep } from "node:path";
import { createHash } from "node:crypto";
import { appendGateLedger } from "../shapeup/gates.mjs";
import { compileBuilding } from "../shapeup/kb.mjs";
import { runArgs } from "../core/argv.mjs";
import { writeRun } from "../core/run.mjs";
import { launchProblems, floorProblems } from "../shapeup/floor.mjs";
import { mintRunId, insideRunTrace, shapeupTrace, localRoot, activeOrder, globLocal, runArgsPath, runIdFromRoot } from "../lib/paths.mjs";
import { abandonOrders } from "../core/order.mjs";
import { resolveWorkers } from "../verify/skills.mjs";

export const RECEIPT_VERSION = 1;

/** The model a role runs on when neither a flag nor its environment knob names one. */
export const DEFAULT_MODEL = "sonnet";

/** The default model per host: a Claude alias means nothing to a harness that does not serve Claude. */
// On Codex `inherit` means "pass no model": a worker then runs on the session's own model, which the user chose
// from the models their account offers. The model that ran is recorded from the host when the worker stops.
export const DEFAULT_MODEL_BY_HOST = { claude: "sonnet", codex: "inherit", antigravity: "inherit" };

export const HOST_NAMES = Object.keys(DEFAULT_MODEL_BY_HOST);

/** Slugify a free-text feature name into a filesystem-safe run id. */
export function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "run";
}

export function digest(text) {
  return createHash("sha256").update(String(text ?? ""), "utf8").digest("hex");
}

/**
 * Build the receipt. Pure: resolved inputs in, the object that gets written out.
 *
 * The run id is derived, not drawn (`mintRunId`): a pure function of slug, start time and intake
 * digest, so any writer holding the receipt recomputes the same id without being handed it.
 *
 * @param {object} o - Resolved inputs.
 * @returns {object} The receipt.
 */
export function buildReceipt({ slug, intake, config, startedAt, plugin = null, intakeSource = null }) {
  const intakeText = String(intake ?? "");
  const intakeSha256 = digest(intakeText);
  return {
    receipt_version: RECEIPT_VERSION,
    type: "harness-run-receipt",
    slug,
    run_id: mintRunId({ slug, startedAt, intakeSha256 }),
    started_at: startedAt,
    intake_sha256: intakeSha256,
    intake_chars: intakeText.length,
    intake_lines: intakeText ? intakeText.split("\n").length : 0,
    intake_source: intakeSource,
    started: true,
    // Which copy of the plugin produced this run. A run whose trace cannot name its own plugin cannot
    // be cleared of the wrong-version failure the roster check exists to catch.
    plugin: plugin ? { name: plugin.name, version: plugin.version, root: plugin.root } : null,
    config,
  };
}

/** Drop `undefined` leaves, one level deep, so the record never carries a literal `undefined`. */
function pruned(o) {
  const out = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined) continue;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const inner = pruned(v);
      if (Object.keys(inner).length) out[k] = inner;
      continue;
    }
    out[k] = v;
  }
  return out;
}

/**
 * Resolve the role -> model matrix: the flag, else the role's environment knob, else `sonnet`; `qa`
 * follows `exec` when nothing names it. `eval` is left unset under `--no-eval`.
 *
 * @param {object} a - Parsed argv.
 * @param {object} [env=process.env] - Environment, injectable for a test.
 * @returns {{exec: string, eval?: string, qa: string}} The matrix.
 */
export function resolveModels(a, env = process.env) {
  const DEFAULT_MODEL = DEFAULT_MODEL_BY_HOST[a.host] ?? "sonnet";
  const pick = (flag, knob) => (flag ?? env[knob] ?? "").trim() || undefined;
  const exec = pick(a.execModel, "SHAPEUP_EXEC_MODEL") ?? DEFAULT_MODEL;
  const evalModel = a.noEval ? pick(a.evalModel, "SHAPEUP_EVAL_MODEL") : (pick(a.evalModel, "SHAPEUP_EVAL_MODEL") ?? DEFAULT_MODEL);
  const qa = pick(a.qaModel, "SHAPEUP_QA_MODEL") ?? exec;
  return pruned({ exec, eval: evalModel, qa });
}

/**
 * Build the launch record. Pure, so a test asserts its shape without a filesystem. The receipt's
 * config and the record come from the same parsed argv, so the two cannot disagree about the dials.
 *
 * @param {object} o - Resolved inputs.
 * @returns {object} The record, pruned of unset optionals.
 */
export function buildLaunchRecord({
  slug, runId, models, maxRounds, attemptBudget, pluginRoot, startedAt,
  noEval, noQa, maxParallelScopes, host, acceptUnrankedModels,
}) {
  return pruned({
    slug, runId,
    models, budgets: { maxRounds, attemptBudget },
    pluginRoot, startedAt,
    noEval: noEval || undefined, noQa: noQa || undefined,
    maxParallelScopes, host, acceptUnrankedModels: acceptUnrankedModels || undefined,
  });
}

/** What one run's gates read as its own evidence: none of it may answer for the run that replaces it. */
const RUN_EVIDENCE = ["close.json", "orders", "results", "reports", "evaluation", "qa", "rounds", "learning", "build"];

/**
 * Move the replaced run's evidence to `archive/<run_id>/`. Several readers key on a file name that repeats
 * across runs (`results/evaluate-r1.json`, the census), so left in place an old PASS would answer a new gate.
 * The ledgers stay where they are: every row carries its run id. So do the decision log and the discoveries.
 *
 * @param {string} cwd - Project root.
 * @param {string} slug - Feature slug.
 * @returns {(string|null)} The archive folder, relative to the run root, or null when there was nothing to move.
 */
function archiveRun(cwd, slug) {
  const root = localRoot(cwd, slug);
  const present = RUN_EVIDENCE.filter((n) => existsSync(join(root, n)));
  const old = runIdFromRoot(root);
  if (!old || !present.length) return null;
  const rel = join("archive", old);
  mkdirSync(join(root, rel), { recursive: true });
  for (const n of present) renameSync(join(root, n), join(root, rel, n));
  return rel;
}

/** A path relative to the project root, `/`-joined on every platform. */
const repoRel = (cwd, p) => relative(cwd, p).split(sep).join("/");

/** The typed argv contract (see `core/argv.mjs`). */
export const ARGV_SPEC = {
  usage: 'harness.mjs init run (--intake-file <path> | --intake-text "<req>" | --intake-stdin) ' +
         "[--slug <slug>] " +
         "[--max-rounds N] [--attempts N] " +
         "[--exec-model <m>] [--eval-model <m>] [--qa-model <m>] [--no-eval] [--no-qa] " +
         "[--host claude|codex|antigravity] [--accept-unranked-models] [--parallel-scopes N] [--cwd <dir>] [--plugin-root <dir>] [--force]",
  _: { arity: 0, max: 0, name: "(no positional operands)" },
  cwd: { type: "path" },
  "intake-text": { type: "str" },
  "intake-file": { type: "str" }, // "-" is a legitimate value here (stdin), so not type "path"
  "intake-stdin": { type: "flag" },
  slug: { type: "str" },
  "auto-level": { type: "str" },
  auto: { type: "flag" },
  unattended: { type: "flag" },
  "max-rounds": { type: "int", min: 1 },
  attempts: { type: "int", min: 1 },
  "spec-folder": { type: "path" },
  "gate-answers": { type: "str" },
  "exec-model": { type: "str" },
  "eval-model": { type: "str" },
  "qa-model": { type: "str" },
  "no-eval": { type: "flag" },
  "no-qa": { type: "flag" },
  full: { type: "flag" },
  "parallel-scopes": { type: "int", min: 1 },
  host: { type: "str" },
  "accept-unranked-models": { type: "flag" },
  // Which copy of the plugin this run is opened against. Nameable because a machine can carry several
  // installs, and because the roster refusal is otherwise unreachable for a test.
  "plugin-root": { type: "path" },
  force: { type: "flag" },
};

function fail(code, msg) {
  console.error(msg);
  process.exit(code);
}

/**
 * Open a run: mint the receipt, or refuse when one is already live.
 *
 * @param {string[]} rawArgv - The subcommand's own arguments.
 * @returns {void} Calls `process.exit()` with the documented code on every refusal.
 */
export function cli(rawArgv) {
  const args = runArgs(ARGV_SPEC, rawArgv);
  const cwd = args.cwd || process.cwd();
  if (insideRunTrace(cwd)) {
    fail(2, `✋ init-run: ${resolve(cwd)} is inside a run trace (.shapeup/). Run it from the project root: from here it would open a second run nested in the first.`);
  }

  // THE MODEL FLOOR, before anything is written and before the already-open refusal.
  if (args.host !== undefined && !HOST_NAMES.includes(args.host)) fail(2, `✋ init-run: --host must be one of ${HOST_NAMES.join(", ")}, not "${args.host}".`);
  const models = resolveModels(args);
  const belowFloor = floorProblems(models, { noEval: Boolean(args.noEval), acceptUnranked: Boolean(args.acceptUnrankedModels) });
  if (belowFloor.length) {
    fail(2, [
      `✋ init-run: ${belowFloor.join("; ")}.`,
      "",
      "The launch record's models for the roles that write code (exec) and grade it (eval) must be sonnet or",
      "above; a cheaper tier is refused here, before a run is opened. (A worker agent inherits the session's",
      "model, so the record states intent and the dispatch receipts name the model that ran.) Name a model with --exec-model / --eval-model, or set",
      "SHAPEUP_EXEC_MODEL / SHAPEUP_EVAL_MODEL. `qa` is not checked, and `eval` is not under --no-eval.",
    ].join("\n"));
  }

  // GATE L0 — the worker roster, before any spend. It says the files exist at this root at this
  // version; whether the SESSION resolves that copy is answered by the first dispatch's receipt.
  let plugin;
  try { plugin = resolveWorkers(args.pluginRoot ? resolve(args.pluginRoot) : undefined); }
  catch (e) {
    // A root with no domain registry cannot name its own roster: a broken installation, refused the
    // same way as a missing worker rather than thrown as a stack trace.
    fail(3, `✋ init-run: refusing to open a run — the plugin copy cannot name its worker roster (${e.message}).`);
  }
  if (plugin.missing.length) {
    fail(3, [
      `✋ init-run: refusing to open a run — ${plugin.missing.length} of ${plugin.workers.length} workers are missing.`,
      "",
      `  plugin: ${plugin.name ?? "unknown"} ${plugin.version ?? "unknown version"}`,
      `  root:   ${plugin.root}`,
      `  missing: ${plugin.missing.join(", ")}`,
      "",
      "A run against this copy would dispatch workers that cannot resolve, and a failed dispatch is",
      "answered by the sub-agent improvising the craft itself. Load the working copy",
      "(`claude --plugin-dir <repo>`) or install and enable the plugin, then retry.",
    ].join("\n"));
  }

  let intake = args.intakeText ?? null;
  const intakeFile = args.intakeFile ?? null;
  if (args.intakeStdin || intakeFile === "-") {
    try { intake = readFileSync(0, "utf8"); } catch { fail(2, "--intake-stdin: nothing on stdin"); }
  } else if (intakeFile) {
    const p = intakeFile.startsWith("/") ? intakeFile : join(cwd, intakeFile);
    if (!existsSync(p)) fail(2, `--intake-file not found: ${p}`);
    intake = readFileSync(p, "utf8");
  }
  if (!intake || !intake.trim()) {
    fail(2, [
      "✋ init-run: no intake. Pass --intake-file <path> or --intake-text \"<the requirement>\".",
      "",
      "A run opened over no requirement would plan nothing and read like a success.",
    ].join("\n"));
  }

  const slug = (args.slug ?? null) || slugify(intake.split("\n").find((l) => l.trim()) || "run");
  const retired = [args.auto && "--auto", args.unattended && "--unattended", args.autoLevel !== undefined && "--auto-level", args.gateAnswers !== undefined && "--gate-answers", args.specFolder !== undefined && "--spec-folder"].filter(Boolean);
  if (retired.length) console.error(`init run: ${retired.join(" and ")} retired and ignored: every run is unattended, and the gate agent answers each gate.`);
  if (args.full) console.error("init run: --full retired and ignored: there is one workflow, and every pitch takes all of it.");
  const intakeSource = args.intakeStdin || intakeFile === "-" ? "stdin" : intakeFile ? repoRel(cwd, resolve(cwd, intakeFile)) : "text";

  const config = {
    max_rounds: args.maxRounds ?? 3,
    attempt_budget: args.attempts ?? 5,
  };

  const runRoot = localRoot(cwd, slug);
  const receiptPath = join(runRoot, "receipt.json");

  // A RUN IS ALREADY OPEN: the refusal does the resume work, printing what is on disk. Re-opening
  // would discard the round history the circuit breaker counts against.
  if (existsSync(receiptPath) && !args.force) {
    let kept = null;
    try { kept = JSON.parse(readFileSync(runArgsPath(cwd, slug), "utf8")); } catch { /* no record on disk */ }
    let closed = null;
    try { closed = JSON.parse(readFileSync(join(runRoot, "close.json"), "utf8")); } catch { /* not closed */ }
    fail(3, [
      closed
        ? `✋ init-run: this run is CLOSED as "${closed.status}" at ${closed.at ?? "?"} (${closed.cause ?? "no cause recorded"}) — receipt exists at ${receiptPath}.`
        : `✋ init-run: a run is ALREADY OPEN — receipt exists at ${receiptPath}.`,
      "",
      closed
        ? "Reopening a closed run is the PO's decision: --force answers every order nobody answered and writes a fresh record."
        : "Do NOT re-initialise and do NOT restart from phase 1. The orders, results and gate ledger",
      closed ? "" : "under the run root already hold the run's real state; resume from the phase they report.",
      "",
      kept
        ? `LAUNCH RECORD (kept — the switches typed to this call were NOT applied; --force re-opens with new ones):\n${JSON.stringify(kept, null, 2)}`
        : "No launch record is on disk for this run — re-open it with --force to write one.",
      "",
      "To abandon the open run and start over, deliberately: --force",
    ].join("\n"));
  }

  const startedAt = new Date().toISOString();
  const receipt = buildReceipt({ slug, intake, config, startedAt, plugin, intakeSource });
  const launch = buildLaunchRecord({
    slug, runId: receipt.run_id, models,
    maxRounds: config.max_rounds, attemptBudget: config.attempt_budget,
    pluginRoot: plugin.root, startedAt,
    noEval: args.noEval, noQa: args.noQa, maxParallelScopes: args.parallelScopes ?? undefined,
    host: args.host ?? "claude", acceptUnrankedModels: Boolean(args.acceptUnrankedModels),
  });
  const unlaunchable = launchProblems(launch);
  if (unlaunchable.length) fail(2, `✋ init-run: the launch record is not launchable — ${unlaunchable.join("; ")}`);

  // The real unwedge path, only once the new launch is known to be good: answer every dispatch nobody
  // answered, move the replaced run's evidence aside, and retire the pointer so the fence stops fencing it.
  if (args.force) {
    const abandoned = abandonOrders(shapeupTrace, cwd, slug, "dispatched, never answered — resolved by `harness init run --force`");
    if (abandoned.length) {
      console.error(`⚠ init-run --force: resolved ${abandoned.length} dispatched-but-unanswered order(s) as abandoned — ${abandoned.join(", ")}`);
    }
    const archived = archiveRun(cwd, slug);
    if (archived) console.error(`init-run --force: the replaced run's evidence moved to ${globLocal(slug, archived)}`);
    rmSync(activeOrder(cwd), { force: true });
  }

  writeRun(shapeupTrace, cwd, slug, { receipt, launch, intake, startedAt, dirs: ["orders", "results", "discovery"] });
  // The loop's own rules are compiled once, here: `building` is never dispatched, so no order can carry them.
  // A selector that cannot run leaves the run opening without it — a rule steers craft, never the receipt.
  try {
    const b = compileBuilding(cwd);
    if (b) {
      const rp = runArgsPath(cwd, slug);
      writeFileSync(rp, `${JSON.stringify({ ...JSON.parse(readFileSync(rp, "utf8")), kb: { path: b.path, load_set: b.load_set } }, null, 2)}\n`);
    }
  } catch (e) { console.error(`kb: the loop's rules were not compiled (${e.message}) — the run opens without them`); }

  // The opening is a fact the ledger keeps, not an answer: `opened` crosses nothing, so a resume still puts
  // GATE L0 to the gate agent. Best effort: a row that cannot be written must not fail the opening.
  try {
    appendGateLedger(cwd, slug, {
      at: startedAt, run_id: receipt.run_id, gate: "L0", status: "opened", decision: null,
      source: "intake (opening the run)", note: "run opened: intake recorded, receipt written", round: null,
    });
  } catch { /* the ledger row is a record of the opening, never a condition of it */ }

  console.log(JSON.stringify({
    ok: true,
    slug,
    run_id: receipt.run_id,
    run_root: globLocal(slug),
    receipt: globLocal(slug, "receipt.json"),
    intake_sha256: receipt.intake_sha256,
    intake_chars: receipt.intake_chars,
    config,
    launch_record: globLocal(slug, "run-args.json"),
    launch,
    next: "GATE L0 — put the run config to the gate agent, then write the plan.",
  }, null, 2));
}
