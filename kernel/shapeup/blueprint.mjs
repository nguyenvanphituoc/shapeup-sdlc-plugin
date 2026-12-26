// blueprint — which step a run is on, read off its files and never remembered.
//
// `blueprint.json` holds the workflow as data: the steps in order, what each one runs, the gate it crosses and
// where each answer leads. This module holds the only code it may lean on, the predicates its `when` names. The
// file names a predicate and never spells one: an expression in the data would need a parser, a debugger and tests of
// its own. The first step whose predicate holds is the step the run is on, so a run killed anywhere resumes by asking.
//
// Read-only. It says what comes next; the fence and the gate resolver are still what refuse.
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { join, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { localRoot, sharedRoot, ordersDir, resultsDir, runArgsPath, receipt, report, projectProfile, hammerCensus, learnCandidates, openedOrders, knowledgeBaseDir } from "./paths.mjs";
import { openedPredicate } from "../core/order.mjs";
import { WORKER_ROLE } from "./gates.mjs";
import { review } from "./probation.mjs";
import { parsePlan, sliceIds, sliceDeps } from "./plan.mjs";
import { readJson, readText, planText, runGates, runTrials, buildState, onceARound, roundRecord, roundChecksProblem } from "./state.mjs";

export const BLUEPRINT = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "blueprint.json"), "utf8"));
export const stepsOf = (bp = BLUEPRINT) => bp.stages.flatMap((s) => s.steps);

const mtime = (p) => { try { return statSync(p).mtimeMs; } catch { return null; } };
const at = (row) => Date.parse(row?.at ?? "") || 0;
/** Whether a file is missing or was written before the row it has to answer. */
const staleSince = (path, row) => { const m = mtime(path); return m === null || m < at(row); };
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
    dispatch(stem) {
      const result = readJson(join(resultsDir(cwd, slug), `${stem}.json`));
      if (result) return result.status === "abandoned" ? "none" : "answered";
      const order = readJson(join(ordersDir(cwd, slug), `${stem}.json`));
      return !order ? "none" : isOpened(order) ? "in-flight" : "draft";
    },
    answered: (stem) => { const r = readJson(join(resultsDir(cwd, slug), `${stem}.json`)); return !!r && r.status !== "abandoned"; },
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

const crossed = (f, step) => !!f.last(step.gate);
const crossedInRound = (f, gate) => f.gates.some((r) => r.gate === gate && (r.round ?? 1) === f.round);
/** Whether round R's build is behind the run: closed, or judged without a close, which going back would only misdate. */
const buildClosed = (f) => crossedInRound(f, "L2") || crossedInRound(f, "L3");
const sinceVerdict = (f, gate) => { const g = f.gates; const v = g.findLastIndex((r) => r.gate === "L3"); return g.some((r, i) => i > v && r.gate === gate); };
const passed = (f) => ["pass", "not-evaluated"].includes(f.verdict?.verdict);
const feedbackFile = (f) => f.local("feedback", `r${f.round}.md`);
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
  "gate-open": (f, s) => !crossed(f, s),
  "gate-open-since-verdict": (f, s) => !sinceVerdict(f, s.gate),
  "round-gate-open": (f, s) => !crossedInRound(f, s.gate) && !crossedInRound(f, "L3"),
  "plan-missing": (f) => planText(f.cwd, f.slug) === null,
  "feedback-owed": (f) => f.round > 1 && !existsSync(feedbackFile(f)) && !roundHasOrder(f) && !buildClosed(f),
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

/** What the run does next: the step, and whatever a caller needs to act on it without reading anything else first. */
export function next(cwd, slug, opts = {}) {
  const f = facts(cwd, slug, opts);
  const step = stepFor(f);
  if (!step) return { step: null, reason: "no step of the workflow fits what is on disk" };
  // A plan that crossed its review and has no slices is a state nothing here can place, so it says so.
  if (step.id !== "ended" && f.last("L1")?.decision === "proceed" && planText(cwd, slug) !== null && f.build === null && !PREDICATES["run-stopped"](f)) return { step: null, reason: "the plan was reviewed and has no Slices table to build from" };
  const out = { step: step.id, runs: step.runs };
  if (step.per_round) out.round = f.round;
  for (const k of ["unit", "gate"]) if (step[k]) out[k] = step[k];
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

/** What is wrong with a blueprint, one line each: a name nothing answers to, a place nothing leads to. */
export function blueprintProblems(bp, { gates, units, payload, operations }) {
  const steps = stepsOf(bp), ids = steps.map((s) => s.id), out = [];
  const carried = new Set(steps.flatMap((s) => s.order?.payload ?? []));
  for (const p of Object.keys(payload)) if (!carried.has(p)) out.push(`payload field "${p}" is carried by no order`);
  const named = new Set([...steps.map((s) => s.when), ...bp.stages.map((s) => s.skip_when).filter(Boolean)]);
  for (const n of named) if (!Object.hasOwn(PREDICATES, n)) out.push(`no predicate is called "${n}"`);
  for (const p of Object.keys(PREDICATES)) if (!named.has(p)) out.push(`predicate "${p}" is used by no step`);
  for (const id of new Set(ids)) if (ids.filter((x) => x === id).length > 1) out.push(`step "${id}" is there twice`);
  if (steps.at(-1)?.when !== "always") out.push("the last step is conditional, so a run could have no next step");
  for (const s of steps.slice(0, -1)) if (s.when === "always") out.push(`step "${s.id}" always holds, so nothing after it is reached`);
  for (const s of steps) {
    if ((s.runs === "gate") !== !!s.gate) out.push(`step "${s.id}" runs ${s.runs} and names ${s.gate ? "a" : "no"} gate`);
    if (s.runs === "agent" && !s.order) out.push(`step "${s.id}" runs an agent and has no order`);
    if (s.runs === "gate" && !s.reads?.length) out.push(`step "${s.id}" gives its gate nothing to read`);
    if (s.order && !operations.includes(s.order.operation)) out.push(`step "${s.id}" orders "${s.order.operation}", which is no operation`);
    // With nothing allowed, frozen or its own, an order would arm a fence that holds nothing.
    if (s.order && !s.order.frozen?.length) out.push(`the order of step "${s.id}" freezes nothing`);
    for (const p of s.order?.payload ?? []) if (!Object.hasOwn(payload, p)) out.push(`step "${s.id}" carries "${p}", which nothing fills`);
    const { stem, allowed = [], frozen = [], own = [] } = s.order ?? {};
    for (const [, name] of [stem, ...allowed, ...frozen, ...own, ...(s.reads ?? []), ...(s.writes ?? []), ...(s.asks ?? [])].join(" ").matchAll(/<([^>]+)>/g)) if (!Object.hasOwn(PLACES, name)) out.push(`step "${s.id}" names <${name}>, which stands for nothing`);
    if (["agent", "loop"].includes(s.runs) && !units(s)) out.push(`step "${s.id}" names a unit that is not there: ${s.unit}`);
    if (!["gate", "none"].includes(s.runs) && !s.output) out.push(`step "${s.id}" has no output, so nothing says it is done`);
    for (const to of Object.values(s.answers ?? {})) if (!ids.includes(to)) out.push(`step "${s.id}" leads to "${to}", which is no step`);
    if (s.gate && String(Object.keys(s.answers ?? {}).sort()) !== String([...(gates[s.gate] ?? [])].sort())) out.push(`step "${s.id}" and gate ${s.gate} allow different answers`);
  }
  for (const g of Object.keys(gates)) if (steps.filter((s) => s.gate === g).length !== 1) out.push(`gate ${g} is crossed by ${steps.filter((s) => s.gate === g).length} steps`);
  return out;
}
