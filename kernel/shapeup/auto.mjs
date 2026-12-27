// auto — the answer the kernel may give a gate by itself, and when it may not.
//
// One rule for every run: when the evidence on disk is enough and nothing contests it, the kernel answers, with
// the source `mechanical`; otherwise the gate agent does. There is no switch that picks between the two. The
// answer this returns still goes through the resolver's evidence rules like any other.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { runArgsPath, resultsDir, hammerCensus } from "./paths.mjs";
import { parsePlan, planProblems, openRisks, traceVerdict } from "./plan.mjs";
import { unproven, unhooked, unseen } from "./proofs.mjs";
import { planText, planInputs, readJson, runTrials, runGates, lastVerdict, buildState, unbuilt, roundChecksProblem } from "./state.mjs";

/** Why nothing past the build may be answered mechanically, or null: only a round the judge passed carries on by itself. */
const unpassed = (cwd, slug) => {
  const last = lastVerdict(cwd, slug);
  if (last?.verdict === "pass") return roundChecksProblem(cwd, slug, last.round ?? 1);
  return last ? `the last verdict is ${last.verdict ?? last.decision}, not a pass: what happens to it is a decision` : "no verdict has been recorded for this run";
};

export const ANSWERS = {
  // Plan Review: the plan is well formed and no risk is left open.
  L1: (cwd, slug) => {
    const md = planText(cwd, slug);
    if (md === null) return { needs: "there is no plan.md" };
    const problems = planProblems(md, planInputs(cwd, slug));
    if (problems.length) return { needs: `the plan is not well formed: ${problems.map((p) => p.detail).join("; ")}` };
    const open = openRisks(parsePlan(md));
    if (open.length) return { needs: `risks with neither an answer nor a cut: ${open.join("; ")}` };
    return { decision: "proceed", note: "plan check clean and no open risk" };
  },
  L2: (cwd, slug, { round }) => {
    const state = buildState(cwd, slug, round);
    if (state === null) return { needs: "there is no sliced plan to read the slice checks against" };
    const left = unbuilt(state);
    if (left.length) return { needs: `slices not done in round ${round}: ${left.join(", ")}` };
    // A later round exists to fix something. One that built nothing (feedback that never became a case) would be judged
    // over the code the last round already had.
    if (round > 1 && !runTrials(cwd, slug).some((t) => t.round === round)) return { needs: `nothing was built in round ${round}: what it was opened to fix is not a case of the plan` };
    const blind = unproven(cwd, slug, round);
    if (blind.length) return { needs: `no builder has shown that the check of ${blind.join(", ")} can fail` };
    const loose = unhooked(cwd, slug, round);
    if (loose.length) return { needs: `no builder has shown that a check fails without the hook-up of ${loose.join(", ")}` };
    const dark = unseen(cwd, slug, round);
    if (dark.length) return { needs: `no builder has looked at the picture of ${dark.join(", ")} and found it sound` };
    const shared = roundChecksProblem(cwd, slug, round);
    return shared ? { needs: shared } : { decision: "proceed", note: `every slice is built and witnessed for round ${round}` };
  },
  L3: (cwd, slug, { round, verdict }) => {
    const v = String(verdict ?? "").toLowerCase();
    if (!["pass", "fail"].includes(v)) return { needs: "the verdict must be pass or fail" };
    const result = join(resultsDir(cwd, slug), `evaluate-r${round}.json`);
    if (!existsSync(result)) return { needs: `no results/evaluate-r${round}.json` };
    // A PASS is the evaluator's own, never the caller's flag, and it covers the plan: every runnable case graded,
    // none failed.
    const judged = readJson(result);
    if (v === "pass") {
      if (judged?.verdict?.overall !== "PASS" || (judged.status && judged.status !== "done")) {
        return { needs: `the evaluation does not say PASS (overall ${judged?.verdict?.overall ?? "none"}, status ${judged?.status ?? "none"})` };
      }
    }
    const shared = v === "pass" ? roundChecksProblem(cwd, slug, round) : null;
    if (shared) return { needs: shared };
    const md = planText(cwd, slug);
    if (v === "pass" && md !== null) {
      const traced = traceVerdict(parsePlan(md), judged.verdict);
      if (traced.ungraded.length) return { needs: `the verdict says pass and leaves cases ungraded: ${traced.ungraded.join(", ")}` };
      if (traced.failed.length) return { needs: `the verdict says pass and grades FAIL: ${traced.failed.map((f) => f.criterion).join(", ")}` };
    }
    const max = readJson(runArgsPath(cwd, slug))?.budgets?.maxRounds ?? 1;
    const decision = v === "pass" ? "pass" : round < max ? "loop" : "stop";
    return { decision, verdict: v, note: `evaluator verdict ${v}, round ${round} of ${max}` };
  },
  // QA runs on every pitch; `--no-qa` is the operator's decision, written in the launch record.
  QA: (cwd, slug) => {
    if (readJson(runArgsPath(cwd, slug))?.noQa) return { decision: "skip", note: "launched with --no-qa" };
    const why = unpassed(cwd, slug);
    return why ? { needs: why } : { decision: "run", note: "every passing run is hunted" };
  },
  // The cut list is the gate agent's whenever there is something to cut.
  H: (cwd, slug) => {
    if (!existsSync(hammerCensus(cwd, slug))) return { needs: "the census has not been written" };
    const why = unpassed(cwd, slug);
    if (why) return { needs: why };
    const census = readJson(hammerCensus(cwd, slug));
    if (census?.verdict !== "ship-now") return { needs: `the census says ${census?.verdict ?? "nothing"}, not ship-now` };
    if (census.cut_list?.length) return { needs: `the census cuts ${census.cut_list.length} item(s): what ships and what is cut is a decision` };
    const found = readJson(join(resultsDir(cwd, slug), "hunt.json"))?.discoveries?.length ?? 0;
    if (found) return { needs: `the QA hunt filed ${found} finding(s): what ships and what is cut is a decision` };
    const reported = readdirSync(resultsDir(cwd, slug)).filter((f) => f.endsWith(".json"))
      .reduce((n, f) => n + (readJson(join(resultsDir(cwd, slug), f))?.discoveries?.length ?? 0), 0);
    if (reported) return { needs: `workers reported ${reported} discovery(ies): what happens to them is a decision` };
    const left = unbuilt(buildState(cwd, slug, lastVerdict(cwd, slug)?.round ?? 1));
    if (left.length) return { needs: `slices not done: ${left.join(", ")}` };
    return { decision: "accept-cut-list", note: "no finding and every slice green" };
  },
  L4: (cwd, slug) => {
    const why = unpassed(cwd, slug);
    return why ? { needs: why } : { decision: "ship", note: "a passing verdict; census, QA record and models cleared the resolver" };
  },
  "COACH-1": (cwd, slug) => {
    const spent = runTrials(cwd, slug).some((t) => t.status === "reverted" || t.status === "crash" || t.attempt > 1)
      || runGates(cwd, slug).some((r) => r.gate === "L3" && r.status === "ok" && (r.decision === "loop" || r.decision === "stop"))
      || runGates(cwd, slug).some((r) => r.gate === "H" && r.status === "ok" && r.decision === "fix-findings");
    return spent ? { needs: "an attempt was spent or a round failed: there may be a lesson" } : { decision: "skip", note: "no attempt was spent and no round failed" };
  },
};

/** `{decision, note, verdict?}` when the kernel may answer, `{needs}` when only the gate agent may. */
export function mechanicalAnswer(cwd, slug, gate, { round = 1, verdict = null } = {}) {
  const answer = ANSWERS[gate];
  return answer ? answer(cwd, slug, { round, verdict }) : { needs: `GATE ${gate} has no mechanical answer` };
}
