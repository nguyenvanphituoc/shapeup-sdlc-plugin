// plan — the one planning artifact, `shapeup/<slug>/plan.md`, and every rule the kernel can read off it.
//
// Five tables: what was asked (Requirements), how each clause behaves at its edges (Cases), what the user
// touches and what that calls (Flows), what gets built in which files and in what order (Slices), and what
// could sink it (Risks). One rule runs through them: an absence is stated, `n/a: <reason>`, never left blank.
//
// Pure over its inputs. Nothing here reads the disk or exits.
import { parseContract, unreadableReason } from "../core/contract.mjs";
import { LOCAL } from "../lib/paths.mjs";
import { SURFACE_KINDS, profileSurfaces, profileSeeds } from "./profile.mjs";

/** Every requirement answers each of these, with a runnable check or a stated reason it does not apply. */
export const CASE_KINDS = ["happy", "boundary", "invalid", "state", "failure"];

export const PLAN_TABLES = { requirements: "Requirements", cases: "Cases", flows: "Flows", slices: "Slices", risks: "Risks" };
const SIGNATURES = {
  requirements: ["req", "clause"], cases: ["case", "req", "kind"], flows: ["place", "affordance"],
  slices: ["slice", "reqs", "files"], risks: ["risk", "answer"],
};

// A list written without its brackets arrives as one string, and each name may carry a code span: both are read as
// the names the author meant, so a slice never ends up owning one file called "a.mjs, b.mjs".
const list = (v) => (v === undefined || v === null || v === "" ? [] : Array.isArray(v) ? v : String(v).split(",")).map((x) => String(x).trim().replace(/^`+|`+$/g, "")).filter(Boolean);
const text = (v) => (Array.isArray(v) ? v.join(", ") : String(v ?? "")).trim();
const NA = /^n\/a\b/i;
/** `n/a: <reason>` — an `n/a` with nothing after it says nothing, and is not accepted. */
const reasoned = (v) => /^n\/a\s*:\s*\S/i.test(text(v));
/** `runs: round` on a case: its check is slow, so it runs once per round and not at every attempt of a slice. */
const perRound = (c) => /^round$/i.test(text(c.runs));
const blankish = (v) => !text(v) || /^(—|-|tbd|todo|\?)$/i.test(text(v));

// An expected value is often exactly what the cell reader treats as "nothing": an empty string, null. In the `given`
// and `expect` columns of Cases they are what the case says, so there they are kept as words. Everywhere else an
// empty cell stays empty: a risk answered `~` is open, and a check of `null` is no check.
const LITERAL_EMPTY = /^\s*(`?)(''|""|null|~)\1\s*$/;
function keepLiterals(md) {
  let inCases = false, columns = null;
  return String(md).split("\n").map((line) => {
    const heading = line.match(/^#{1,6}\s+(.*?)\s*$/);
    if (heading) { inCases = heading[1] === PLAN_TABLES.cases; columns = null; return line; }
    if (!inCases || !line.trim().startsWith("|")) return line;
    const cells = line.split(/(?<!\\)\|/);
    if (!columns) { columns = cells.map((c, i) => (/^(given|expect)$/i.test(c.trim()) ? i : -1)).filter((i) => i >= 0); return line; }
    for (const i of columns) { const m = cells[i]?.match(LITERAL_EMPTY); if (m) cells[i] = ` literal ${m[2]} `; }
    return cells.join("|");
  }).join("\n");
}

/** Parse a plan's markdown. */
export const parsePlan = (md) => parseContract(keepLiterals(md), { tables: PLAN_TABLES, signatures: SIGNATURES });

/** The risks that still have neither an answer nor a recorded cut: what keeps Plan Review from answering itself. */
export function openRisks(plan) {
  return list_(plan.risks).filter((r) => !NA.test(text(r.risk)) && blankish(r.answer) && blankish(r.cut)).map((r) => text(r.risk));
}
const list_ = (v) => (Array.isArray(v) ? v : []);

/** Slice id → every slice it depends on, directly or not; `cycle` names one slice on a cycle, or null. */
function closure(slices) {
  const direct = new Map(slices.map((s) => [text(s.slice), list(s.depends_on).filter((d) => !NA.test(d))]));
  const all = new Map();
  let cycle = null;
  const walk = (id, seen) => {
    if (all.has(id)) return all.get(id);
    if (seen.has(id)) { cycle = id; return new Set(); }
    seen.add(id);
    const out = new Set();
    for (const d of direct.get(id) ?? []) { out.add(d); for (const e of walk(d, seen)) out.add(e); }
    seen.delete(id);
    all.set(id, out);
    return out;
  };
  for (const id of direct.keys()) walk(id, new Set());
  return { direct, all, cycle };
}

// SCREENS. A place names the states it can be in and what can lie over it, and a case names what it draws. The kernel
// matches the names; whether the picture really shows them is for whoever opens it.
// A cell may name several places ("P1, P2"): each is one of them. A place without an id is named by its whole cell.
const placeKeys = (v) => (text(v).match(/\bP\d+(?:\.\d+)*\b/gi) ?? [text(v)]).map((k) => k.toLowerCase());
// A note in brackets and a code span are not part of a name; "none (why)" names nothing.
const names = (v) => {
  const s = text(v).replace(/\([^()]*\)/g, "").replace(/`/g, "").trim();
  return blankish(s) || NA.test(s) || /^none$/i.test(s) ? [] : list(s).flatMap((x) => x.split("+")).map((x) => x.trim().toLowerCase()).filter(Boolean);
};
/** `shows`: "P1: empty, error + toast; P2" → each place with the names drawn on it. */
const shown = (v) => text(v).split(";").filter((part) => !blankish(part)).flatMap((part) => {
  const [place, ...rest] = part.split(":");
  return placeKeys(place).map((key) => ({ place: key, names: names(rest.join(":")) }));
});

/** The Places table of a breadboard, when it says states or overlays: its rows keyed like the plan's places. */
function breadboardPlaces(md) {
  let columns = null;
  return String(md ?? "").split("\n").flatMap((line) => {
    if (!line.trim().startsWith("|")) { columns = null; return []; }
    const cells = line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim());
    if (!columns) { columns = cells.map((c) => c.toLowerCase()); return []; }
    const at = (name) => cells[columns.indexOf(name)];
    if (!columns.includes("place") || !(columns.includes("states") || columns.includes("over it"))) return [];
    const id = cells.find((c) => /^P\d+(\.\d+)*$/i.test(c));
    return id ? [{ place: id, states: at("states"), over_it: at("over it") }] : [];
  });
}

function screenProblems(plan, flows, breadboard, bad) {
  const places = new Map();
  for (const f of flows) {
    if (blankish(f.place) || NA.test(text(f.place))) continue;
    const keys = placeKeys(f.place);
    for (const k of keys) if (!places.has(k)) places.set(k, { label: keys.length > 1 ? k.toUpperCase() : text(f.place), names: new Set() });
  }
  for (const row of [...flows, ...breadboardPlaces(breadboard)]) {
    for (const k of placeKeys(row.place)) for (const n of [...names(row.states), ...names(row.over_it)]) places.get(k)?.names.add(n);
  }
  const drawn = [];
  for (const c of list_(plan.cases)) {
    if (blankish(c.picture) || NA.test(text(c.check)) || blankish(c.check)) continue;
    if (NA.test(text(c.picture)) && !reasoned(c.picture)) bad("case-picture", `case ${text(c.case)} has a picture "n/a" without its reason`);
    else drawn.push(...shown(c.shows));
  }
  const cuts = list_(plan.risks).filter((r) => !blankish(r.cut)).map((r) => `${text(r.risk)} ${text(r.cut)}`.toLowerCase());
  const word = (s) => new RegExp(`(?<![\\w.])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w]|\\.\\w)`);
  for (const [key, { label, names: all }] of places) {
    const mine = drawn.filter((d) => d.place === key);
    if (!mine.length) bad("place-unseen", `no case draws ${label}: name it in the \`shows\` cell of a case that runs and has a \`picture\` (the file its check writes, or "n/a: <reason>" where it cannot be drawn)`);
    for (const n of all) {
      if (mine.some((d) => d.names.includes(n)) || cuts.some((c) => word(key).test(c) && word(n).test(c))) continue;
      bad("state-unseen", `${label} can be "${n}" and no case draws it: add it to the \`shows\` of a case with a picture, or cut it under Risks naming ${label} and "${n}"`);
    }
  }
}

/**
 * Everything wrong with a plan.
 * @param {string} md - The plan's markdown.
 * @param {{breadboard?: (string|null), roundChecks?: string[], profile?: (object|null)}} [inputs] - The breadboard the pitch was shaped with, when
 *   there is one, the commands the project already runs once per round, and the parsed project profile.
 * @returns {Array<{rule:string, detail:string}>} [] when the plan is well formed.
 */
export function planProblems(md, { breadboard = null, roundChecks = [], profile = null } = {}) {
  const plan = parsePlan(md);
  const out = [];
  const bad = (rule, detail) => out.push({ rule, detail });

  for (const [field, heading] of Object.entries(PLAN_TABLES)) {
    if (!list_(plan[field]).length) bad("table-missing", `no rows under "## ${heading}"; a table that does not apply holds one row starting "n/a: <reason>"`);
  }
  const unreadable = unreadableReason(plan);
  if (unreadable) bad("table-unreadable", unreadable);
  const reqs = list_(plan.requirements), cases = list_(plan.cases), flows = list_(plan.flows), slices = list_(plan.slices);

  const reqIds = new Set();
  for (const r of reqs) {
    const id = text(r.req);
    if (!/^REQ-[\w.-]+$/.test(id)) bad("req-id", `a requirement's first cell is its id alone (REQ-<n>), got "${id}"`);
    else if (reqIds.has(id)) bad("req-id", `${id} is listed twice`);
    else if (blankish(r.clause)) bad("req-clause", `${id} states no clause`);
    reqIds.add(id);
  }

  const caseIds = new Set();
  for (const c of cases) {
    const id = text(c.case), req = text(c.req), kind = text(c.kind);
    if (!id || caseIds.has(id)) bad("case-id", `every case has its own id; "${id}" is empty or repeated`);
    caseIds.add(id);
    if (!reqIds.has(req)) bad("case-req", `case ${id} names ${req || "no requirement"}, which is not in Requirements`);
    if (!CASE_KINDS.includes(kind)) bad("case-kind", `case ${id} has kind "${kind}"; the kinds are ${CASE_KINDS.join(", ")}`);
    if (blankish(c.check) || (NA.test(text(c.check)) && !reasoned(c.check))) bad("case-check", `case ${id} needs a runnable check, or "n/a: <reason>"`);
    else if (!NA.test(text(c.check)) && blankish(c.expect)) bad("case-check", `case ${id} runs a check and does not say what it expects`);
  }
  // One command runs in one place: marked slow in one row and not in another, it would still run at every attempt.
  const marked = new Map();
  for (const c of cases) {
    if (text(c.runs) && !/^(slice|round)$/i.test(text(c.runs))) bad("case-runs", `case ${text(c.case)} has runs "${text(c.runs)}"; leave it empty, or write "round" for a slow check that runs once per round`);
    if (NA.test(text(c.check)) || blankish(c.check)) continue;
    const seen = marked.get(text(c.check));
    if (seen !== undefined && seen !== perRound(c)) bad("case-runs", `"${text(c.check)}" is marked "runs: round" in one case and not in another (${text(c.case)}): mark every case that names it`);
    marked.set(text(c.check), perRound(c));
  }
  // What runs once per round over the whole tree is not any case's own check: repeated per case it runs once per
  // slice per attempt, which is where a build spends its waiting.
  const squash = (c) => String(c).trim().replace(/\s+/g, " ");
  const once = new Set(roundChecks.map(squash));
  for (const c of cases) {
    const repeated = text(c.check).split(/&&|;/).map(squash).filter((part) => once.has(part));
    if (repeated.length) bad("case-round-check", `case ${text(c.case)} runs "${repeated[0]}", which the profile already runs once per round (round_checks): name the case's own narrower check`);
  }
  // Execution surface and seed checks against the project profile (optional columns: blank uses the profile's default).
  const declaredSurfaces = profileSurfaces(profile);
  const surfaceMap = new Map(declaredSurfaces.map((s) => [s.surface, s]));
  const declaredSeeds = new Set(profileSeeds(profile).map((s) => s.profile));
  for (const c of cases) {
    const id = text(c.case), surf = text(c.surface), sd = text(c.seed);
    if (surf && !blankish(surf) && !NA.test(surf)) {
      if (surfaceMap.size) {
        if (!surfaceMap.has(surf)) bad("case-surface", `case ${id} names surface "${surf}", which is not declared in project-profile.md (${[...surfaceMap.keys()].join(", ")})`);
      } else if (!SURFACE_KINDS.includes(surf)) {
        bad("case-surface", `case ${id} names surface "${surf}"; valid surfaces are ${SURFACE_KINDS.join(", ")}`);
      }
      const spec = surfaceMap.get(surf);
      if (spec?.isolation === "exclusive" && !NA.test(text(c.check)) && !blankish(c.check) && !perRound(c)) {
        bad("case-exclusive-runs", `case ${id} runs on exclusive surface "${surf}" without \`runs: round\`: exclusive devices cannot run concurrently during slice builds`);
      }
    }
    if (sd && !blankish(sd) && !NA.test(sd) && !/^none$/i.test(sd) && declaredSeeds.size && !declaredSeeds.has(sd)) {
      bad("case-seed", `case ${id} names seed "${sd}", which is not declared in project-profile.md (${[...declaredSeeds].join(", ")})`);
    }
  }
  for (const req of reqIds) {
    const mine = cases.filter((c) => text(c.req) === req);
    const missing = CASE_KINDS.filter((k) => !mine.some((c) => text(c.kind) === k));
    if (missing.length) bad("case-coverage", `${req} does not answer: ${missing.join(", ")} (a row with a check, or "n/a: <reason>")`);
    if (!mine.some((c) => !blankish(c.check) && !NA.test(text(c.check)))) bad("case-unprovable", `${req} has no case with a runnable check, so nothing can prove it`);
  }

  const sliceIds = new Set();
  for (const s of slices) {
    const id = text(s.slice);
    if (!id || sliceIds.has(id)) bad("slice-id", `every slice has its own id; "${id}" is empty or repeated`);
    sliceIds.add(id);
    const files = list(s.files);
    if (!files.length) bad("slice-files", `slice ${id} names no file`);
    for (const f of files) if (/[*?{}]/.test(f)) bad("slice-glob", `slice ${id} names "${f}": name the files, a glob hides how many there are`);
    for (const r of list(s.reqs)) if (!reqIds.has(r)) bad("slice-req", `slice ${id} claims ${r}, which is not in Requirements`);
    if (blankish(s.entry_call_site) || (NA.test(text(s.entry_call_site)) && !reasoned(s.entry_call_site))) bad("slice-entry", `slice ${id} needs the call site that reaches it from the entry point, or "n/a: <reason>"`);
  }
  // A slice's fixtures are its requirements' checks. A requirement in two slices would make the first wait on code
  // the second writes, and a slice with none would have nothing to be green about: both can never close.
  for (const s of slices) if (!list(s.reqs).length) bad("slice-empty", `slice ${text(s.slice)} claims no requirement, so no check can ever turn it green`);
  for (const s of slices) {
    const own = cases.filter((c) => list(s.reqs).includes(text(c.req)) && !NA.test(text(c.check)) && !blankish(c.check));
    if (own.length && own.every(perRound)) bad("slice-quick-check", `every check of slice ${text(s.slice)} runs once per round, so nothing can turn it green while it is built: give one case a quick check`);
  }
  for (const req of reqIds) {
    const claimants = slices.filter((s) => list(s.reqs).includes(req)).map((s) => text(s.slice));
    if (!claimants.length) bad("req-unsliced", `${req} belongs to no slice, so nothing builds it`);
    else if (claimants.length > 1) bad("req-multislice", `${req} is claimed by ${claimants.join(" and ")}: one slice owns a requirement (split the clause, or merge the slices)`);
  }

  const { direct, all, cycle } = closure(slices);
  for (const [id, deps] of direct) for (const d of deps) if (!sliceIds.has(d)) bad("slice-depends", `slice ${id} depends on ${d}, which is not a slice here`);
  if (cycle) bad("slice-cycle", `the depends_on of ${cycle} leads back to itself`);
  for (let i = 0; i < slices.length; i++) {
    for (let j = i + 1; j < slices.length; j++) {
      const a = text(slices[i].slice), b = text(slices[j].slice);
      if (all.get(a)?.has(b) || all.get(b)?.has(a)) continue;
      const other = new Set(list(slices[j].files));
      const shared = list(slices[i].files).filter((f) => other.has(f));
      if (shared.length) bad("slice-overlap", `slices ${a} and ${b} both write ${shared.join(", ")} and neither depends on the other: they could build at once and drop each other's edit`);
    }
  }

  const flowless = flows.length === 1 && NA.test(text(flows[0].place));
  if (flowless && !reasoned(flows[0].place)) bad("flow-na", `"n/a" in Flows needs its reason`);
  if (!flowless) {
    for (const f of flows) if (!sliceIds.has(text(f.slice))) bad("flow-slice", `flow ${text(f.place)} ${text(f.affordance)} names slice "${text(f.slice)}", which is not in Slices`);
    screenProblems(plan, flows, breadboard, bad);
    // A builder with no look to follow invents one per screen.
    const look = text(plan.design_source);
    if (blankish(look) || (/^none\b/i.test(look) && !/^none\s*:\s*\S/i.test(look))) bad("design-source", `the frontmatter needs design_source: the files the look comes from (tokens, components, style guide, else the nearest screen), or "none: <what was looked for>"`);
  }
  if (breadboard) {
    const wanted = [...new Set(String(breadboard).match(/\bU\d+(?:\.\d+)*\b/g) ?? [])];
    const placed = new Set(flows.flatMap((f) => text(f.affordance).match(/\bU\d+(?:\.\d+)*\b/g) ?? []));
    const cut = list_(plan.risks).filter((r) => !blankish(r.cut)).map((r) => `${text(r.risk)} ${text(r.cut)}`).join(" ");
    for (const u of wanted) {
      if (!placed.has(u) && !new RegExp(`\\b${u.replace(/\./g, "\\.")}\\b`).test(cut)) bad("flow-affordance", `the breadboard's ${u} has no Flows row and no recorded cut`);
    }
  }

  String(md).split(/\r?\n/).forEach((line, i) => {
    if (line.includes(`${LOCAL}/`) || /\bTASK-\d/.test(line)) bad("tier", `line ${i + 1} names a run-trace path or a board id; the plan is committed and neither resolves on another clone`);
  });
  return out;
}

/** Whether a parsed contract is the five-table plan: the slices are what tells it from a single scope contract. */
export const hasSlices = (plan) => list_(plan?.slices).length > 0;

export const sliceIds = (plan) => list_(plan?.slices).map((s) => text(s.slice)).filter(Boolean);

/** What a slice depends on directly. */
export const sliceDeps = (plan, id) => list(list_(plan?.slices).find((s) => text(s.slice) === id)?.depends_on).filter((d) => !NA.test(d));

/**
 * One slice as the scope contract the slice check and the write fence already read: its files are the substrate, and the
 * quick checks of its requirements' cases are the fixtures. A slow one (`runs: round`) is the round's, not the slice's.
 * @returns {(object|null)} The contract, or null when the plan has no such slice.
 */
export function sliceContract(plan, id) {
  const slice = list_(plan?.slices).find((s) => text(s.slice) === id);
  if (!slice) return null;
  const reqs = new Set(list(slice.reqs));
  const checks = list_(plan.cases).filter((c) => reqs.has(text(c.req)) && !NA.test(text(c.check)) && !blankish(c.check) && !perRound(c)).map((c) => text(c.check));
  return { schema_version: 1, scope_id: id, allowed_file_substrate: list(slice.files), depends_on: sliceDeps(plan, id), e2e_verification_fixtures: [...new Set(checks)] };
}

/** The cases of one slice whose check runs at every attempt. */
export function quickCases(plan, id) {
  const reqs = new Set(list(list_(plan?.slices).find((s) => text(s.slice) === id)?.reqs));
  return list_(plan?.cases).filter((c) => reqs.has(text(c.req)) && !NA.test(text(c.check)) && !blankish(c.check) && !perRound(c)).map((c) => text(c.case));
}

/** The quick cases of one slice whose check writes a picture: the ones its builder opens. */
export function picturedCases(plan, id) {
  const quick = new Set(quickCases(plan, id));
  return list_(plan?.cases).filter((c) => quick.has(text(c.case)) && !blankish(c.picture) && !NA.test(text(c.picture))).map((c) => text(c.case));
}

/** The pictures the plan's checks write, each with its case: what the judge opens. */
export function casePictures(plan) {
  return list_(plan?.cases).filter((c) => !NA.test(text(c.check)) && !blankish(c.check) && !blankish(c.picture) && !NA.test(text(c.picture)))
    .flatMap((c) => list(c.picture).map((picture) => ({ case: text(c.case), picture })));
}

/** The slow checks of a plan, deduplicated by `(cmd, surface, seed)`, with the slices whose requirements they prove. */
export function slowChecks(plan) {
  const out = new Map();
  for (const c of list_(plan?.cases).filter((x) => perRound(x) && !NA.test(text(x.check)) && !blankish(x.check))) {
    const slice = text(list_(plan.slices).find((s) => list(s.reqs).includes(text(c.req)))?.slice);
    const cmd = text(c.check);
    const rawSurf = text(c.surface), rawSeed = text(c.seed);
    const surface = rawSurf && !blankish(rawSurf) && !NA.test(rawSurf) ? rawSurf : null;
    const seed = rawSeed && !blankish(rawSeed) && !NA.test(rawSeed) ? rawSeed : null;
    const key = `${cmd}\0${surface ?? ""}\0${seed ?? ""}`;
    const entry = out.get(key) ?? { cmd, slices: new Set(), surface, seed };
    if (slice) entry.slices.add(slice);
    out.set(key, entry);
  }
  return [...out.values()].map((e) => ({
    cmd: e.cmd, slices: [...e.slices], ...(e.surface ? { surface: e.surface } : {}), ...(e.seed ? { seed: e.seed } : {}),
  }));
}

/** The cases a judge must grade: every one whose check runs. */
export const runnableCases = (plan) => list_(plan?.cases).filter((c) => !NA.test(text(c.check)) && !blankish(c.check)).map((c) => ({ case: text(c.case), req: text(c.req) }));

/**
 * A verdict read against the plan: which slice each failed criterion lands in, and which cases nobody graded.
 * A criterion is a case id; `REQ-1.<kind>` (a dismissed case found to be real) still lands through its requirement.
 * @param {object} plan - A parsed plan.
 * @param {{criteria?: object[]}} verdict - The evaluator's verdict.
 * @returns {{failed: Array<{criterion:string, req:(string|null), slice:(string|null)}>, ungraded: string[], unbuilt: string[]}} `unbuilt`: the slices that
 *   own an ungraded case.
 */
export function traceVerdict(plan, verdict) {
  const criteria = list_(verdict?.criteria);
  const reqOf = new Map(runnableCases(plan).map((c) => [c.case, c.req]));
  for (const c of list_(plan?.cases)) reqOf.set(text(c.case), text(c.req));
  const reqs = list_(plan?.requirements).map((r) => text(r.req));
  const sliceOf = (req) => text(list_(plan?.slices).find((s) => list(s.reqs).includes(req))?.slice) || null;
  const failed = criteria.filter((c) => c.verdict === "FAIL").map((c) => {
    const id = text(c.criterion);
    const req = reqOf.get(id) ?? list(c.traces_to).find((r) => reqs.includes(r)) ?? reqs.find((r) => id === r || id.startsWith(`${r}.`)) ?? null;
    return { criterion: id, req, slice: req ? sliceOf(req) : text(list_(plan?.slices).find((s) => text(s.slice) === id)?.slice) || null };
  });
  const graded = new Set(criteria.map((c) => text(c.criterion)));
  const missed = runnableCases(plan).filter((c) => !graded.has(c.case));
  // A case no verdict has graded is usually feedback added to the plan since: its slice has it to build, green or not.
  return { failed, ungraded: missed.map((c) => c.case), unbuilt: [...new Set(missed.map((c) => sliceOf(c.req)).filter(Boolean))] };
}

/**
 * Which slices are green: the tree on disk is the last attempt that was kept, so that attempt's score is the slice's state.
 * @param {object} plan - A parsed plan.
 * @param {object[]} trials - This run's slice-check trial rows, in file order.
 * @returns {{green: string[], red: string[]}}
 */
export function sliceStates(plan, trials) {
  const green = [], red = [];
  for (const id of sliceIds(plan)) {
    const kept = trials.filter((t) => t.scope_id === id && (t.status === "kept" || t.status === "rebased")).at(-1);
    const s = kept?.score;
    (s && s.fixtures_total > 0 && s.fixtures_passed === s.fixtures_total && s.db_probe !== 0 ? green : red).push(id);
  }
  return { green, red };
}
