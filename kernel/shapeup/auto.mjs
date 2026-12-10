// auto — the answer the kernel may give a gate by itself, and when it may not.
//
// One rule for every run: when the evidence on disk is enough and nothing contests it, the kernel answers, with
// the source `mechanical`; otherwise the gate agent does. There is no switch that picks between the two. The
// answer this returns still goes through the resolver's evidence rules like any other.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { sharedRoot, runArgsPath, readRunId, trials as trialsPath, resultsDir, hammerCensus } from "./paths.mjs";
import { parsePlan, planProblems, openRisks, hasSlices, sliceStates, traceVerdict } from "./plan.mjs";
import { readTrials } from "../core/t0.mjs";
import { readBreadboard } from "../plan.mjs";

const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const planText = (cwd, slug) => { try { return readFileSync(join(sharedRoot(cwd, slug), "plan.md"), "utf8"); } catch { return null; } };

/** This run's T0 trial rows. */
export function runTrials(cwd, slug) {
  const runId = readRunId(cwd, slug);
  return readTrials(trialsPath(cwd, slug)).filter((t) => !runId || !t.run_id || t.run_id === runId);
}

/** The slices that are not green, or null when the run has no sliced plan. */
function redSlices(cwd, slug) {
  const md = planText(cwd, slug);
  const plan = md === null ? null : parsePlan(md);
  return plan && hasSlices(plan) ? sliceStates(plan, runTrials(cwd, slug)).red : null;
}

const ANSWERS = {
  // Plan Review: the plan is well formed and no risk is left open.
  L1: (cwd, slug) => {
    const md = planText(cwd, slug);
    if (md === null) return { needs: "there is no plan.md" };
    const problems = planProblems(md, { breadboard: readBreadboard(cwd, slug) });
    if (problems.length) return { needs: `the plan is not well formed: ${problems.map((p) => p.detail).join("; ")}` };
    const open = openRisks(parsePlan(md));
    if (open.length) return { needs: `risks with neither an answer nor a cut: ${open.join("; ")}` };
    return { decision: "proceed", note: "plan check clean and no open risk" };
  },
  L2: (cwd, slug) => {
    const red = redSlices(cwd, slug);
    if (red === null) return { needs: "there is no sliced plan to read T0 against" };
    return red.length ? { needs: `slices not green: ${red.join(", ")}` } : { decision: "proceed", note: "every slice is green on its last kept attempt" };
  },
  L3: (cwd, slug, { round, verdict }) => {
    const v = String(verdict ?? "").toLowerCase();
    if (!["pass", "fail"].includes(v)) return { needs: "the verdict must be pass or fail" };
    const result = join(resultsDir(cwd, slug), `evaluate-r${round}.json`);
    if (!existsSync(result)) return { needs: `no results/evaluate-r${round}.json` };
    // A PASS is only the kernel's to record when it covers the plan: every runnable case graded, none failed.
    const md = planText(cwd, slug);
    if (v === "pass" && md !== null) {
      const traced = traceVerdict(parsePlan(md), readJson(result)?.verdict);
      if (traced.ungraded.length) return { needs: `the verdict says pass and leaves cases ungraded: ${traced.ungraded.join(", ")}` };
      if (traced.failed.length) return { needs: `the verdict says pass and grades FAIL: ${traced.failed.map((f) => f.criterion).join(", ")}` };
    }
    const max = readJson(runArgsPath(cwd, slug))?.budgets?.maxRounds ?? 1;
    const decision = v === "pass" ? "pass" : round < max ? "loop" : "stop";
    return { decision, verdict: v, note: `evaluator verdict ${v}, round ${round} of ${max}` };
  },
  // QA runs on every pitch; `--no-qa` is the operator's decision, written in the launch record.
  QA: (cwd, slug) => (readJson(runArgsPath(cwd, slug))?.noQa ? { decision: "skip", note: "launched with --no-qa" } : { decision: "run", note: "every run is hunted" }),
  // The cut list is the gate agent's whenever there is something to cut.
  H: (cwd, slug) => {
    if (!existsSync(hammerCensus(cwd, slug))) return { needs: "the census has not been written" };
    const found = readJson(join(resultsDir(cwd, slug), "hunt.json"))?.discoveries?.length ?? 0;
    if (found) return { needs: `the QA hunt filed ${found} finding(s): what ships and what is cut is a decision` };
    const red = redSlices(cwd, slug);
    if (red?.length) return { needs: `slices not green: ${red.join(", ")}` };
    return { decision: "accept-cut-list", note: "no finding and every slice green" };
  },
  L4: () => ({ decision: "ship", note: "census, QA record and models cleared the resolver" }),
  "COACH-1": (cwd, slug) => {
    const spent = runTrials(cwd, slug).some((t) => t.status === "reverted" || t.status === "crash" || t.attempt > 1);
    return spent ? { needs: "an attempt was spent or reverted: there may be a lesson" } : { decision: "skip", note: "no attempt was spent" };
  },
};

/** `{decision, note, verdict?}` when the kernel may answer, `{needs}` when only the gate agent may. */
export function mechanicalAnswer(cwd, slug, gate, { round = 1, verdict = null } = {}) {
  const answer = ANSWERS[gate];
  return answer ? answer(cwd, slug, { round, verdict }) : { needs: `GATE ${gate} has no mechanical answer` };
}
