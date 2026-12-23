// failures — what went wrong in a run, named from its own files: a slice check that was red, a builder that stopped
// with a question, a round its judge or its shared checks failed. Read by the order's signals and by the learning
// loop, so a rule loads on the same class a lesson was filed under.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { localRoot, ordersDir, resultsDir, readRunId } from "./paths.mjs";

const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

/** Whether a trial row is of a slice check that did not pass whole. */
export const redScore = (t) => !!t?.score && (t.score.fixtures_passed < t.score.fixtures_total || t.score.db_probe === 0);

/** This run's build orders with the result each got, oldest order first. */
export function builds(cwd, slug) {
  const runId = readRunId(cwd, slug);
  let files = []; try { files = readdirSync(ordersDir(cwd, slug)).filter((f) => f.endsWith(".json")).sort(); } catch { return []; }
  return files.map((f) => ({ stem: f.slice(0, -5), order: readJson(join(ordersDir(cwd, slug), f)), result: readJson(join(resultsDir(cwd, slug), f)) }))
    .filter((b) => b.order?.worker === "task-executor" && b.result && (!runId || !b.order.run_id || b.order.run_id === runId));
}

/** The order ids of the builds that came back with a question instead of a slice. */
export const escalatedBuilds = (cwd, slug) => builds(cwd, slug).filter((b) => b.result.status === "escalated").map((b) => b.order.order_id);

/** The classes round R failed with: `eval.fail.<dimension>` per dimension graded FAIL, `round.checks` for a red shared check. */
export function roundFailures(cwd, slug, round) {
  const ev = readJson(join(resultsDir(cwd, slug), `evaluate-r${round}.json`));
  const out = (ev?.verdict?.criteria ?? ev?.criteria ?? []).filter((c) => c?.verdict === "FAIL").map((c) => `eval.fail.${c.dimension || "spec-conformance"}`);
  const shared = readJson(join(localRoot(cwd, slug), "rounds", `checks-r${round}.json`));
  if ((shared?.results ?? []).some((r) => !r.pass)) out.push("round.checks");
  return [...new Set(out)];
}
