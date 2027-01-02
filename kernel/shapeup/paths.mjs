// paths — where the harness writes, and which run a record belongs to, for Shape Up.
//
// CONTRACT. Every generated path in this plugin resolves through this module; nothing else may spell a
// storage root. The structural suite enforces that, because a root hard-coded in two syntaxes (a
// string literal and a `join(cwd, "…", …)` chain) is a rename that no single search completes.
//
// This is the adapter: the two root names, the run-trace builders the core mechanism produces for
// them, and the paths that are Shape Up's own artifacts (the plan, the report, evaluation, QA, the
// knowledge base). The mechanism lives in `../core/runtrace.mjs`.
//
// TIER DISCIPLINE, the reason there are two roots:
//   SHARED (committed) — prose a teammate reads: shaping, spec, contracts, requirements, report.
//   LOCAL (gitignored) — run state, envelopes, verification artifacts, machine policy.

import { join } from "node:path";
import { runTrace } from "../core/runtrace.mjs";

// The two roots. Renaming a root is these two lines.

// Both roots are POSIX strings, deliberately. They are used two ways — fed to `join()` (which
// normalises separators on Windows) and interpolated into SUBSTRATE GLOBS, which are matched
// against repo-relative POSIX paths by `sandbox-guard`. A backslash reaching a glob would silently
// stop matching, so the canonical form is the one the globs need.

/**
 * Committed tier — the authored deliverable a teammate gets on `git pull`.
 *
 * Was `docs/shapeup-sdlc`. Moved out of `docs/` because many projects publish that directory
 * through a static-site generator, which either publishes the spec tree by accident or fails the
 * site build on it.
 */
export const SHARED = "shapeup";

/** Gitignored tier — run state for the machine that invoked the harness. Was `.shapeup-sdlc`. */
export const LOCAL = ".shapeup";

/**
 * The earlier roots. Nothing migrates a project off them any more;
 * `installer/init.mjs` writes ignore rules covering both so a checkout still carrying one cannot commit a
 * run trace. Nothing else should read these.
 */
export const LEGACY = { shared: "docs/shapeup-sdlc", local: ".shapeup-sdlc" };

// The run-trace builders for these two roots, from the core mechanism. `SHAPEUP_DECISIONS_PATH`
// redirects the decision ledger: this project's own test suite executes the real hooks, and without a
// redirect every `npm test` would append rows to the developer's live ledger, which would then be read
// back as evaluations from a real run.
export const shapeupTrace = runTrace({ shared: SHARED, local: LOCAL, decisionsEnv: "SHAPEUP_DECISIONS_PATH" });
export const {
  sharedDir, localDir, sharedRoot, localRoot, insideRunTrace, receipt, runArgsPath, ordersDir, resultsDir,
  dispatchReceipts, openedOrders, t0Dir, trials, gates, activeScope, activeOrder, lastRun, decisions, metricsDir,
  metricsShard, globLocal, globShared, readRunId, resolveRun, projectRoot, decisionsPath,
  RECEIPT_FILE, RUN_ARGS_FILE, RUN_ID_PATTERN, compactStamp, mintRunId, runIdFromReceipt, readReceipt, runIdFromRoot,
} = shapeupTrace;

// SHARED — the deliverable

// The three contracts are markdown on disk and JSON on the wire — see
// `core/contract.mjs`. `readContract()` accepts either extension, so a project mid-migration
// keeps working; these builders name the form the harness WRITES.

/** Archetype + entry_point + the build and launch probes. */
export const projectProfile = (cwd, slug) => join(sharedRoot(cwd, slug), "project-profile.md");
/** The frozen ship report, written once at GATE L4. */
export const report = (cwd, slug) => join(sharedRoot(cwd, slug), "REPORT.md");
/** Team-shared coaching rules, read back by the coachable workers, the plan activity and the loop at GATE L0. */
export const knowledgeBaseDir = (cwd) => join(sharedDir(cwd), "knowledge-base");
/** The rule table: one file per rule, under one folder per reader. */
export const knowledgeRulesDir = (cwd) => join(knowledgeBaseDir(cwd), "rules");
/** The compiled rule files the selector writes — one per distinct set of rules, named by the set. LOCAL: regenerable. */
export const kbCompiledDir = (cwd) => join(localDir(cwd), "_kb", "compiled");
/** The per-rule effect counters (one row per run per loaded rule). LOCAL: a counter is per machine. */
export const kbEffect = (cwd) => join(localDir(cwd), "_kb", "effect.jsonl");
/** The project file `kb enforce` is holding a mistake in, as it was. Exists only while a check runs. */
export const enforceBackup = (cwd) => join(localDir(cwd), "_kb", "enforce", "backup.json");
/** The cross-run learning index, one row per closed run. LOCAL, and outlives a run's trace being deleted. */
export const learningIndex = (cwd) => join(localDir(cwd), "_learning", "index.jsonl");
/** What one run says about the harness, kept beside the traces so replacing a run does not lose it. LOCAL. */
export const feedbackFile = (cwd, runId) => join(localDir(cwd), "_feedback", `${runId}.json`);
/** Every answer `plan proofs` gave in a run that differed from the one before it. */
export const proofsLedger = (cwd, slug) => join(localRoot(cwd, slug), "proofs.jsonl");
/** Each thing the loop did that was not the step the run was on. */
export const course = (cwd, slug) => join(localRoot(cwd, slug), "course.jsonl");
/** What `kb apply` made of the last delta of a run. */
export const learnApplied = (cwd, slug) => join(localRoot(cwd, slug), "learning", "applied.json");
/** The reflector's candidate file for one run. */
export const learnCandidates = (cwd, slug) => join(localRoot(cwd, slug), "learning", "candidates.json");

// LOCAL — Shape Up's run artifacts

/** The intake, verbatim, next to its digest in the receipt. */
export const intake = (cwd, slug) => join(localRoot(cwd, slug), "intake.md");
/** The breadboard the pitch was shaped with, verbatim, next to its digest in the receipt. */
export const breadboard = (cwd, slug) => join(localRoot(cwd, slug), "breadboard.md");
/** QA hunt output. */
export const qaDir = (cwd, slug) => join(localRoot(cwd, slug), "qa");
/** QA hunt evidence files (verified mechanically by `verify hunt`). */
export const qaEvidenceDir = (cwd, slug) => join(qaDir(cwd, slug), "evidence");
/** Append-only log of `run seed` executions for this run. */
export const seedLog = (cwd, slug) => join(localRoot(cwd, slug), "seed-log.jsonl");
/** Latest seed manifest copied by `run seed` for evaluator and hunter baseline diffing. */
export const seedManifest = (cwd, slug) => join(localRoot(cwd, slug), "seed-manifest.json");
/**
 * The stop step's census as DATA — `{verdict, cut_list, …}` — the one artifact the Ship Sign-off
 * resolver reads before it lets an answer say `ship`. The loop's printed blocks are prose; this file is
 * the same proposal in a shape a gate can read. (The file keeps its name from when a worker wrote it.)
 */
export const hammerCensus = (cwd, slug) => join(localRoot(cwd, slug), "reports", "hammer-census.json");
/** Human-authored safety escape hatch. LOCAL so no PR can widen another machine's envelope. */
export const safetyOverrides = (cwd) => join(localDir(cwd), "safety-overrides.json");
