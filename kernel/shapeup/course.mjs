// course — a row for each thing the loop did that was not the step the run was on.
//
// `run next` points the way and nothing makes the loop follow it, so this is how leaving it shows. It records and
// never refuses: the fence and the gate resolver refuse on evidence, and a run may have a good reason to step aside.
import { appendLedger } from "../core/ledger.mjs";
import { course, readRunId } from "./paths.mjs";
import { facts, stepFor, stepsOf } from "./blueprint.mjs";

/** The step an order belongs to: a repair is an order of the step that builds. */
export const stepOfOrder = (order) => stepsOf().find((s) => s.order?.operation === (order?.operation === "fix" ? "execute" : order?.operation));

/**
 * Note `did` when it is not the step the run is on. Called before the act, while the files still say where the run was.
 * @param {string} did - A step id, or the id of a gate.
 */
export function noteCourse(cwd, slug, did, opts = {}) {
  try {
    const f = facts(cwd, slug, opts), here = stepFor(f), step = stepsOf().find((s) => s.id === did || s.gate === did);
    if (!f.receipt || !step || !here || here.id === step.id) return;
    appendLedger(course(cwd, slug), { at: new Date().toISOString(), run_id: readRunId(cwd, slug), on: here.id, did: step.id, round: f.round });
  } catch { /* what the loop did stands, noted or not */ }
}
