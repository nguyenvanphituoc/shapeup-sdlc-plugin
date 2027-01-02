// blueprint — which step a run is on, read off its files and never remembered.
//
// `blueprint.json` holds the workflow as data: the steps in order, what each one runs, the gate it crosses and
// where each answer leads. This module holds the only code it may lean on, the predicates its `when` names. The
// file names a predicate and never spells one: an expression in the data would need a parser, a debugger and tests of
// its own. The first step whose predicate holds is the step the run is on, so a run killed anywhere resumes by asking.
//
// Read-only. It says what comes next; the fence and the gate resolver are still what refuse.
import { existsSync, statSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { localRoot, sharedRoot, ordersDir, resultsDir, runArgsPath, receipt, report, projectProfile, hammerCensus, learnCandidates, openedOrders, knowledgeBaseDir } from "./paths.mjs";
import { openedPredicate } from "../core/order.mjs";
import { BLUEPRINT, stepsOf } from "./workflow.mjs";
import { WORKER_ROLE } from "./gates.mjs";
import { review } from "./probation.mjs";
import { parsePlan, sliceIds, sliceDeps } from "./plan.mjs";
import { readJson, readText, planText, runGates, runTrials, buildState, onceARound, roundRecord, roundChecksProblem } from "./state.mjs";

export { BLUEPRINT, stepsOf };

const at = (row) => Date.parse(row?.at ?? "") || 0;
/** Whether a file is missing or was written before the row it has to answer. */
const staleSince = (path, row) => { try { return statSync(path).mtimeMs < at(row); } catch { return true; } };
/** The answers after which a run only has its ending left. */
const STOPS = ["abort", "hold"];

/** The attempt that would build a green slice again in this round: the one after its last trial. */
export const repairOf = (f, slice) => ({ slice, operation: "fix", repair: true,
  attempt: 1 + Math.max(0, ...runTrials(f.cwd, f.slug).filter((t) => t.scope_id === slice && t.round === f.round).map((t) => t.attempt ?? 0)) });

/**
 * What the trials alone do not say. A green slice with an order written for one more attempt is being repaired: it is
 * work again until that is checked. A slice whose last attempt came back `escalated` is not done, whatever its checks
 * say: it is held until its question is settled, by an order for one more attempt or by a note saying it stays as it is.
 * What depends on either waits, because a dependent slice may share its files.
 */
function withRepairs(f, build) {
  if (!build) return build;
  const { slug, round } = f, stem = (slice, a) => `${slice}-r${round}-a${a}`;
  const ordered = (r) => f.dispatch(stem(r.slice, r.attempt)) !== "none";
  const later = [...build.ready.map((r) => r.slice), ...build.done].map((slice) => repairOf(f, slice));
  const escalated = later.filter((r) => !ordered(r) && f.result(stem(r.slice, r.attempt - 1))?.status === "escalated" && !existsSync(f.local("build", `${stem(r.slice, r.attempt - 1)}.md`)))
    .map((r) => ({ slice: r.slice, stem: stem(r.slice, r.attempt - 1), note: inProject(f.cwd, f.local("build", `${stem(r.slice, r.attempt - 1)}.md`)) }));
  const repairs = later.filter((r) => build.done.includes(r.slice) && ordered(r));
  const held = new Set(escalated.map((e) => e.slice)), open = new Set([...held, ...repairs.map((r) => r.slice)]);
  const plan = open.size ? parsePlan(planText(f.cwd, slug)) : null;
  const behind = (r) => open.size > 0 && ["none", "draft"].includes(f.dispatch(stem(r.slice, r.attempt))) && sliceDeps(plan, r.slice).some((d) => open.has(d));
  const ready = build.ready.filter((r) => !held.has(r.slice));
  return { ...build, escalated, ready: [...ready.filter((r) => !behind(r)), ...repairs], waiting: [...build.waiting, ...ready.filter(behind).map((r) => r.slice)], done: build.done.filter((s) => !open.has(s)) };
}

/** What a run's files say, gathered once, so that every predicate reads the same moment. */
export function facts(cwd, slug, { escalate = false } = {}) {
  const rows = runGates(cwd, slug);
  const gates = rows.filter((r) => ["ok", "abort"].includes(r.status)); // answered; an `ask` row is a refusal
  const last = (g) => gates.filter((r) => r.gate === g).at(-1) ?? null;
  // One round per failed verdict and one for a finding sent back. By round, not by row: a gate answered twice is one round.
  const loops = new Set(gates.filter((r) => r.gate === "L3" && r.decision === "loop").map((r) => r.round ?? 1)).size;
  const round = 1 + loops + gates.filter((r) => r.gate === "H" && r.decision === "fix-findings").length;
  const args = readJson(runArgsPath(cwd, slug)) ?? {};
  const isOpened = openedPredicate(openedOrders(cwd, slug));
  const local = (...p) => join(localRoot(cwd, slug), ...p);
  return {
    cwd, slug, rows, gates, last, round, args, escalate, local,
    receipt: existsSync(receipt(cwd, slug)),
    closed: readJson(local("close.json")),
    verdict: last("L3"),
    result: (stem) => readJson(join(resultsDir(cwd, slug), `${stem}.json`)),
    /** A dispatch by its order's file name: `none`, `draft`, `in-flight`, or `answered`. A marker nobody wrote as an answer is `none`. */
    // A worker may save a `partial` result as it goes. While a file it names is not there, it was cut off and not done.
    dispatch(stem) {
      const result = readJson(join(resultsDir(cwd, slug), `${stem}.json`));
      const cutOff = result?.status === "partial" && result.artifacts?.some((a) => ![cwd, local()].some((d) => existsSync(join(d, a))));
      if (result && !cutOff) return result.status === "abandoned" ? "none" : "answered";
      const order = readJson(join(ordersDir(cwd, slug), `${stem}.json`));
      return !order ? "none" : isOpened(order) ? "in-flight" : "draft";
    },
    answered(stem) { return this.dispatch(stem) === "answered"; },
    get build() { return (this._build ??= { v: withRepairs(this, buildState(cwd, slug, round)) }).v; },
    get checks() {
      if (!onceARound(cwd, slug).length) return "none";
      if (!roundChecksProblem(cwd, slug, round)) return "green";
      const record = readJson(roundRecord(cwd, slug, round));
      const later = runTrials(cwd, slug).some((t) => t.round === round && at(t) > at(record));
      return record && !later && record.results?.some((r) => !r.pass) ? "red" : "unrun";
    },
  };
}

/** A path as the project spells it: relative to its root, with forward slashes. */
export const inProject = (cwd, p) => relative(cwd, p).split(sep).join("/");

/** The report the judge wrote for this round, or the result that carries its verdict. */
export function evalReport(f) {
  const result = join(resultsDir(f.cwd, f.slug), `evaluate-r${f.round}.json`);
  const path = readJson(result)?.verdict?.report_path;
  if (path && existsSync(join(f.cwd, path))) return path;
  return existsSync(result) ? inProject(f.cwd, result) : null;
}

/** What a `<name>` in the blueprint stands for; one with no value here leaves its entry out. */
export const PLACES = {
  run: (f) => inProject(f.cwd, localRoot(f.cwd, f.slug)),
  spec: (f) => inProject(f.cwd, sharedRoot(f.cwd, f.slug)),
  kb: (f) => inProject(f.cwd, knowledgeBaseDir(f.cwd)),
  R: (f) => f.round,
  "eval-report": evalReport,
  slice: (f, s) => s.slice ?? sliceIds(parsePlan(planText(f.cwd, f.slug) ?? "")),
  A: (f, s) => s.attempt,
  "slice-files": (f, s) => s.files,
};

/** Fill a list of templates. A name that stands for several things gives one entry for each. */
export const fill = (f, templates, scope = {}) => templates.flatMap((t) => [...t.matchAll(/<([^>]+)>/g)].reduce((made, [tag, name]) => {
  const v = PLACES[name](f, scope);
  return v === null || v === undefined ? [] : [v].flat().flatMap((x) => made.map((m) => m.replaceAll(tag, String(x))));
}, [t]));

const crossedInRound = (f, gate) => f.gates.some((r) => r.gate === gate && (r.round ?? 1) === f.round);
/** Whether round R's build is behind the run: closed, or judged without a close, which going back would only misdate. */
const buildClosed = (f) => crossedInRound(f, "L2") || crossedInRound(f, "L3");
const sinceVerdict = (f, gate) => { const g = f.gates; const v = g.findLastIndex((r) => r.gate === "L3"); return g.some((r, i) => i > v && r.gate === gate); };
const passed = (f) => ["pass", "not-evaluated"].includes(f.verdict?.verdict);
/** The loop's own build and launch of the round, on the first line of its note: `green`, `red`, or null when there is none. */
const launched = (f) => { const t = readText(f.local("build", `r${f.round}.md`)); return t === null ? null : /^\W*red\b/i.test(t) ? "red" : "green"; };
const roundHasOrder = (f) => { try { return readdirSync(ordersDir(f.cwd, f.slug)).some((n) => new RegExp(`-r${f.round}-a\\d+\\.json$`).test(n)); } catch { return false; } };

/** Every name a `when` or a `skip_when` may carry. */
export const PREDICATES = {
  "always": () => true,
  "run-closed": (f) => !!f.closed,
  // Opened is the receipt and the profile: the commands every later check runs are read from it.
  "run-not-open": (f) => !f.receipt || (!f.gates.length && !existsSync(projectProfile(f.cwd, f.slug))),
  "run-stopped": (f) => f.escalate || f.gates.some((r) => STOPS.includes(r.decision) && f.last(r.gate) === r),
  "gate-open": (f, s) => !f.last(s.gate),
  "gate-open-since-verdict": (f, s) => !sinceVerdict(f, s.gate),
  "round-gate-open": (f, s) => !crossedInRound(f, s.gate) && !crossedInRound(f, "L3"),
  "plan-missing": (f) => planText(f.cwd, f.slug) === null,
  "feedback-owed": (f) => f.round > 1 && !existsSync(f.local("feedback", `r${f.round}.md`)) && !roundHasOrder(f) && !buildClosed(f),
  // A round whose build is closed is never reopened from here: what fails after it belongs to the next round.
  "slices-open": (f) => !buildClosed(f) && (f.build?.ready.length > 0 || f.build?.escalated.length > 0),
  "round-checks-unrun": (f) => !buildClosed(f) && f.checks === "unrun",
  "round-unlaunched": (f) => !buildClosed(f) && f.checks !== "red" && launched(f) === null,
  "round-unjudged": (f) => !f.args.noEval && !crossedInRound(f, "L3") && f.checks !== "red" && launched(f) !== "red" && !f.answered(`evaluate-r${f.round}`),
  "hunt-undecided": (f) => passed(f) && !f.last("QA"),
  "hunt-owed": (f) => passed(f) && f.last("QA")?.decision === "run" && !f.answered("hunt"),
  "census-stale": (f) => !sinceVerdict(f, "H") && staleSince(hammerCensus(f.cwd, f.slug), f.verdict),
  "report-stale": (f) => !sinceVerdict(f, "L4") && staleSince(report(f.cwd, f.slug), f.last("H")),
  "candidates-missing": (f) => !f.last("COACH-1") && !existsSync(learnCandidates(f.cwd, f.slug)),
  // A lesson to file, or a rule whose probation this run settles: both write the table, under the same order.
  "lesson-unfiled": (f) => !!f.last("COACH-1") && !f.answered("learn") && (f.last("COACH-1").decision === "file" || review(f.cwd, f.slug).some((r) => r.to)),
};

/** The step a set of facts is on, or null when no predicate holds. */
export function stepFor(f, bp = BLUEPRINT) {
  for (const stage of bp.stages) {
    if (stage.skip_when && PREDICATES[stage.skip_when](f)) continue;
    const step = stage.steps.find((s) => PREDICATES[s.when](f, s));
    if (step) return step;
  }
  return null;
}

/** The latest sign-off row decides, a refused one included: the close reads it the same way. */
const signedOff = (f) => { const r = f.rows.filter((x) => x.gate === "L4").at(-1); return r?.status === "ok" && r.decision === "ship"; };
const ending = (f) => (signedOff(f) && !f.escalate ? "shipped" : f.gates.some((r) => r.decision === "abort") ? "aborted" : "escalated");

/** How often one judge or hunter order may be handed out again after it came back with no answer. */
export const RETRY_LIMIT = 2;

/** Where the replaced attempts of one order are kept, inside the run's archive. */
export const retryDir = (cwd, slug, runId, stem, n) => join(localRoot(cwd, slug), "archive", runId, `${stem}-escalated-${n}`);

/**
 * The judge's or the hunter's order that came back asking instead of answering, or null. A result that carries a grade
 * is not one, whatever its status says: handing that out again would be asking for a second opinion.
 */
export function heldDispatch(f, stem) {
  const result = f.result(stem);
  if (result?.status !== "escalated" || result.verdict?.overall) return null;
  const runId = readJson(receipt(f.cwd, f.slug))?.run_id ?? "run";
  let used = 0;
  while (existsSync(retryDir(f.cwd, f.slug, runId, stem, used + 1))) used++;
  return { stem, question: [result.deviations].flat()[0] ?? null, retries_left: Math.max(0, RETRY_LIMIT - used) };
}

/** What the run does next: the step, and whatever a caller needs to act on it without reading anything else first. */
export function next(cwd, slug, opts = {}) {
  const f = facts(cwd, slug, opts);
  const step = stepFor(f);
  if (!step) return { step: null, reason: "no step of the workflow fits what is on disk" };
  // A plan that crossed its review and has no slices is a state nothing here can place, so it says so.
  if (step.id !== "ended" && f.last("L1")?.decision === "proceed" && planText(cwd, slug) !== null && f.build === null && !PREDICATES["run-stopped"](f)) return { step: null, reason: "the plan was reviewed and has no Slices table to build from" };
  const out = { step: step.id, runs: step.runs };
  if (step.per_round) out.round = f.round;
  for (const k of ["unit", "gate", "name", "goal"]) if (step[k]) out[k] = step[k];
  // The model the launch record asked for: an agent started without one runs on the session's.
  const { models = {} } = f.args, model = step.gate ? models.eval ?? models.exec : models[WORKER_ROLE[step.unit]];
  if (model) out.model = model;
  if (step.answers) out.answers = Object.keys(step.answers);
  if (step.output) out.output = step.output.replaceAll("<R>", String(f.round));
  if (step.reads && !step.order) {
    // What the step reads: the paths that are there, and those that are not.
    const paths = fill(f, step.reads.map((p) => p.replace("/**", "")));
    out.read = [...paths, ...fill(f, step.gate ? ["<run>/override.md"] : [])].filter((p) => existsSync(join(cwd, p)));
    out.absent = paths.filter((p) => !out.read.includes(p));
  }
  if (step.gate) {
    out.ask = fill(f, step.asks ?? []).map((c) => `${c} --slug ${slug}`);
    out.rounds = { used: f.round, budget: f.args.budgets?.maxRounds ?? null };
  }
  // A judge or a hunter that asked instead of answering counts as answered above; the loop has to be told.
  const asked = step.gate === "L3" ? `evaluate-r${f.round}` : step.id === "census" ? "hunt" : null;
  const held = asked && heldDispatch(f, asked);
  if (held) out.held = held;
  if (step.id === "ended") Object.assign(out, { status: f.closed.status, cause: f.closed.cause ?? null });
  if (step.id === "close") out.status = ending(f);
  if (step.id === "build") {
    const max = f.args.maxParallelScopes ?? 4;
    const todo = f.build.ready.map((s) => { const [stem] = fill(f, [step.order.stem], s); return { ...s, stem, state: f.dispatch(stem) }; });
    const flying = todo.filter((s) => s.state === "in-flight");
    // An answered attempt the ledger has no trial of is one whose slice check was never run.
    out.check = todo.filter((s) => s.state === "answered");
    out.dispatch = todo.filter((s) => ["none", "draft"].includes(s.state)).slice(0, Math.max(0, max - flying.length));
    out.in_flight = flying.map((s) => s.stem);
    out.escalated = f.build.escalated;
    out.waiting = f.build.waiting;
    out.exhausted = f.build.exhausted;
    if (!out.check.length && !out.dispatch.length && !out.escalated.length) out.wait = true;
  } else if (step.order) {
    const [stem] = fill(f, [step.order.stem]);
    out.stem = stem;
    if (step.runs === "agent" && f.dispatch(stem) === "in-flight") Object.assign(out, { in_flight: [stem], wait: true });
  }
  return out;
}
