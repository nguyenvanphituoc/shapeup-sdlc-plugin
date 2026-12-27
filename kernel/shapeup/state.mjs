// state — what a run's files say right now: the plan, this run's trials and verdicts, and what is left to build.
// Reads only; every writer is elsewhere.
import { readFileSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { projectProfile, localRoot, sharedRoot, breadboard as stagedBreadboard, gates as gatesPath, receipt, trials as trialsPath, resultsDir, runArgsPath, readRunId } from "./paths.mjs";
import { parseContract } from "../core/contract.mjs";
import { parsePlan, hasSlices, sliceIds, sliceDeps, sliceStates, slowChecks, traceVerdict, casePictures } from "./plan.mjs";
import { readTrials } from "../core/t0.mjs";
import { treeId } from "../core/ratchet.mjs";
import { LOCAL, SHARED } from "../lib/paths.mjs";

export const readText = (p) => { try { return readFileSync(p, "utf8"); } catch { return null; } };
export const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

export const planText = (cwd, slug) => readText(join(sharedRoot(cwd, slug), "plan.md"));

/** The breadboard of a run: the copy staged when it opened, else the committed one; null when the pitch has none. */
export const readBreadboard = (cwd, slug) => readText(stagedBreadboard(cwd, slug)) ?? readText(join(sharedRoot(cwd, slug), "shaping", "breadboard.md"));

const ofRun = (cwd, slug) => { const id = readRunId(cwd, slug); return (r) => r && (!id || !r.run_id || r.run_id === id); };

/** The commands run once per round over the whole tree: the profile's `round_checks`, and the plan's `design_check`. */
export function roundChecks(cwd, slug) {
  const md = readText(projectProfile(cwd, slug));
  const v = md === null ? null : parseContract(md, { tables: {} }).round_checks;
  const plan = planText(cwd, slug);
  const look = plan === null ? null : parsePlan(plan).design_check;
  const all = [...(Array.isArray(v) ? v : [v]), look].map((c) => String(c ?? "").trim()).filter(Boolean);
  return [...new Set(all)];
}

/** The slow checks the plan's cases name (`runs: round`), each with the slices it proves. */
export function planSlowChecks(cwd, slug) {
  const md = planText(cwd, slug);
  return md === null ? [] : slowChecks(parsePlan(md));
}

/** Everything a round runs once: the project's own whole-tree checks, then the plan's slow ones. */
export const onceARound = (cwd, slug) => [...new Set([...roundChecks(cwd, slug), ...planSlowChecks(cwd, slug).map((c) => c.cmd)])];

/** The code on disk as one id, the workflow's own two folders left out. */
export const codeId = (cwd) => treeId(cwd, [LOCAL, SHARED]);

/**
 * Whether round R's recorded checks may stand in for running them again: recorded by this run, all green, and over
 * the code that is on disk now. Anything unknown is a no.
 * @returns {{holds: boolean, reason: (string|null), record: (object|null)}}
 */
export function roundEvidence(cwd, slug, round) {
  const record = readJson(roundRecord(cwd, slug, round));
  const no = (reason) => ({ holds: false, reason, record });
  if (!onceARound(cwd, slug).length) return no("nothing is declared to run once a round");
  const problem = roundChecksProblem(cwd, slug, round);
  if (problem) return no(problem);
  if (!record.code) return no("the code the checks ran over was not identified (no git, or the checks changed files)");
  return record.code === codeId(cwd) ? { holds: true, reason: null, record } : no("the code changed after the checks ran");
}

export const roundRecord = (cwd, slug, round) => join(localRoot(cwd, slug), "rounds", `checks-r${round}.json`);

/**
 * Why round R's shared checks do not clear it, or null. Green means: every command the profile declares ran and
 * passed in this run, after the last slice was witnessed — a record older than a later attempt is about another tree.
 */
export function roundChecksProblem(cwd, slug, round) {
  const declared = onceARound(cwd, slug);
  if (!declared.length) return null;
  const record = readJson(roundRecord(cwd, slug, round));
  const runId = readRunId(cwd, slug);
  if (!record || (runId && record.run_id !== runId)) return `the round checks have not run for round ${round} (run checks)`;
  const red = record.results.filter((r) => !r.pass).map((r) => r.cmd);
  if (red.length) return `round checks red in round ${round}: ${red.join("; ")}`;
  const ran = new Set((record.results ?? []).map((r) => r.cmd));
  const missing = declared.filter((c) => !ran.has(c));
  if (missing.length) return `the round checks of round ${round} did not run: ${missing.join("; ")}`;
  const later = runTrials(cwd, slug).some((t) => t.round === round && Date.parse(t.at ?? "") > Date.parse(record.at));
  return later ? `a slice was witnessed after the round checks of round ${round}: run them again` : null;
}

/** Each picture the plan names: whether it is on disk, and whether this run wrote it (a committed reference was not). */
export function planPictures(cwd, slug) {
  const md = planText(cwd, slug);
  if (md === null) return [];
  const since = Date.parse(readJson(receipt(cwd, slug))?.started_at ?? "");
  return casePictures(parsePlan(md)).map((p) => {
    let at = null; try { at = statSync(resolve(cwd, p.picture)).mtimeMs; } catch { /* not drawn */ }
    return { ...p, there: at !== null, written: at !== null && at >= since };
  });
}

/** The pictures on disk that a verdict does not list as opened. A directory counts as opened by any file in it. */
export function unopenedPictures(cwd, slug, verdict) {
  const opened = (Array.isArray(verdict?.pictures) ? verdict.pictures : []).map((p) => resolve(cwd, String(p)));
  return [...new Set(planPictures(cwd, slug).filter((p) => p.there).map((p) => p.picture))]
    .filter((p) => { const at = resolve(cwd, p); return !opened.some((o) => o === at || o.startsWith(`${at}${sep}`)); });
}

/** What `plan check` reads besides the plan itself. */
export const planInputs = (cwd, slug) => ({ breadboard: readBreadboard(cwd, slug), roundChecks: roundChecks(cwd, slug) });

/** This run's slice-check trial rows. */
export const runTrials = (cwd, slug) => readTrials(trialsPath(cwd, slug)).filter(ofRun(cwd, slug));

/** This run's gate rows, in the order they were written. */
export function runGates(cwd, slug) {
  return String(readText(gatesPath(cwd, slug)) ?? "").split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(ofRun(cwd, slug));
}

/** The latest crossed Verdict gate of this run, or null. */
export const lastVerdict = (cwd, slug) => runGates(cwd, slug).filter((r) => r.gate === "L3" && r.status === "ok").at(-1) ?? null;

/** Whether a trial left its slice green. */
export const isGreen = (t) => (t?.status === "kept" || t?.status === "rebased") && t.score?.fixtures_total > 0 && t.score.fixtures_passed === t.score.fixtures_total && t.score.db_probe !== 0;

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

/** The slices the feedback note says have to change (`rebuild: S2`, or `none`). Null when it does not say or names one the plan has not. */
function toRebuild(cwd, slug, round, ids) {
  const named = /^\W*rebuild:(.*)$/im.exec(readText(join(localRoot(cwd, slug), "feedback", `r${round}.md`)) ?? "")?.[1].match(/[\w-]+/g);
  if (!named) return null;
  return named.join() === "none" ? [] : named.every((n) => ids.includes(n)) ? named : null;
}

/** The slices a round has not built: those with work left, and those its feedback note left as they are, which is a claim somebody has to read. */
export const unbuilt = (state) => (state ? [...state.ready.map((r) => r.slice), ...state.waiting, ...state.exhausted, ...state.left_alone.map((s) => `${s} (left as it is by the feedback note)`)] : []);

/** {@link nextBuild} for a run on disk, or null when it has no sliced plan. */
export function buildState(cwd, slug, round = 1) {
  const md = planText(cwd, slug);
  const plan = md === null ? null : parsePlan(md);
  if (!plan || !hasSlices(plan)) return null;
  let failed = [], could = [];
  if (round > 1) {
    const verdict = readJson(join(resultsDir(cwd, slug), `evaluate-r${round - 1}.json`))?.verdict;
    const { failed: traced, unbuilt: ungraded } = traceVerdict(plan, verdict);
    // No verdict (the build or launch was red, so nobody judged) and a failure that lands on no slice are both
    // failures nobody can address, so every slice answers for them.
    // A red whole-tree check names no slice either, whatever the judge said. A red slow check does: the slices whose
    // cases name it, and that is also why the round had no verdict.
    const shared = readJson(roundRecord(cwd, slug, round - 1));
    const red = (shared?.results ?? []).filter((r) => !r.pass).map((r) => r.cmd);
    const slow = new Map(planSlowChecks(cwd, slug).map((c) => [c.cmd, c.slices]));
    const owners = red.flatMap((cmd) => slow.get(cmd) ?? []);
    const unowned = red.some((cmd) => !slow.get(cmd)?.length);
    failed = (!verdict && !red.length) || unowned || traced.some((f) => !f.slice) || (verdict?.overall === "FAIL" && !traced.length) ? sliceIds(plan) : [...traced.map((f) => f.slice), ...(verdict ? ungraded : []), ...owners];
    const named = toRebuild(cwd, slug, round, sliceIds(plan));
    could = failed;
    if (named) failed = [...named, ...(verdict ? ungraded : [])];
  }
  const budget = readJson(runArgsPath(cwd, slug))?.budgets?.attemptBudget ?? 5;
  const state = nextBuild(plan, runTrials(cwd, slug), { round, budget, failed });
  // Only a green slice can be left alone. One that is red has its own checks to answer.
  return { ...state, left_alone: state.done.filter((id) => could.includes(id) && !failed.includes(id)) };
}
