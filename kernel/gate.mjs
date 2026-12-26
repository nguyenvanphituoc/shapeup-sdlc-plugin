#!/usr/bin/env node
// THE GATE RESOLVER — records one gate's answer, narrowed to the evidence.
//
// A run is unattended: the gate agent answers each gate in the PO's place, and this tool writes
// the answer to the ledger with its SOURCE (`--by agent:gate-agent`, else `PO (live)`) and its
// reason (`--note`). It is not "gates off": every answer is still checked against the evidence a
// file on disk can supply. An answer chooses among the answers a gate allows; it never supplies
// the evidence that makes one allowed — `proceed` with no green slice and `ship` over a census
// that did not clear (or a QA hunt that never ran, or a worker below the model floor) are refused, and
// so is a `pass` the round's evaluation does not say. Under `--no-eval` a pass is recorded `not-evaluated`.
//
// USAGE
//   node `harness gate` --resolve <gate-id> --answer <decision> [--by <who>] [--note "<reason>"]
//                       [--slug <slug>] [--round <n>] [--verdict <pass|fail|…>]
//   node `harness gate` --resolve <gate-id> --auto --slug <slug> [--round <n>] [--verdict <pass|fail>]
//
// `--auto` asks the kernel to answer by itself (source `mechanical`). It does so only when the evidence on disk is
// enough and nothing contests it; otherwise it records nothing, exits 4 with `needs-gate-agent`, and the gate agent
// answers with `--answer`.
//
// EXIT CODES
//   0  answer recorded; JSON on stdout with { gate, decision, source, note }
//   4  the answer was refused on the evidence; JSON on stdout says why (`refused`, `reason`)
//   5  the answer was `abort`
//   2  usage error
//
// Retired in the release that made every run unattended, and accepted and ignored with one line:
// `--init`, `--list`, `--verify`, `--preset`, `--file`, `--out`, `--auto-level`, `--tiny`, `--no-qa`.

import { runArgs } from "./core/argv.mjs";
import { readFileSync } from "node:fs";
import { LOCAL, readRunId, insideRunTrace, runArgsPath } from "./shapeup/paths.mjs";
import * as gates from "./shapeup/gates.mjs";
import { noteCourse } from "./shapeup/course.mjs";
import { mechanicalAnswer } from "./shapeup/auto.mjs";

// The gate table and the evidence helpers, under the path the router and the tests import them from.
export const { GATE_IDS, VALID_BY_GATE, HAMMER_VERDICTS, censusVerdict, chartersRun, qaProblem, WORKER_ROLE, sameModel,
  modelEvidence, narrowToEvidence, resolve, appendGateLedger, gateNote } = gates;

// ---- CLI -------------------------------------------------------------------

/** The typed argv contract (see `core/argv.mjs`). */
export const ARGV_SPEC = {
  usage: "harness.mjs gate --resolve <gate-id> (--answer <decision> | --auto) [--by <who>] [--note <text>] " +
         "[--slug <slug>] [--cwd <dir>] [--round <n>] [--verdict <pass|fail|…>]",
  _: { arity: 0, max: 0, name: "(no positional operands)" },
  cwd: { type: "path" },
  resolve: { type: "str" },
  slug: { type: "str" },
  by: { type: "str" },
  note: { type: "str" },
  // The current BUILD round, when the caller has one — L2/L3 are crossed once per round, so the
  // ledger row needs it to key a `GateDecision` node uniquely per crossing. Round-independent gates
  // (L0, L1a, …) simply omit it and the row carries `round: null`.
  round: { type: "int", min: 1 },
  // The verdict the round being crossed actually reached, when there is one. An answer of `loop`
  // is given for a FAIL; recorded without the verdict, a PASS round's row read "FAIL → fix round",
  // the opposite of what happened.
  verdict: { type: "str" },
  // The decision. The source is `--by` (an agent standing in for the PO writes `agent:<name>`), else
  // `PO (live)`; the evidence narrowing still applies.
  answer: { type: "str" },
  auto: { type: "flag" },
  // Retired, accepted and ignored with one line (see the header): a launch that still types one must open.
  init: { type: "flag" }, list: { type: "flag" }, verify: { type: "flag" },
  preset: { type: "str" }, file: { type: "str" }, out: { type: "str" },
  "auto-level": { type: "str" }, tiny: { type: "flag" }, "no-qa": { type: "flag" },
};

/** Whether the run was launched without an evaluation. */
function noEval(cwd, slug) {
  try { return Boolean(JSON.parse(readFileSync(runArgsPath(cwd, slug), "utf8"))?.noEval); } catch { return false; }
}

/** The load set of the loop's rules recorded in the launch record, or null. */
function kbLoadSet(cwd, slug) {
  try { return JSON.parse(readFileSync(runArgsPath(cwd, slug), "utf8"))?.kb?.load_set ?? null; } catch { return null; }
}

function out(obj, code = 0) {
  console.log(JSON.stringify(obj, null, 2));
  process.exit(code);
}
function die(msg, code = 2) {
  console.error(msg);
  process.exit(code);
}

/**
 * Record one gate's answer.
 *
 * @param {string[]} rawArgv - The subcommand's own arguments (harness.mjs strips the verb words).
 * @returns {void} Every path calls `process.exit()` with the subcommand's documented code.
 */
export function cli(rawArgv) {
  const args = runArgs(ARGV_SPEC, rawArgv);
  const cwd = args.cwd || process.cwd();
  if (args.resolve && insideRunTrace(cwd)) {
    console.error(`✋ gate: ${cwd} is inside a run trace (${LOCAL}/); run it from the project root, or its row lands in a nested ledger.`);
    process.exit(2);
  }
  const retired = ["init", "list", "verify", "preset", "file", "out", "autoLevel", "tiny", "noQa"].filter((k) => args[k] !== undefined && args[k] !== false);
  if (retired.length) console.error(`gate: ${retired.map((k) => "--" + k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())).join(", ")} retired and ignored: a gate is answered with --answer, by the gate agent.`);

  const gate = args.resolve ?? null;
  if (!gate) die("nothing to do — pass --resolve <gate-id> --answer <decision>");
  if (!args.auto && args.answer === undefined) die(`gate ${gate} needs --answer <decision>${VALID_BY_GATE[gate] ? ` — valid: ${VALID_BY_GATE[gate].join(", ")}` : ""}`);
  if (args.auto && (args.answer !== undefined || !args.slug)) die("--auto takes no --answer and needs --slug");
  const found = { source: args.auto ? "mechanical" : args.by ?? "PO (live)" };

  let answer = args.answer, note = args.note ?? (args.by ? `answered by ${args.by}` : "answered live by the PO"), verdictArg = args.verdict;
  if (args.auto) {
    const a = mechanicalAnswer(cwd, args.slug, gate, { round: args.round ?? 1, verdict: args.verdict });
    if (a.needs) out({ ok: false, gate, status: "needs-gate-agent", reason: a.needs }, 4);
    answer = a.decision; note = a.note; verdictArg = a.verdict ?? args.verdict;
  }
  const claimed = verdictArg ? String(verdictArg).toLowerCase() : null;
  const r = narrowToEvidence(resolve(gate, answer, found.source, note), cwd, args.slug ?? null, { round: args.round, verdict: claimed });
  // A mechanical answer the evidence rules refuse is not an answer: nothing is ledgered and the gate agent takes it.
  if (args.auto && r.status === "ask") out({ ...r, ok: false, status: "needs-gate-agent" }, 4);
  if (r.status === "error") die(r.reason);
  // A gate with no `--slug` (e.g. `--file` used ad hoc, outside any run) has nowhere to file a
  // per-run ledger row — the same reasoning `resolveRunId` uses for "no run is active": absence is
  // the correct answer, not an error, so the write is skipped rather than guessing a location.
  if (args.slug) {
    // THE ROW CARRIES THE RUN KEY. It did not, and the export stamped the current run's key onto
    // every row it found — a prior run's sign-off became this run's in the one table that answers
    // "was this ship signed off". Driven on a two-run fixture before it was fixed.
    // An answer of `pass` states the verdict itself; without it the row would say a round passed and every later
    // reader of `verdict` would not know.
    let verdict = claimed ?? (r.gate === "L3" && r.decision === "pass" ? "pass" : null);
    // A run with no judge never records a pass: what it crossed over was not evaluated.
    if (r.gate === "L3" && verdict === "pass" && noEval(cwd, args.slug)) verdict = "not-evaluated";
    if (r.status !== "ask") noteCourse(cwd, args.slug, r.gate);
    appendGateLedger(cwd, args.slug, {
      at: new Date().toISOString(), run_id: readRunId(cwd, args.slug),
      gate: r.gate, status: r.status, decision: r.decision ?? null,
      source: r.source ?? found.source, note: gateNote(r, verdict),
      round: args.round ?? null,
      // The loop's rules the run opened with, so a gate's row says which rules stood behind its answer.
      ...(kbLoadSet(cwd, args.slug) ? { kb_load_set: kbLoadSet(cwd, args.slug) } : {}),
      ...(verdict ? { verdict } : {}),
      // What ran, per role, beside what was asked — the machine-readable half of the note above.
      ...(r.models ? { models: { asked: r.models.asked, ran: r.models.ran, unreported: r.models.unreported, unattested: r.models.unattested, mismatch: r.models.mismatch } } : {}),
    });
  }
  if (r.status === "ask") out({ ...r, ok: false }, 4);
  if (r.status === "abort") out({ ...r, ok: false }, 5);
  out({ ...r, ok: true }, 0);
}

