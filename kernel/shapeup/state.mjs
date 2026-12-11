// state — what a run's files say right now: the plan, this run's trials and verdicts, and what is left to build.
// Reads only; every writer is elsewhere.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { projectProfile, localRoot, sharedRoot, breadboard as stagedBreadboard, gates as gatesPath, trials as trialsPath, resultsDir, runArgsPath, readRunId } from "./paths.mjs";
import { parseContract } from "../core/contract.mjs";
import { parsePlan, hasSlices, sliceIds, sliceDeps, sliceStates, traceVerdict } from "./plan.mjs";
import { readTrials } from "../core/t0.mjs";

export const readText = (p) => { try { return readFileSync(p, "utf8"); } catch { return null; } };
export const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

export const planText = (cwd, slug) => readText(join(sharedRoot(cwd, slug), "plan.md"));

/** The breadboard of a run: the copy staged when it opened, else the committed one; null when the pitch has none. */
export const readBreadboard = (cwd, slug) => readText(stagedBreadboard(cwd, slug)) ?? readText(join(sharedRoot(cwd, slug), "shaping", "breadboard.md"));

const ofRun = (cwd, slug) => { const id = readRunId(cwd, slug); return (r) => r && (!id || !r.run_id || r.run_id === id); };

/** The commands the project runs once per round over the whole tree (lint, typecheck, the full suite). */
export function roundChecks(cwd, slug) {
  const md = readText(projectProfile(cwd, slug));
  const v = md === null ? null : parseContract(md, { tables: {} }).round_checks;
  return (Array.isArray(v) ? v : v ? [v] : []).map((c) => String(c).trim()).filter(Boolean);
}

export const roundRecord = (cwd, slug, round) => join(localRoot(cwd, slug), "rounds", `checks-r${round}.json`);

/**
 * Why round R's shared checks do not clear it, or null. Green means: every command the profile declares ran and
 * passed in this run, after the last slice was witnessed — a record older than a later attempt is about another tree.
 */
export function roundChecksProblem(cwd, slug, round) {
  const declared = roundChecks(cwd, slug);
  if (!declared.length) return null;
  const record = readJson(roundRecord(cwd, slug, round));
  const runId = readRunId(cwd, slug);
  if (!record || (runId && record.run_id !== runId)) return `the round checks have not run for round ${round} (run checks)`;
  const ran = new Set((record.results ?? []).map((r) => r.cmd));
  const missing = declared.filter((c) => !ran.has(c));
  if (missing.length) return `the round checks of round ${round} did not run: ${missing.join("; ")}`;
  const later = runTrials(cwd, slug).some((t) => t.round === round && Date.parse(t.at ?? "") > Date.parse(record.at));
  if (later) return `a slice was witnessed after the round checks of round ${round}: run them again`;
  const red = record.results.filter((r) => !r.pass).map((r) => r.cmd);
  return red.length ? `round checks red in round ${round}: ${red.join("; ")}` : null;
}

/** What `plan check` reads besides the plan itself. */
export const planInputs = (cwd, slug) => ({ breadboard: readBreadboard(cwd, slug), roundChecks: roundChecks(cwd, slug) });

/** This run's T0 trial rows. */
export const runTrials = (cwd, slug) => readTrials(trialsPath(cwd, slug)).filter(ofRun(cwd, slug));

/** This run's gate rows, in the order they were written. */
export function runGates(cwd, slug) {
  return String(readText(gatesPath(cwd, slug)) ?? "").split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(ofRun(cwd, slug));
}

/** The latest crossed Verdict gate of this run, or null. */
export const lastVerdict = (cwd, slug) => runGates(cwd, slug).filter((r) => r.gate === "L3" && r.status === "ok").at(-1) ?? null;

const isGreen = (t) => (t?.status === "kept" || t?.status === "rebased") && t.score?.fixtures_total > 0 && t.score.fixtures_passed === t.score.fixtures_total && t.score.db_probe !== 0;

/**
 * What round R still has to build. In round 1 every slice that is not green; in a later round also every slice the
 * previous verdict failed, which is green on its checks already and is not done until this round witnessed it again.
 * @returns {{ready: Array<{slice:string, attempt:number, operation:string}>, waiting: string[], exhausted: string[], done: string[]}}
 *   `waiting` is behind a slice that is not done; one behind an exhausted slice is listed under `exhausted` too.
 */
export function nextBuild(plan, trials, { round = 1, budget = 5, failed = [] } = {}) {
  const green = new Set(sliceStates(plan, trials).green);
  const rework = new Set(failed);
  const inRound = (id) => trials.filter((t) => t.scope_id === id && t.round === round);
  const isDone = (id) => green.has(id) && (!rework.has(id) || inRound(id).some(isGreen));
  const attempts = (id) => Math.max(0, ...inRound(id).map((t) => t.attempt ?? 0));
  const dead = (id, seen = new Set()) => !isDone(id) && !seen.has(id)
    && (attempts(id) >= budget || sliceDeps(plan, id).some((d) => dead(d, seen.add(id))));
  const out = { ready: [], waiting: [], exhausted: [], done: [] };
  for (const id of sliceIds(plan)) {
    if (isDone(id)) out.done.push(id);
    else if (dead(id)) out.exhausted.push(id);
    else if (sliceDeps(plan, id).some((d) => !isDone(d))) out.waiting.push(id);
    else out.ready.push({ slice: id, attempt: attempts(id) + 1, operation: rework.has(id) ? "fix" : "execute" });
  }
  return out;
}

/** {@link nextBuild} for a run on disk, or null when it has no sliced plan. */
export function buildState(cwd, slug, round = 1) {
  const md = planText(cwd, slug);
  const plan = md === null ? null : parsePlan(md);
  if (!plan || !hasSlices(plan)) return null;
  let failed = [];
  if (round > 1) {
    const verdict = readJson(join(resultsDir(cwd, slug), `evaluate-r${round - 1}.json`))?.verdict;
    const { failed: traced, unbuilt } = traceVerdict(plan, verdict);
    // No verdict (the build or launch was red, so nobody judged) and a failure that lands on no slice are both
    // failures nobody can address, so every slice answers for them.
    // A red shared check names no slice either, whatever the judge said.
    const shared = readJson(roundRecord(cwd, slug, round - 1));
    const red = shared?.results?.some((r) => !r.pass) ?? false;
    failed = !verdict || red || traced.some((f) => !f.slice) || (verdict.overall === "FAIL" && !traced.length) ? sliceIds(plan) : [...traced.map((f) => f.slice), ...unbuilt];
  }
  const budget = readJson(runArgsPath(cwd, slug))?.budgets?.attemptBudget ?? 5;
  return nextBuild(plan, runTrials(cwd, slug), { round, budget, failed });
}
