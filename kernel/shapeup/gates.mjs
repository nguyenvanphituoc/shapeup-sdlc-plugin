// gates — the evidence rules that narrow a gate's answer. The gates and the answers each allows are the workflow's.
//
// This is the data and the file reads the core resolver (`../core/gate.mjs`) is handed: the gate table, the
// census, the QA record and the models on the dispatch receipts. THE GATE RESOLVER records one answer,
// narrowed to the evidence; a run is unattended and the gate agent answers each gate in the PO's place.

import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { appendLedger } from "../core/ledger.mjs";
import { narrow, resolveGate } from "../core/gate.mjs";
import { sharedRoot, gates as gatesPath, resultsDir, ordersDir, qaDir, hammerCensus, readRunId, runArgsPath, dispatchReceipts, openedOrders } from "./paths.mjs";
import { belowFloor } from "./floor.mjs";
import { verifyCandidates } from "./learning.mjs";
import { GATE_IDS, VALID_BY_GATE } from "./workflow.mjs";
import { parsePlan, hasSlices, sliceStates } from "./plan.mjs";
import { readJson, runTrials, runGates, lastVerdict, unopenedPictures } from "./state.mjs";
import { verifyHunt, checkEvidenceEntry, hasStructuredProfile } from "./hunt.mjs";
import { receipt as receiptPath } from "./paths.mjs";

export { GATE_IDS, VALID_BY_GATE };

/** The three verdicts the stop census may carry (`HammerCensus.verdict` in the domain registry). */
export const HAMMER_VERDICTS = ["ship-now", "ship-after-fixes", "cannot-ship"];

/**
 * The census verdict on disk for one run, or null when no census has run.
 *
 * Derived from the census file the stop step wrote rather than taken from a caller: the verdict is the
 * product of a step, and a gate that accepts it as an argument accepts whatever the caller
 * believes. `null` is a real answer here — "the census has not run" — and is the state a run that
 * routed to GATE H from a circuit breaker is in, until the stop step has written one.
 *
 * @param {string} cwd - Project root.
 * @param {string} slug - Feature slug.
 * @returns {(string|null)} The verdict, or null when there is no readable census.
 */
export function censusVerdict(cwd, slug) {
  if (!slug) return null;
  // The census artifact — written by the stop step, and the only source.
  try {
    const c = hammerCensus(cwd, slug);
    if (existsSync(c)) {
      const r = JSON.parse(readFileSync(c, "utf8"));
      const v = r?.verdict ?? null;
      // A census that names a ship-blocking item says cannot-ship, whatever its verdict field claims.
      if (HAMMER_VERDICTS.includes(v)) return r.ship_blocking?.length ? "cannot-ship" : v;
    }
  } catch { /* unreadable census proves nothing — fall through */ }
  return null;
}

/**
 * The number of charters a hunt report says it ran.
 *
 * @param {(string|null)} text - The hunt report's text.
 * @returns {(number|null)} The run count from its `charters: <run>/<approved>` line, or null.
 */
export function chartersRun(text) {
  const m = String(text ?? "").match(/^charters:\s*(\d+)/m);
  return m ? Number(m[1]) : null;
}

/**
 * Why a run that owes a QA hunt cannot ship, or null when it owes none or paid it.
 *
 * Derived from files, never from the census (the loop writes that itself). A hunt is owed when the
 * evaluator passed a round (or the round was not evaluated) and the run was not launched with
 * `noQa` and no QA row of this run says `skip`. It is paid when `results/hunt.json` exists and, for
 * a `done` result, the hunt report ran at least one charter (and on profiles declaring `## Surfaces`
 * or `## Seeds`, every finding has valid on-disk evidence and a passing seed log). A `failed` hunt
 * says it could not hunt, which is honest and accepted. A run that never reached a passing round owes
 * nothing: a build that has not passed is not worth edge-hunting.
 *
 * The case this exists for is the one nothing else sees: QA answered `run` and the hunter never
 * dispatched, so no result exists to be wrong. An explicit `skip` answer is the recorded way out.
 *
 * @param {string} cwd - Project root.
 * @param {string} slug - Feature slug.
 * @returns {(string|null)} A reason phrased for the PO, or null.
 */
export function qaProblem(cwd, slug) {
  if (!slug) return null;
  if (readJson(runArgsPath(cwd, slug))?.noQa) return null;
  const runId = readRunId(cwd, slug);
  let rows = [];
  try {
    rows = readFileSync(gatesPath(cwd, slug), "utf8").split("\n").filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter((r) => r && r.run_id === runId && r.status === "ok");
  } catch { return null; }
  const qa = rows.filter((r) => r.gate === "QA").at(-1);
  if (qa?.decision === "skip") return null;
  const owed = rows.some((r) => r.gate === "L3" && ["pass", "not-evaluated"].includes(r.verdict));
  if (!qa) return owed ? "the round passed but GATE QA was never crossed" : null;
  if (qa.decision !== "run") return null;
  const hunt = join(resultsDir(cwd, slug), "hunt.json");
  if (!existsSync(hunt)) return "GATE QA was answered run and no hunt was dispatched (no results/hunt.json)";
  const result = readJson(hunt);
  if (!result) return "the hunt result cannot be read";
  if (result.status !== "done") return null;
  const checked = verifyHunt(cwd, slug, { strictEvidence: false });
  if (!checked.ok) return checked.problems.map((p) => p.detail).join("; ");
  return null;
}

/** The launch-record role each worker runs under; `qa` is never held to the floor. */
export const WORKER_ROLE = { "task-executor": "exec", "spec-evaluator": "eval", "qa-edge-hunter": "qa" };

/**
 * Whether a launch record's model names the model a receipt says ran.
 *
 * The record carries what the launcher typed — an alias (`sonnet`) or an id — and the receipt the id the
 * host resolved (`claude-sonnet-5-5`), so equality is too strict and the alias is looked for inside the
 * id. Nothing to compare on either side is not a mismatch: a mismatch is a claim, and it needs both names.
 *
 * @param {*} asked - The launch record's model for the role.
 * @param {*} ran - The receipt's `usage.model`.
 * @returns {boolean} True when they name the same model, or when one side is missing.
 */
export function sameModel(asked, ran) {
  const a = String(asked ?? "").trim().toLowerCase();
  const r = String(ran ?? "").trim().toLowerCase();
  if (!a || !r) return true;
  return a === r || r.includes(a) || a.includes(r);
}

/**
 * The model each role ran on, read off this run's dispatch receipts, against the launch record.
 *
 * WHY THE GATE READS THIS. The floor is checked when the run opens, on the launch record — a request.
 * The agents are defined `model: inherit`, so the model that ran is the launching session's unless the
 * dispatch passed one, and the receipts are the only record of it. Across every archived run the record
 * asked for `sonnet` and two runs that were compared against each other had run their workers on two
 * different models, which no reader of the record could see. So the ship gate reads the receipts: an
 * `exec` or `eval` worker that ran below the floor is the floor's own refusal, applied to what ran rather
 * than to what was asked; any other difference is written down, because a cost or a verdict read against
 * the wrong model is a figure about a different run.
 *
 * A receipt with no model is counted as `unreported` and claims nothing. A dispatched order with no
 * receipt at all is listed in `unattested`: advisory, written into the gate's row, never a refusal.
 * Rows of another run are ignored.
 *
 * @param {string} cwd - Project root.
 * @param {string} slug - Feature slug.
 * @returns {{asked: object, ran: object, unreported: number, mismatch: string[], below_floor: string[]}}
 *   `ran` maps role → model id → receipt count; `mismatch` and `below_floor` are sentences for the PO.
 */
export function modelEvidence(cwd, slug) {
  const asked = readJson(runArgsPath(cwd, slug))?.models ?? {};
  const runId = readRunId(cwd, slug);
  let rows = [];
  try {
    rows = readFileSync(dispatchReceipts(cwd, slug), "utf8").split("\n").filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter((r) => r && (!runId || r.run_id === runId));
  } catch { rows = []; }
  const ran = { exec: {}, eval: {}, qa: {} };
  let unreported = 0;
  // Orders the loop dispatched to a worker (mode orchestrated) that no receipt of this run names. A
  // missing receipt is the one failure a count over the receipts cannot see: with none at all the
  // evidence reads as empty rather than as absent.
  const attested = new Set(rows.map((r) => r.order_id));
  const unattested = [];
  try {
    for (const f of readdirSync(ordersDir(cwd, slug)).filter((x) => x.endsWith(".json")).sort()) {
      const o = readJson(join(ordersDir(cwd, slug), f));
      if (o?.mode === "orchestrated" && WORKER_ROLE[o.worker] && o.order_id && (!runId || o.run_id === runId)
        && !attested.has(o.order_id)) unattested.push(o.order_id);
    }
  } catch { /* no orders directory: nothing was dispatched */ }
  // On Codex the host names no skill, but when the agent a dispatch started stops it names the model that
  // ran (a `host-dispatch` row, stage `stop`): its role is the order's worker. The worker's own report of
  // the same order then carries no model, and is not counted as unreported when the host gave one.
  const hostModel = new Set(rows.filter((r) => r.attestation === "host-dispatch" && r.stage === "stop" && r.usage?.model).map((r) => r.order_id));
  for (const r of rows) {
    const hostDispatch = r.attestation === "host-dispatch";
    if (hostDispatch && r.stage !== "stop") continue; // the start of a dispatch carries no model
    const role = (hostDispatch ? WORKER_ROLE[r.worker_declared] : WORKER_ROLE[r.skill_invoked]) ?? null;
    if (!role) continue;
    const m = typeof r.usage?.model === "string" && r.usage.model ? r.usage.model : null;
    if (!m) { if (!hostModel.has(r.order_id)) unreported++; continue; }
    ran[role][m] = (ran[role][m] ?? 0) + 1;
  }
  const n = (k) => `${k} receipt${k === 1 ? "" : "s"}`;
  const mismatch = [], below = [];
  for (const role of ["exec", "eval", "qa"]) {
    for (const [m, k] of Object.entries(ran[role])) {
      if (!sameModel(asked[role], m)) mismatch.push(`${role}: the launch record asked for ${asked[role] ?? "no model"}, ${n(k)} name${k === 1 ? "s" : ""} ${m}`);
      if (role !== "qa" && belowFloor(m)) below.push(`${role} ran on ${m} in ${n(k)}, below the model floor (sonnet or above)`);
    }
  }
  return { asked, ran, unreported, unattested, mismatch, below_floor: below };
}


// ---- the evidence rules ------------------------------------------------------------------------
// Each is `(result, {cwd, slug}) => (refusal|result|undefined)`, in the order they apply.

const ask = (r, extra) => ({ gate: r.gate, status: "ask", source: r.source, decision: "ask", note: r.note, ...extra });

/**
 * Round Close reads the slice checks: the slices are the work and a kept green trial is what "done" means. Nothing
 * green is refused — a hundred percent of nothing proves nothing; some still red is crossed and says which.
 */
export function roundClose(r, { cwd, slug }) {
  if (r?.gate !== "L2" || r?.status !== "ok" || r?.decision !== "proceed" || !slug) return undefined;
  let plan = null;
  try { plan = parsePlan(readFileSync(join(sharedRoot(cwd, slug), "plan.md"), "utf8")); } catch { /* no plan */ }
  const { green, red } = plan && hasSlices(plan) ? sliceStates(plan, runTrials(cwd, slug)) : { green: [], red: [] };
  if (!green.length) {
    return ask(r, { refused: "proceed", unfinished_slices: red,
      reason: `GATE L2 cannot be answered "proceed": no slice of a plan has passed its slice check, so there is nothing to evaluate. Build a slice and check it first.` });
  }
  return red.length ? { ...r, unfinished_slices: red } : r;
}

/**
 * A round passes on the evaluator's word, never the answerer's. `pass` (as the decision or as the stated
 * verdict) needs that round's evaluation to say PASS and grade no criterion FAIL. A run launched with
 * `noEval` has no judge: the resolver records its verdict as `not-evaluated` instead.
 */
export function verdictRule(r, { cwd, slug, round, verdict }) {
  if (r?.gate !== "L3" || r?.status !== "ok" || !slug) return undefined;
  if (r.decision !== "pass" && verdict !== "pass") return undefined;
  if (readJson(runArgsPath(cwd, slug))?.noEval) return undefined;
  const n = round ?? 1;
  const judged = readJson(join(resultsDir(cwd, slug), `evaluate-r${n}.json`));
  const failed = (judged?.verdict?.criteria ?? []).filter((c) => c?.verdict === "FAIL");
  if (judged?.verdict?.overall === "PASS" && (!judged.status || judged.status === "done") && !failed.length) {
    const unopened = unopenedPictures(cwd, slug, judged.verdict);
    if (!unopened.length) return undefined;
    return ask(r, { refused: "pass", reason: `GATE L3 cannot record a pass for round ${n}: the evaluation does not list these pictures as opened (verdict.pictures): ${unopened.join(", ")}. Answer loop or stop.` });
  }
  return ask(r, {
    refused: "pass",
    reason: `GATE L3 cannot record a pass for round ${n}: ${judged ? `the evaluation says ${judged.verdict?.overall ?? "nothing"}${failed.length ? ` with ${failed.length} criterion(s) graded FAIL` : ""}` : `there is no results/evaluate-r${n}.json (name the round with --round)`}. Answer loop or stop.`,
  });
}

const sentBack = (rows) => rows.filter((x) => x.gate === "H" && x.status === "ok" && x.decision === "fix-findings");

/**
 * Cut-List Review may send what the hunt found back to the build, once. The answer needs a finding to fix — one
 * with a repro that names a requirement of the plan — a passed round to go on from, and a round left to do it in.
 * Everything else the hunt filed is a cut or the next cycle's raw idea.
 */
export function fixFindingsRule(r, { cwd, slug }) {
  if (r?.gate !== "H" || r?.status !== "ok" || r?.decision !== "fix-findings") return undefined;
  const no = (why) => ask(r, { refused: "fix-findings", reason: `GATE H cannot be answered "fix-findings": ${why}. Answer accept-cut-list, with the finding on the list, or ship-all.` });
  if (!slug) return no("no run is named");
  if (sentBack(runGates(cwd, slug)).length) return no("this run already sent findings back once");
  const last = lastVerdict(cwd, slug);
  if (last?.verdict !== "pass") return no("the last verdict is not a pass, so there is no passed round to go on from");
  const max = readJson(runArgsPath(cwd, slug))?.budgets?.maxRounds ?? 1;
  if ((last.round ?? 1) >= max) return no(`round ${last.round ?? 1} of ${max} was the last one`);
  let reqs = [];
  try { reqs = parsePlan(readFileSync(join(sharedRoot(cwd, slug), "plan.md"), "utf8")).requirements.map((q) => String(q.req).trim()); } catch { /* no plan: no requirement to name */ }
  const names = (line) => String(line ?? "").match(/REQ-\w+(?:[.-]\w+)*/g) ?? [];
  const startedAt = Date.parse(readJson(receiptPath(cwd, slug))?.started_at ?? "");
  const sinceMs = Number.isFinite(startedAt) ? startedAt : null;
  const requireEvidence = hasStructuredProfile(cwd, slug);
  const validEvidence = (d) => {
    const hasEv = Array.isArray(d?.evidence) && d.evidence.length > 0;
    if (!hasEv) return !requireEvidence;
    return d.evidence.every((ev) => checkEvidenceEntry(cwd, slug, ev, { sinceMs }).length === 0);
  };
  const found = (readJson(join(resultsDir(cwd, slug), "hunt.json"))?.discoveries ?? [])
    .filter((d) => String(d?.repro ?? "").trim() && names(d.line).some((n) => reqs.some((q) => n === q || n.startsWith(`${q}.`))) && validEvidence(d));
  return found.length ? undefined : no(requireEvidence
    ? "the hunt filed no finding that has a repro, valid on-disk evidence and names a requirement of the plan"
    : "the hunt filed no finding that has a repro and names a requirement of the plan");
}

const shipping = (r) => r?.gate === "L4" && r?.status === "ok" && r?.decision === "ship";

/**
 * Ship Sign-off needs a census that cleared the run. Absence disqualifies `ship` on its own: "no one
 * looked" and "someone looked and it was fine" are different facts, and only the second warrants a ship.
 */
export function censusRule(r, { cwd, slug }) {
  if (!shipping(r)) return undefined;
  const verdict = censusVerdict(cwd, slug);
  if (verdict === "ship-now" || verdict === "ship-after-fixes") return undefined;
  const why = verdict === "cannot-ship" ? "the census returned CANNOT SHIP" : "the census has not been written, so none exists";
  return ask(r, {
    refused: "ship", census: verdict,
    reason: `GATE L4 cannot be answered "ship": ${why}. An answer chooses among the answers a ` +
            `gate allows; it cannot supply the evidence that makes one allowed. Put the block to the ` +
            `PO, or run the census first.`,
  });
}

/**
 * What ships is what was judged. A slice built after the last passing verdict was graded by nobody, whatever its own
 * checks say, and findings sent back and not judged since are still open.
 */
export function judgedRule(r, { cwd, slug }) {
  if (!shipping(r) || !slug) return undefined;
  const no = (why) => ask(r, { refused: "ship", census: censusVerdict(cwd, slug), reason: `GATE L4 cannot be answered "ship": ${why}. Evaluate what is on disk as the next round, cross Verdict and Cut-List Review again, then resolve L4.` });
  const last = lastVerdict(cwd, slug);
  if (last?.verdict !== "pass") return undefined;
  const since = (at) => Date.parse(at ?? "") > Date.parse(last.at ?? "");
  const back = sentBack(runGates(cwd, slug)).at(-1);
  if (back && since(back.at)) return no("Cut-List Review sent findings back to the build and no round has been judged since");
  const kept = runTrials(cwd, slug).filter((t) => since(t.at) && (t.status === "kept" || t.status === "rebased")).map((t) => t.scope_id);
  const runId = readRunId(cwd, slug);
  let opened = [];
  try {
    opened = readFileSync(openedOrders(cwd, slug), "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter((o) => o && since(o.opened_at)).map((o) => readJson(join(ordersDir(cwd, slug), `${String(o.order_id).split("/")[1]}.json`)))
      .filter((o) => o?.worker === "task-executor" && (!runId || !o.run_id || o.run_id === runId)).map((o) => o.payload?.slice ?? o.order_id);
  } catch { /* nothing was opened */ }
  const built = [...new Set([...kept, ...opened])];
  return built.length ? no(`${built.join(", ")} was built after round ${last.round ?? 1} passed, and nobody judged that code`) : undefined;
}

/** Ship Sign-off refuses a `ship` over a QA hunt the run owed and never paid. */
export function qaRule(r, { cwd, slug }) {
  if (!shipping(r)) return undefined;
  const qa = qaProblem(cwd, slug);
  if (!qa) return undefined;
  return ask(r, {
    refused: "ship", census: censusVerdict(cwd, slug), qa,
    reason: `GATE L4 cannot be answered "ship": ${qa}. Dispatch the hunt, or answer GATE QA \`skip\` ` +
            `(a recorded decision) and resolve L4 again. An answer chooses among the answers a gate ` +
            `allows; it cannot supply the evidence that makes one allowed.`,
  });
}

/**
 * The floor, applied to what ran. Opening the run checked the launch record; the receipts say which
 * model each worker actually ran on, and `ship` over a build or a verdict produced below the floor is
 * the same refusal one step later. A model that merely differs from the record is carried on the result
 * and into the row, not refused: the PO may well have meant it. This is the last rule a `ship` reaches,
 * so an answer it lets through is returned with the model evidence attached.
 */
export function modelRule(r, { cwd, slug }) {
  if (!shipping(r)) return undefined;
  const models = modelEvidence(cwd, slug);
  if (models.below_floor.length) {
    return ask(r, {
      refused: "ship", census: censusVerdict(cwd, slug), models,
      reason: `GATE L4 cannot be answered "ship": ${models.below_floor.join("; ")}. The floor was checked on ` +
              `the launch record when the run opened; the dispatch receipts say what ran. Re-run the role on a ` +
              `model at or above the floor, or put the block to the PO.`,
    });
  }
  return { ...r, models };
}

/**
 * Retro Ownership will not file what the kernel cannot see happened. An answer of `file` stands only when the
 * reflector's candidate file holds at least one candidate whose citations match rows of a ledger the kernel or
 * a hook wrote and whose failure class cleared the threshold; the resolver reads the ledgers again itself. With
 * none left the answer is narrowed to `skip` and says why — `skip` is always available and is never refused.
 */
export function retroRule(r, { cwd, slug }) {
  if (r?.gate !== "COACH-1" || r?.status !== "ok" || r?.decision !== "file") return undefined;
  const { kept, dropped } = slug ? verifyCandidates(cwd, slug) : { kept: [], dropped: [{ id: "*", reason: "no slug" }] };
  if (!kept.length) {
    return { ...r, decision: "skip", narrowed_from: "file",
      note: `${r.note ?? ""} — narrowed to skip: no candidate survived the kernel's checks (${dropped.map((d) => `${d.id}: ${d.reason}`).join("; ") || "none proposed"})`.trim() };
  }
  return { ...r, candidates: kept.map((c) => c.id), dropped_candidates: dropped };
}

export const RULES = [roundClose, verdictRule, fixFindingsRule, censusRule, qaRule, judgedRule, modelRule, retroRule];

/** Narrow a resolved gate answer to what the run's own evidence supports. */
export const narrowToEvidence = (r, cwd, slug, crossing = {}) => narrow(r, RULES, { cwd, slug, ...crossing });

/** One gate's answer as a result, checked against the gate table. */
export const resolve = (gate, decision, source, note) => resolveGate({ ids: GATE_IDS, valid: VALID_BY_GATE }, gate, decision, source, note);

/**
 * Append one row to the per-slug gate-crossing ledger — `.shapeup/<slug>/gates.jsonl` ({@link
 * gatesPath}, from `lib/paths.mjs`).
 *
 * WRITER RULE, same shape as `appendTrial` in `verify/t0.mjs` and the dispatch-receipt hook's
 * ownership of `decisions.jsonl`: one small file, one writer, append-only JSONL so concurrent
 * scopes crossing gates in the same round cannot clobber each other's row.
 *
 * Records every resolution that reached a real status — a crossing (`ok`), a recorded pause
 * (`ask`), or an abort (`abort`) — because "the run stopped here" is exactly the kind of fact this
 * ledger exists to hold. Best-effort: a ledger write that could fail a gate crossing would cost more
 * than the row is worth, matching {@link appendTrial}'s own trade-off.
 *
 * @param {string} cwd - Project root.
 * @param {string} slug - Feature slug.
 * @param {object} row - The ledger row (gate, decision, source, note, round, status).
 * @returns {boolean} True when the row was written.
 */
export function appendGateLedger(cwd, slug, row) {
  try { return appendLedger(gatesPath(cwd, slug), row); } catch { return false; }
}

/**
 * The note a gate row carries — the answer's own, unless the verdict it was crossed over makes that
 * note false.
 *
 * L3's answers are written for a verdict that has not happened yet: `loop` means "on a FAIL, run
 * the next round". Crossed over a PASS, nothing loops, and the preset's "FAIL → fix round" note
 * would put a failed round on the record for a round that passed.
 *
 * @param {{gate:string, decision?:string, note?:string, reason?:string}} r - The resolved answer.
 * @param {(string|null)} verdict - The round's verdict, lower-cased, or null when none was given.
 * @returns {(string|null)} The note to record.
 */
export function gateNote(r, verdict) {
  const own = r.note ?? r.reason ?? null;
  if (r.gate === "L3" && verdict === "pass" && r.decision !== "pass") {
    return `verdict PASS — the "${r.decision}" answer applies only to a failed round; the run goes on to QA and GATE H`;
  }
  // A ship over workers that ran on a model other than the launch record's says so in the row itself,
  // where whoever reads the ledger for a cost or a verdict will see it.
  const notes = [];
  if (r.gate === "L2" && r.unfinished_slices?.length) notes.push(`warn: crossed over slices that are not green: ${r.unfinished_slices.join(", ")}`);
  if (r.gate === "L4" && r.decision === "ship" && r.models?.mismatch?.length) {
    notes.push(`model differs from the launch record: ${r.models.mismatch.join("; ")}`);
  }
  if (r.gate === "L4" && r.decision === "ship" && r.models?.unattested?.length) {
    notes.push(`no dispatch receipt for ${r.models.unattested.length} dispatched order(s): ${r.models.unattested.join(", ")} — ` +
      `the shipped worker is unattested and the model that ran is unknown`);
  }
  return notes.length ? `${own ?? ""}${own ? " — " : ""}${notes.join(" — ")}` : own;
}

