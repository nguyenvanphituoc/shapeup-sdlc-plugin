// feedback — what one run says about the harness itself, in one local file.
//
// Written by the kernel when a run closes, from records it or a hook wrote, so whoever maintains the harness can read
// a run without its transcript. It names cases, rounds and classes of the run, carries no code and no requirement
// text, and is sent nowhere: it stays in the gitignored folder until a person hands it to somebody.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { feedbackFile, course, proofsLedger, learnApplied, receipt, localRoot, gates, decisions, resultsDir, ordersDir, readRunId } from "./paths.mjs";
import { report } from "./report.mjs";
import { roundFailures, builds } from "./failures.mjs";
import { verifyCandidates } from "./learning.mjs";
import { loadedRules } from "./probation.mjs";

const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const jsonl = (p) => { try { return readFileSync(p, "utf8").split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }); } catch { return []; } };

/**
 * @param {string} cwd - Project root.
 * @param {string} slug - Feature slug.
 * @returns {(object|null)} The feedback record, or null when there is no run to read.
 */
export function feedback(cwd, slug) {
  const runId = readRunId(cwd, slug); const opened = readJson(receipt(cwd, slug));
  if (!runId || !opened) return null;
  const mine = (r) => !r.run_id || r.run_id === runId;
  const closed = readJson(join(localRoot(cwd, slug), "close.json"));
  const { rows, phases, total_minutes } = report(cwd, slug);
  const gateRows = jsonl(gates(cwd, slug)).filter(mine);

  let judged = []; try { judged = readdirSync(resultsDir(cwd, slug)).map((f) => /^evaluate-r(\d+)\.json$/.exec(f)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b); } catch { /* none */ }
  judged = judged.filter((r) => mine(readJson(join(ordersDir(cwd, slug), `evaluate-r${r}.json`)) ?? {}));
  const results = new Map(judged.map((r) => [r, readJson(join(resultsDir(cwd, slug), `evaluate-r${r}.json`))]));
  const rounds = judged.map((r) => ({ round: r, overall: results.get(r)?.verdict?.overall ?? null, failed_for: roundFailures(cwd, slug, r),
    failed_cases: (results.get(r)?.verdict?.criteria ?? []).filter((c) => c?.verdict === "FAIL").map((c) => c.criterion) }));

  // Per slice and round, in order: the first answer is what the builder came back with, the last is where it ended.
  const asks = jsonl(proofsLedger(cwd, slug)).filter(mine); const bySlice = new Map();
  const missing = (a) => [...a.unproven, ...(a.unhooked ? ["call-site"] : []), ...(a.unseen ?? []).map((c) => `picture ${c}`)];
  for (const a of asks) { const k = `${a.slice} r${a.round}`; bySlice.set(k, [...(bySlice.get(k) ?? []), a]); }
  const shown = new Set(builds(cwd, slug).flatMap((b) => (Array.isArray(b.result.proofs) ? b.result.proofs : []).filter((p) => p?.red).map((p) => p.case)));
  const repeated = judged.flatMap((r) => (results.get(r)?.proofs_repeated ?? []).map((p) => ({ round: r, case: p.case, held: p.held })));

  const denied = new Map();
  for (const d of jsonl(decisions(cwd)).filter((r) => r.run_id === runId && r.verdict === "deny")) { const k = `${d.hook}/${d.rule ?? "?"}`; denied.set(k, (denied.get(k) ?? 0) + 1); }
  const { kept, dropped } = verifyCandidates(cwd, slug);
  const applied = readJson(join(learnApplied(cwd, slug)));

  return {
    schema_version: 1, run_id: runId, slug, plugin_version: opened.plugin?.version ?? null, status: closed?.status ?? "open", cause: closed?.cause ?? null,
    minutes: { total: total_minutes, phases }, steps: rows.map(({ evidence, ...r }) => r),
    rounds,
    proofs: {
      cases_shown: shown.size,
      sent_back: [...bySlice].filter(([, a]) => missing(a[0]).length).map(([at, a]) => ({ at, first_missing: missing(a[0]), still_missing: missing(a.at(-1)) })),
      waived: [...new Set(asks.flatMap((a) => a.waived ?? []))],
      repeated, false: repeated.filter((p) => p.held === false).length,
    },
    lessons: {
      answered: gateRows.filter((g) => g.gate === "COACH-1").at(-1)?.decision ?? null,
      stood: kept.map((c) => ({ id: c.id, reader: c.reader, class: c.class, recurs: c.recurs?.length ? c.recurs : null })), dropped,
      applied: applied && mine(applied) ? { ok: applied.ok, operations: applied.applied, problems: applied.problems } : null,
      rules_loaded: loadedRules(cwd, slug).map((r) => ({ id: r.meta.id, status: r.meta.status })),
    },
    gates: gateRows.filter((g) => g.source !== "mechanical").map((g) => ({ gate: g.gate, round: g.round ?? null, decision: g.decision, by: g.source })),
    off_course: jsonl(course(cwd, slug)).filter(mine).map(({ on, did, round }) => ({ on, did, round })),
    denials: [...denied].map(([rule, count]) => ({ rule, count })).sort((a, b) => b.count - a.count),
  };
}

/** Write the record and return it with the path it landed at. Written again, it replaces itself. */
export function writeFeedback(cwd, slug) {
  const f = feedback(cwd, slug);
  if (!f) return null;
  const p = feedbackFile(cwd, f.run_id);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, `${JSON.stringify(f, null, 2)}\n`);
  return { ok: true, file: relative(cwd, p).split("\\").join("/"), ...f };
}
