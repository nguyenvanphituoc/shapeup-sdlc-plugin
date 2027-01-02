#!/usr/bin/env node
// harness order — set and retire the pointers the fence reads.
//
//   harness.mjs order draft --slug <slug> [--step <id>] [--slice <id>]
//   harness.mjs order open  --slug <slug> --order <path>
//   harness.mjs order close --slug <slug> --status <shipped|escalated|aborted> [--cause <text>]
//   harness.mjs order abandon --slug <slug> [--cause <text>]
//
// `abandon` answers every order nobody answered, so a run whose worker never returned can still write its
// census, report and reflection before it closes.
//
// `draft` writes the order the run's step needs, filled from the files (see `shapeup/draft.mjs`). It arms nothing.
//
// WHY THIS IS A VERB AND NOT A FILE EDIT. The substrate fence defers (allows) every write while no
// active-order pointer exists, so a pointer the loop forgot to set turns the fence off without a
// single failing check. `open` names the live order and refuses an order that is not parseable JSON
// carrying a slug, so a malformed pointer cannot be written. `close` is the other half: it retires
// both pointers and records the ending — status, cause, timestamp — so a run that ended stops
// fencing the checkout, and the ending is a row instead of a recollection.
//
// A `shipped` ENDING RESTS ON A SIGN-OFF. The ship gate refuses `ship` over a census that did not clear
// the run, a QA hunt the run owed and never paid, or a worker that ran below the model floor — and none
// of that held if the loop could write `status: shipped` without crossing the gate at all. So `close
// --status shipped` reads the gate ledger and refuses unless a Ship Sign-off row of THIS run says `ship`;
// the close record names the sign-off it rests on. `escalated` and `aborted` need no row: an honest
// ending is never refused.
//
// Exit 0 done · 1 refused (nothing to draft, the order is unreadable, or a `shipped` close with no sign-off) · 2 malformed
// input. `open` also stamps the order's `compiled_at` with the current time.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { runArgs } from "./core/argv.mjs";
import { insideRunTrace, gates as gatesPath, readRunId, shapeupTrace, sharedRoot, activeOrder, ordersDir, resultsDir, localRoot } from "./shapeup/paths.mjs";
import { parsePlan, planProblems, hasSlices, sliceIds, sliceContract, sliceDeps, sliceStates } from "./shapeup/plan.mjs";
import { planInputs, runTrials } from "./shapeup/state.mjs";
import { validate, SCHEMAS_DIR } from "./verify/envelope.mjs";
import * as core from "./core/order.mjs";
import { applyToOrder } from "./shapeup/kb.mjs";
import { writeIndexRow } from "./shapeup/learn.mjs";
import { writeFeedback } from "./shapeup/feedback.mjs";
import { draft } from "./shapeup/draft.mjs";
import { noteCourse, stepOfOrder } from "./shapeup/course.mjs";
import { recordEffect } from "./shapeup/probation.mjs";
import { warm } from "./run.mjs";
import { facts, heldDispatch, retryDir, RETRY_LIMIT } from "./shapeup/blueprint.mjs";

/** The endings a run may record. */
export const CLOSE_STATUSES = ["shipped", "escalated", "aborted"];

/** The typed argv contract (see `core/argv.mjs`). */
export const ARGV_SPEC = {
  usage: "harness.mjs order draft --slug <slug> [--step <id>] [--slice <id>] | order open --slug <slug> --order <path> | order close --slug <slug> --status <shipped|escalated|aborted> [--cause <text>] | order abandon --slug <slug> [--cause <text>] | order retry --slug <slug> --stem <evaluate-rN|hunt>",
  _: { arity: 0, max: 0, name: "(no positional operands)" },
  slug: { type: "str", required: true },
  order: { type: "path" },
  step: { type: "str" },
  slice: { type: "str" },
  status: { type: "enum", values: CLOSE_STATUSES },
  cause: { type: "str" },
  stem: { type: "str" },
  cwd: { type: "path" },
};

/** Stamp the order with the real time, arm the fence's pointer, then read it back (see `core/order.mjs`). THE STAMP IS THE KERNEL'S, NOT THE LOOP'S: a time typed by hand and wrong keeps an order live after its worker returned and stalls every write the run makes. */
export const openOrder = (cwd, slug, orderPath) => {
  const refused = sliceRefusal(cwd, slug, orderPath);
  if (refused) return { ok: false, reason: refused };
  chooseRules(cwd, slug, orderPath);
  let order = null; try { order = JSON.parse(readFileSync(orderPath, "utf8")); } catch { /* the check below says so */ }
  noteCourse(cwd, slug, stepOfOrder(order)?.id);
  return armOrder(cwd, slug, orderPath);
};

const BUILD = new Set(["execute", "fix"]);

/**
 * Why a build order over a five-table plan may not open, or null. This is where "a slice writes its own files"
 * and "a slice waits for the ones it depends on" stop being the loop's discipline: the fence enforces whatever
 * substrate an open order carries, so the substrate is checked against the plan before the order is armed.
 * An order over anything else, or one that cannot be read, is left to the checks that follow.
 */
function sliceRefusal(cwd, slug, orderPath) {
  let order, md;
  try { order = JSON.parse(readFileSync(orderPath, "utf8")); } catch { return null; }
  if (!BUILD.has(order?.operation)) return null;
  try { md = readFileSync(join(sharedRoot(cwd, slug), "plan.md"), "utf8"); } catch { return null; }
  const plan = parsePlan(md);
  if (!hasSlices(plan)) return null;
  const problems = planProblems(md, planInputs(cwd, slug));
  if (problems.length) return `the plan is not well formed: ${problems.map((p) => p.detail).join("; ")}`;
  const id = order.payload?.slice;
  const contract = id ? sliceContract(plan, id) : null;
  if (!contract) return `a build order over this plan names its slice in payload.slice (${sliceIds(plan).join(", ")}); got ${id ?? "none"}`;
  const mine = new Set(contract.allowed_file_substrate);
  // The fence skips an order that declares no substrate, so an order allowing nothing is not a narrow one: it is unfenced.
  if (!order.substrate?.allowed?.length) return `a build order for slice ${id} declares substrate.allowed: ${[...mine].join(", ")}`;
  const wide = [...(order.substrate?.allowed ?? []), ...(order.substrate?.shared ?? []), ...(order.substrate?.append_only ?? [])].filter((f) => !mine.has(f));
  if (wide.length) return `slice ${id} owns ${[...mine].join(", ")}; the order also asks to write ${wide.join(", ")}`;
  const { green } = sliceStates(plan, runTrials(cwd, slug));
  const waiting = sliceDeps(plan, id).filter((d) => !green.includes(d));
  return waiting.length ? `slice ${id} depends on ${waiting.join(", ")}, not green yet: build and witness ${waiting.length > 1 ? "them" : "it"} first` : null;
}

/**
 * Point the order at the rules the kernel chose for it, before it is validated and armed. A selector that
 * cannot run FAILS OPEN here — the order opens as it was and one line says why — because a rule steers
 * craft and the fence must never be what a broken rule file turns off.
 */
function chooseRules(cwd, slug, orderPath) {
  try {
    const order = JSON.parse(readFileSync(orderPath, "utf8"));
    const r = applyToOrder(cwd, slug, order);
    if (r.applied) writeFileSync(orderPath, `${JSON.stringify(order, null, 2)}\n`);
  } catch (e) { console.error(`kb: the rule selector did not run (${e.message}) — the order opens without it`); }
}

const armOrder = (cwd, slug, orderPath) => core.openOrder(shapeupTrace, cwd, slug, orderPath, {
  validate: (order) => validate(order, JSON.parse(readFileSync(join(SCHEMAS_DIR, "work-order.schema.json"), "utf8"))),
});

/**
 * This run's Ship Sign-off row that says `ship`, or null.
 *
 * The LATEST sign-off row decides: a `hold`, or a `ship` the evidence refused, after an earlier `ship`
 * withdraws it.
 *
 * Read off the gate ledger, keyed by the run id the receipt carries: a sign-off of an earlier run of the
 * same feature is not this run's, and a row that stopped for the PO (`ask`) or was answered otherwise is
 * not a sign-off. With no readable receipt (no run id) any ship row of the slug counts — there is nothing
 * to key by, and refusing would hold a run to a key it never had.
 *
 * @param {string} cwd - Project root.
 * @param {string} slug - Feature slug.
 * @returns {(object|null)} The latest qualifying row, or null when none exists.
 */
export function shipSignOff(cwd, slug) {
  const runId = readRunId(cwd, slug);
  let text = "";
  try { text = readFileSync(gatesPath(cwd, slug), "utf8"); } catch { return null; }
  let found = null;
  for (const line of text.split("\n")) {
    let row; try { row = JSON.parse(line); } catch { continue; }
    if (row?.gate === "L4" && (!runId || row.run_id === runId)) found = row;
  }
  return found?.status === "ok" && found.decision === "ship" ? found : null;
}

/**
 * Hand a judge's or a hunter's order out again after it came back with no answer — the session lacked a tool, and
 * now has it. The order and the result move to the run's archive, never deleted, and `run next` then asks for the
 * dispatch afresh. Refused for anything that graded, once the gate that reads it is answered, and past the limit.
 *
 * @returns {{ok:boolean, reason?:string, archived?:string, retries_left?:number}}
 */
export function retryOrder(cwd, slug, stem) {
  const no = (reason) => ({ ok: false, reason });
  const round = /^evaluate-r(\d+)$/.exec(stem ?? "")?.[1];
  if (!round && stem !== "hunt") return no("only the judge's order (evaluate-rN) or the hunter's (hunt) is handed out again this way");
  const f = facts(cwd, slug);
  if (f.closed) return no("the run is closed");
  if (round && f.gates.some((r) => r.gate === "L3" && (r.round ?? 1) === Number(round))) return no(`the Verdict gate of round ${round} is already answered`);
  if (!round && f.last("H")) return no("the cut list is already reviewed");
  const held = heldDispatch(f, stem);
  if (!held) return no(`${stem} has no result that asks instead of answering`);
  if (!held.retries_left) return no(`${stem} was already handed out again ${RETRY_LIMIT} times`);
  const dir = retryDir(cwd, slug, readRunId(cwd, slug) ?? "run", stem, RETRY_LIMIT - held.retries_left + 1);
  mkdirSync(dir, { recursive: true });
  const order = join(ordersDir(cwd, slug), `${stem}.json`);
  if (existsSync(order)) renameSync(order, join(dir, "order.json"));
  renameSync(join(resultsDir(cwd, slug), `${stem}.json`), join(dir, "result.json"));
  // The fence's pointer still names the order that has just been moved.
  try { if (JSON.parse(readFileSync(activeOrder(cwd), "utf8")).order_path === order) rmSync(activeOrder(cwd), { force: true }); } catch { /* no pointer */ }
  return { ok: true, archived: relative(localRoot(cwd, slug), dir), retries_left: held.retries_left - 1 };
}

/** Retire both pointers, tear down any warmed surface, and record the ending. */
export const closeRun = (cwd, slug, status, cause, extra = {}) => {
  // Always clean up background servers / containers started by `run warm` on every ending.
  try { warm(cwd, slug, "stop"); } catch { /* best-effort teardown */ }
  // The cross-run index row is the kernel's, written from the run's own ledgers at the ending, on every ending —
  // the loop and the reflector never write the counts a lesson must clear.
  noteCourse(cwd, slug, "close", { escalate: status !== "shipped" });
  recordEffect(cwd, slug);
  writeIndexRow(cwd, slug, status);
  const closed = core.closeRun(shapeupTrace, cwd, slug, status, cause, extra);
  // After the close record, so the wall clock is whole. Never a reason for a run not to end.
  try { writeFeedback(cwd, slug); } catch { /* the run has ended all the same */ }
  return closed;
};

/**
 * @param {string[]} rawArgv - `open` or `close`, then flags.
 * @returns {void} Exits with the documented code.
 */
export function cli(rawArgv) {
  const [action, ...rest] = rawArgv;
  const args = runArgs(ARGV_SPEC, rest);
  const cwd = args.cwd || process.cwd();
  if (insideRunTrace(cwd)) { console.error(`✋ order: ${resolve(cwd)} is inside a run trace (.shapeup/); run it from the project root.`); process.exit(2); }
  if (action === "draft") {
    const r = draft(cwd, args.slug, { step: args.step, slice: args.slice });
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.ok ? 0 : 1);
  }
  if (action === "open") {
    if (!args.order) { console.error("order open: --order <path> is required"); process.exit(2); }
    const r = openOrder(cwd, args.slug, resolve(cwd, args.order));
    if (!r.ok) { console.error(`✋ order open: ${r.reason}`); process.exit(1); }
    console.log(JSON.stringify({ ok: true, slug: args.slug, order: args.order }));
    process.exit(0);
  }
  if (action === "close") {
    if (!args.status) { console.error("order close: --status is required"); process.exit(2); }
    let extra = {};
    if (args.status === "shipped") {
      const row = shipSignOff(cwd, args.slug);
      if (!row) {
        const runId = readRunId(cwd, args.slug);
        console.error(`✋ order close: no Ship Sign-off row says "ship" for ${runId ? `run ${runId}` : `slug ${args.slug}`}, so the run ` +
          `cannot be recorded as shipped. Resolve GATE L4 first (harness.mjs gate --resolve L4 --slug ${args.slug} …), or close it as ` +
          `escalated or aborted, which need no sign-off.`);
        process.exit(1);
      }
      extra = { signed_off_at: row.at ?? null, signed_off_by: row.source ?? null };
    }
    console.log(JSON.stringify({ ok: true, ...closeRun(cwd, args.slug, args.status, args.cause, extra) }));
    process.exit(0);
  }
  if (action === "abandon") {
    const abandoned = core.abandonOrders(shapeupTrace, cwd, args.slug, args.cause || "dispatched, never answered — resolved by `harness order abandon`");
    console.log(JSON.stringify({ ok: true, slug: args.slug, abandoned }));
    process.exit(0);
  }
  if (action === "retry") {
    const r = retryOrder(cwd, args.slug, args.stem);
    if (!r.ok) { console.error(`✋ order retry: ${r.reason}`); process.exit(1); }
    console.log(JSON.stringify({ ...r, slug: args.slug, stem: args.stem }));
    process.exit(0);
  }
  console.error("usage: harness.mjs order draft|open|close|abandon|retry …");
  process.exit(2);
}
