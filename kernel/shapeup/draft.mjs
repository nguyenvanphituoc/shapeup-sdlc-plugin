// draft — the order a step needs, written by the kernel from what is on disk.
//
// The blueprint says what an order may write and which fields it carries; `PAYLOAD` is where each field comes from.
// A field the files give no value for is left out and named in the answer, never guessed. What comes out is a DRAFT:
// it fences nothing until `order open`, and until then the loop may add what only it knows (`payload.decisions`).
import { writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ordersDir, resultsDir, readRunId } from "./paths.mjs";
import { readProfile, profileSurfaces, profileSeeds } from "./profile.mjs";
import { parsePlan, sliceContract, slowChecks, traceVerdict } from "./plan.mjs";
import { readJson, readText, planText, runTrials, roundRecord, isGreen, planPictures } from "./state.mjs";
import { stepsOf, facts, stepFor, next, repairOf, fill, inProject, evalReport } from "./blueprint.mjs";

const KERNEL = join(dirname(fileURLToPath(import.meta.url)), "..", "harness.mjs");
const HISTORY = 8; // the most trial rows the order schema takes
const TAIL = 1500; // characters of a red command's output

const some = (list) => (list.length ? list : undefined);
const ifThere = (f, ...p) => (existsSync(f.local(...p)) ? inProject(f.cwd, f.local(...p)) : undefined);
const trialsOf = (f, slice) => runTrials(f.cwd, f.slug).filter((t) => t.scope_id === slice);
const text = (v) => String(v ?? "").trim();
const tail = (r) => [r.stdout_tail, r.stderr_tail].filter(Boolean).join("\n").slice(-TAIL);

/** A round's red checks that fall to this slice: a slow one it owns, or a whole-tree one, which is everybody's. */
function redChecks(f, slice, round) {
  const slow = new Map(slowChecks(f.plan).map((c) => [c.cmd, c.slices]));
  return (readJson(roundRecord(f.cwd, f.slug, round))?.results ?? []).filter((r) => !r.pass).flatMap((r) => {
    const owners = slow.get(r.cmd) ?? [];
    return owners.length && !owners.includes(slice) ? [] : [{ check: r.cmd, summary: `red in round ${round}'s checks`, actual: tail(r), ...(owners.length ? {} : { unowned: true }) }];
  });
}

/**
 * What the last round left this slice to fix: the bugs and failed criteria that trace to it, the cases no verdict has
 * graded yet, and the round's red checks that name it. What traces to no slice goes to every one, marked `unowned`.
 */
function bugs(f, { slice, repair }) {
  if (repair) return some(redChecks(f, slice, f.round)); // green already: only this round's checks, or the loop, say why
  if (f.round === 1) return undefined;
  const { plan } = f, before = f.round - 1;
  const verdict = readJson(join(resultsDir(f.cwd, f.slug), `evaluate-r${before}.json`))?.verdict;
  const owner = (c) => traceVerdict(plan, { criteria: [{ ...c, verdict: "FAIL" }] }).failed[0].slice;
  const mine = (c) => { const o = owner(c); return o === slice ? [c] : o ? [] : [{ ...c, unowned: true }]; };
  const filed = verdict?.bugs ?? [];
  const named = new Set(filed.map((b) => text(b.criterion)));
  const failed = (verdict?.criteria ?? []).filter((c) => c.verdict === "FAIL" && !named.has(text(c.criterion)));
  const out = [...filed.flatMap(mine), ...failed.map(({ criterion, evidence, traces_to }) => ({ criterion, evidence, ...(traces_to ? { traces_to } : {}) })).flatMap(mine)];
  if (verdict) {
    // A case added since the verdict is what that round showed was missing; the hunt's repro says how it was seen.
    const seen = f.last("H")?.decision === "fix-findings" ? (readJson(join(resultsDir(f.cwd, f.slug), "hunt.json"))?.discoveries ?? []).filter((d) => d.repro) : [];
    const ungraded = new Set(traceVerdict(plan, verdict).ungraded);
    for (const c of (plan.cases ?? []).filter((x) => ungraded.has(text(x.case)))) {
      if (owner({ criterion: text(c.case) }) !== slice) continue;
      const repro = seen.filter((d) => d.traces_to?.includes(text(c.req)) || new RegExp(`\\b${text(c.req)}\\b`).test(d.line)).map((d) => `${d.line}: ${d.repro}`);
      out.push({ criterion: text(c.case), expected: text(c.expect), summary: "a case no verdict has graded yet", ...(repro.length ? { repro: repro.join("\n") } : {}) });
    }
  }
  out.push(...redChecks(f, slice, before));
  // The round failed and nothing above says of what: the record of it is all there is to hand over.
  const note = ifThere(f, "build", `r${before}.md`);
  if (!out.length && f.operation === "fix") out.push({ summary: `round ${before} failed and no failure names a slice${note ? `: read ${note}` : ""}`, unowned: true });
  return some(out);
}

/** The project's own commands and verification environment, from its profile. */
const profile = (f) => readProfile(f.cwd, f.slug);
const command = (v) => text(v) || undefined;

/** Every field an order may carry, and where its value is read. `undefined` means the files do not say. */
export const PAYLOAD = {
  step: (f, { step }) => step.id,
  feature: (f) => f.slug,
  spec_folder: (f) => `${fill(f, ["<spec>"])[0]}/`,
  round: (f) => f.round,
  slice: (f, { slice }) => slice,
  scope_contract: (f) => fill(f, ["<spec>/plan.md"])[0],
  verify: (f, { checks }) => (checks.length ? { test_cmd: checks.join(" && ") } : undefined),
  ledger: (f) => ifThere(f, "discovery", "ledger.md"),
  bugs,
  digested_errors: (f, { slice }) => {
    const t = trialsOf(f, slice).at(-1);
    return !t || isGreen(t) ? undefined : some(readJson(f.local(t.artifact ?? ""))?.discovered_tasks ?? []);
  },
  trial_history: (f, { slice }) => some(trialsOf(f, slice).filter((t) => t.round >= f.round - 1).slice(-HISTORY)),
  run_cmd: (f) => command(profile(f).run_cmd ?? profile(f).build_probe),
  launch_cmd: (f) => command(profile(f).launch_probe),
  // Only green ones: a slice with none is named in `scopes_without_t0`, and its cases are graded on that.
  t0_artifacts: (f) => (f.build?.done ?? []).flatMap((id) => { const t = trialsOf(f, id).filter(isGreen).at(-1); return t ? [inProject(f.cwd, f.local(t.artifact))] : []; }),
  scopes_without_t0: (f) => some([...(f.build?.exhausted ?? []), ...(f.build?.waiting ?? []), ...(f.build?.escalated ?? []).map((e) => e.slice), ...(f.build?.ready ?? []).map((r) => r.slice)]),
  proofs: (f) => {
    const dir = resultsDir(f.cwd, f.slug);
    const built = existsSync(dir) ? readdirSync(dir).filter((n) => /-r\d+-a\d+\.json$/.test(n)).sort() : [];
    return some(built.filter((n) => readJson(join(dir, n))?.proofs?.length).map((n) => inProject(f.cwd, join(dir, n))));
  },
  build_gate: (f) => ifThere(f, "build", `r${f.round}.md`),
  pictures: (f) => some(planPictures(f.cwd, f.slug)),
  eval_report: (f) => evalReport(f) ?? undefined,
  app_url: (f) => command(profile(f).app_url) ?? null, // null is an answer: nothing is known to be served
  serve_cmd: (f) => command(profile(f).serve_cmd ?? profileSurfaces(profile(f)).find((s) => s.start)?.start),
  ready_probe: (f) => {
    const p = profile(f);
    if (command(p.ready_probe)) return command(p.ready_probe);
    const chosen = profileSurfaces(p).find((s) => s.start);
    return command(chosen?.ready);
  },
  surfaces: (f) => some(profileSurfaces(profile(f))),
  seeds: (f) => some(profileSeeds(profile(f))),
  out_of_bounds: (f) => { const v = profile(f).out_of_bounds; return Array.isArray(v) && v.length ? v : undefined; },
};

/**
 * Write the order, or for a build every order, that a step needs.
 *
 * With no step named, the one the run is on. A step named that is not the one the run is on is still drafted, and
 * the answer says so: the kernel points the way, and the fence and the gates are what refuse.
 * @returns {{ok: boolean, reason?: string, step?: string, off_course?: string, orders?: object[]}}
 */
export function draft(cwd, slug, { step: id, slice } = {}) {
  const f = facts(cwd, slug);
  if (!f.receipt) return { ok: false, reason: `no run of ${slug} is open` };
  const here = stepFor(f), step = id ? stepsOf().find((s) => s.id === id) : here;
  if (!step) return { ok: false, reason: id ? `no step is called "${id}"` : "no step of the workflow fits what is on disk" };
  if (!step.order) return { ok: false, reason: `step "${step.id}" takes no order; the steps that do: ${stepsOf().filter((s) => s.order).map((s) => s.id).join(", ")}` };
  const md = planText(cwd, slug);
  f.plan = md === null ? null : parsePlan(md);
  let work = [{}];
  if (step.per_round && !f.build) return { ok: false, reason: "there is no plan with slices to order work from" };
  if (step.id === "build") {
    // The run's own pace when it is on this step; a slice asked for by name is drafted if it is ready at all.
    work = slice || here !== step ? f.build.ready.filter((r) => !slice || r.slice === slice) : next(cwd, slug).dispatch;
    // A green slice named on purpose is built again in the same round: what a check that is not its own found in it.
    if (!work.length && (f.build.done.includes(slice) || f.build.escalated.some((e) => e.slice === slice))) work = [repairOf(f, slice)];
    if (!work.length) return { ok: false, reason: slice ? `slice ${slice} is not ready to build in round ${f.round}` : `no slice is waiting for an order in round ${f.round}` };
  }
  const orders = work.map((w) => write(f, step, w));
  const refused = orders.find((o) => o.reason);
  return { ok: !refused, ...(refused ? { reason: refused.reason } : {}), step: step.id, ...(here !== step ? { off_course: `the run is on step "${here?.id ?? "none"}"` } : {}), orders };
}

function write(f, step, w) {
  const contract = w.slice ? sliceContract(f.plan, w.slice) : null;
  const scope = { ...w, step, files: contract?.allowed_file_substrate ?? [], checks: contract?.e2e_verification_fixtures ?? [] };
  const [stem] = fill(f, [step.order.stem], scope);
  const path = join(ordersDir(f.cwd, f.slug), `${stem}.json`), order = inProject(f.cwd, path);
  const run_id = readRunId(f.cwd, f.slug), state = f.dispatch(stem);
  if (["in-flight", "answered"].includes(state)) return { stem, order, reason: `order ${stem} is ${state}; it is not written again` };
  // A draft of this run may already carry what the loop added to it.
  if (state === "draft" && readJson(path).run_id === run_id) return { stem, order, kept: true };
  const agent = step.runs === "agent";
  f.operation = w.operation ?? step.order.operation;
  const payload = {}, omitted = [];
  for (const name of step.order.payload) {
    const v = PAYLOAD[name](f, scope);
    if (v !== undefined) payload[name] = v;
    if (v === undefined || v === null) omitted.push(name);
  }
  const body = {
    schema_version: 1, order_id: `${f.slug}/${stem}`, kernel: KERNEL, ...(run_id ? { run_id } : {}), compiled_at: new Date().toISOString(),
    worker: agent ? step.unit : "building", mode: agent ? "orchestrated" : "standalone", operation: f.operation, interaction: { pause_gates: false },
    substrate: { allowed: fill(f, step.order.allowed, scope), frozen: fill(f, step.order.frozen, scope), own: [inProject(f.cwd, join(resultsDir(f.cwd, f.slug), `${stem}.json`)), ...fill(f, step.order.own, scope)] },
    payload,
  };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(body, null, 2)}\n`);
  return { stem, order, worker: body.worker, operation: body.operation, omitted };
}
