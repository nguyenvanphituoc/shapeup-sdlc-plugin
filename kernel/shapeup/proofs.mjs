// proofs — which quick cases of a slice nobody has seen fail, and which slices nobody has seen fail without their hook-up.
//
// A green check is evidence only if it could have been red. The builder shows that once per case: it takes the
// behaviour out (or has not written it yet), runs the case's check, and reports the line that failed. This module
// reads those reports and says which cases have none. It cannot tell a true report from an invented one: the judge
// repeats a few. A slow case is left out, because its proof would cost what running it once a round saves.
//
// A check can fail and still run on a stand-in: the behaviour is taken out of the slice's own code while the product
// never calls that code. So a slice that names a call site also owes one proof made there (`at: call-site`).
//
// A check that writes a picture says nothing about what is on it. The builder opens each one its quick cases write and
// answers five questions in `seen[]`; a case with no such answer, or with a fault left in it, is listed too.
import { parsePlan, quickCases, picturedCases, sliceIds, traceVerdict } from "./plan.mjs";
import { builds } from "./failures.mjs";
import { planText, readJson } from "./state.mjs";
import { resultsDir, proofsLedger, readRunId } from "./paths.mjs";
import { readFileSync, appendFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";

const said = (v) => String(v ?? "").trim().length > 0;
const roundOf = (order) => Number(order?.payload?.round ?? /-r(\d+)-a\d+$/.exec(order?.order_id ?? "")?.[1] ?? 1);

/** The five things a builder says about a picture, each true when something is wrong. */
export const QUESTIONS = ["cut", "covered", "missing", "unreadable", "same_name"];

/**
 * The cases of one slice without a proof, and the ones its builder said cannot have one.
 * A case the last verdict failed needs a proof from this round: whatever was shown before, the judge saw it broken.
 * A slice no builder has answered for has nothing to be asked about.
 * @param {string} cwd - Project root.
 * @param {string} slug - Feature slug.
 * @param {string} slice - Slice id.
 * @param {number} [round] - The round being built.
 * @returns {{unproven: string[], unhooked: (string|null), unseen: string[], waived: {case: string, none: string}[]}}
 *   `unhooked`: the call site nobody has shown the slice to need. `unseen`: the cases whose picture nobody opened.
 */
export function sliceProofs(cwd, slug, slice, round = 1) {
  const md = planText(cwd, slug);
  const mine = builds(cwd, slug).filter((b) => b.order.payload?.slice === slice && !b.result.synthetic);
  if (md === null || !mine.length) return { unproven: [], unhooked: null, unseen: [], waived: [] };
  const plan = parsePlan(md);
  const verdict = round > 1 ? readJson(join(resultsDir(cwd, slug), `evaluate-r${round - 1}.json`))?.verdict : null;
  const failed = new Set(verdict ? traceVerdict(plan, verdict).failed.map((f) => f.criterion) : []);
  const shown = new Set(); const waived = new Map();
  const site = String((plan.slices ?? []).find((s) => String(s.slice).trim() === slice)?.entry_call_site ?? "").trim();
  const siteWaived = [];
  let hooked = !site || /^`?n\/a\b/i.test(site);
  for (const b of mine) {
    for (const p of Array.isArray(b.result.proofs) ? b.result.proofs : []) {
      const id = String(p?.case ?? "").trim();
      if ((failed.has(id) || (p?.at === "call-site" && failed.has(slice))) && roundOf(b.order) < round) continue;
      // A check run before the code was written was red whether or not anything calls it.
      if (p?.at === "call-site" && (said(p.none) || (said(p.removed) && said(p.red) && !/^not written yet/i.test(p.removed.trim())))) hooked = true;
      // Why the hook-up could not be taken out answers the slice, never the case's own proof, and is always listed.
      if (p?.at === "call-site" && said(p.none) && !said(p.red)) { siteWaived.push({ case: id, none: String(p.none).trim(), at: "call-site" }); continue; }
      if (said(p.removed) && said(p.red)) { shown.add(id); waived.delete(id); } else if (said(p.none) && !shown.has(id)) waived.set(id, String(p.none).trim());
    }
  }
  // The latest answer for a case stands: a fault found, fixed and drawn again is answered by the second look.
  const looked = new Map();
  for (const b of mine) {
    for (const v of Array.isArray(b.result.seen) ? b.result.seen : []) {
      const id = String(v?.case ?? "").trim();
      if (failed.has(id) && roundOf(b.order) < round) continue;
      looked.set(id, v);
    }
  }
  const clean = (v) => said(v?.picture) && QUESTIONS.every((q) => v[q] === false);
  const pictured = picturedCases(plan, slice);
  const unseen = pictured.filter((c) => !clean(looked.get(c)) && !said(looked.get(c)?.none));
  for (const c of pictured) if (said(looked.get(c)?.none)) siteWaived.push({ case: c, none: String(looked.get(c).none).trim(), at: "picture" });
  const cases = quickCases(plan, slice);
  return { unproven: cases.filter((c) => !shown.has(c) && !waived.has(c)), unhooked: hooked ? null : site, unseen, waived: [...cases.filter((c) => waived.has(c)).map((c) => ({ case: c, none: waived.get(c) })), ...siteWaived] };
}

/**
 * Keep what was asked and answered, so a run can say how often a builder had to be sent back. Asking again and getting
 * the same answer adds nothing. Best effort: a ledger that cannot be written never changes the answer.
 */
export function recordAsk(cwd, slug, { slice, round, unproven: missing, unhooked, unseen, waived }) {
  try {
    const p = proofsLedger(cwd, slug);
    const row = { run_id: readRunId(cwd, slug) ?? null, slice, round, unproven: missing, unhooked: unhooked ?? null, unseen, waived: waived.map((w) => w.case) };
    const same = (l) => { const { at, ...r } = JSON.parse(l); return JSON.stringify(r) === JSON.stringify(row); };
    let rows = []; try { rows = readFileSync(p, "utf8").split("\n").filter(Boolean); } catch { /* the first */ }
    const last = rows.filter((l) => { const r = JSON.parse(l); return r.slice === slice && r.round === round && r.run_id === row.run_id; }).at(-1);
    if (last && same(last)) return;
    mkdirSync(dirname(p), { recursive: true });
    appendFileSync(p, `${JSON.stringify({ ...row, at: new Date().toISOString() })}\n`);
  } catch { /* see above */ }
}

/** Every slice a builder answered for that nobody has seen fail without its hook-up. */
export function unhooked(cwd, slug, round = 1) {
  const md = planText(cwd, slug);
  if (md === null) return [];
  return sliceIds(parsePlan(md)).flatMap((s) => { const at = sliceProofs(cwd, slug, s, round).unhooked; return at ? [`${s} (${at})`] : []; });
}

/** Every case whose picture nobody opened, over the slices a builder answered for. */
export function unseen(cwd, slug, round = 1) {
  const md = planText(cwd, slug);
  return md === null ? [] : sliceIds(parsePlan(md)).flatMap((s) => sliceProofs(cwd, slug, s, round).unseen);
}

/** Every case of the plan without a proof, over the slices a builder answered for. */
export function unproven(cwd, slug, round = 1) {
  const md = planText(cwd, slug);
  return md === null ? [] : sliceIds(parsePlan(md)).flatMap((s) => sliceProofs(cwd, slug, s, round).unproven);
}
