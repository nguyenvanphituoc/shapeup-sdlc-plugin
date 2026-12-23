// report — what each step of a run cost and whether it changed anything, read off the ledgers and never remembered.
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { dispatchReceipts, receipt, localRoot, gates as gatesLedger, readRunId, trials as trialsPath, resultsDir } from "./paths.mjs";

const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const DEFAULT = { L1: "proceed", L2: "proceed", L3: "loop", QA: "skip", H: "accept-cut-list", L4: "ship", "COACH-1": "skip" };
const jsonl = (p) => { try { return readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

/**
 * One row per step the run took, and whether it changed anything — read off the ledgers, never remembered.
 * A gate changed the run when something other than the kernel answered it AND the answer differs from the default;
 * a slice check changed it when it reverted an attempt; the evaluator when it failed a round; a dispatch carries its minutes and tokens.
 */
export function report(cwd, slug) {
  const runId = readRunId(cwd, slug);
  const mine = (r) => !runId || !r.run_id || r.run_id === runId;
  const rows = [];
  for (const g of jsonl(gatesLedger(cwd, slug)).filter(mine)) {
    const usual = g.gate === "L3" ? ["pass", "loop"].includes(g.decision) : g.decision === DEFAULT[g.gate];
    const changed = DEFAULT[g.gate] && String(g.source).startsWith("agent") && !usual ? "yes" : "no";
    rows.push({ step: `gate ${g.gate}${g.round && ["L2", "L3"].includes(g.gate) ? ` r${g.round}` : ""}`, by: g.source, minutes: null, tokens: null, changed, evidence: `gates.jsonl: ${g.decision}` });
  }
  const t = jsonl(trialsPath(cwd, slug)).filter(mine);
  if (t.length) rows.push({ step: "slice checks", by: "kernel", minutes: +(t.reduce((n, r) => n + (r.duration_ms ?? 0), 0) / 60000).toFixed(1), tokens: 0,
    changed: t.some((r) => r.status === "reverted") ? "yes" : "no", evidence: `trials.jsonl: ${t.length} attempt(s), ${t.filter((r) => r.status === "reverted").length} reverted${t.some((r) => r.flaky) ? ", flaky fixture" : ""}` });
  const stops = jsonl(dispatchReceipts(cwd, slug)).filter(mine).filter((r) => r.usage && (r.usage.duration_ms || r.usage.tokens_total));
  const failed = jsonl(gatesLedger(cwd, slug)).some((g) => g.gate === "L3" && g.verdict === "fail");
  // What a dispatch changed depends on what it was for: a build changed the tree when an attempt was kept, a judge
  // changed the run when it failed a round, a hunt when it filed something.
  const changedBy = (r) => {
    const worker = r.skill_invoked ?? r.worker_declared;
    if (worker === "task-executor") return t.some((x) => x.status === "kept" || x.status === "rebased");
    if (worker === "spec-evaluator") return failed;
    if (worker === "qa-edge-hunter") return Boolean(readJson(join(resultsDir(cwd, slug), "hunt.json"))?.discoveries?.length);
    return false;
  };
  for (const r of stops) rows.push({ step: `dispatch ${r.order_id}`, by: r.skill_invoked ?? r.worker_declared ?? "worker", minutes: r.usage.duration_ms ? +(r.usage.duration_ms / 60000).toFixed(1) : null, tokens: r.usage.tokens_total ?? null,
    changed: changedBy(r) ? "yes" : "no", evidence: "receipts/dispatch.jsonl" });
  try {
    const dir = join(localRoot(cwd, slug), "rounds");
    for (const f of readdirSync(dir).sort()) {
      const r = readJson(join(dir, f));
      if (!r?.results || (runId && r.run_id !== runId)) continue;
      rows.push({ step: `round checks r${r.round}`, by: "kernel", minutes: +(r.results.reduce((n, x) => n + (x.duration_ms ?? 0), 0) / 60000).toFixed(1), tokens: 0, changed: r.pass ? "no" : "yes", evidence: `rounds/${f}` });
    }
  } catch { /* the project declares none */ }
  const deciding = jsonl(join(dirname(dispatchReceipts(cwd, slug)), "gate-agent.jsonl")).filter((r) => r.usage?.duration_ms || r.usage?.tokens_total);
  for (const r of deciding) rows.push({ step: "gate agent", by: "gate-agent", minutes: r.usage.duration_ms ? +(r.usage.duration_ms / 60000).toFixed(1) : null, tokens: r.usage.tokens_total ?? null, changed: "—", evidence: "receipts/gate-agent.jsonl" });
  const { phases, total_minutes } = timeline(cwd, slug, mine);
  const md = ["| step | by | minutes | tokens | changed anything | evidence |", "|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.step} | ${r.by} | ${r.minutes ?? "—"} | ${r.tokens ?? "—"} | ${r.changed} | ${r.evidence} |`)].join("\n");
  const where = phases.length ? ["", "", "| phase | minutes |", "|---|---|", ...phases.map((x) => `| ${x.phase} | ${x.minutes} |`), `| total | ${total_minutes} |`].join("\n") : "";
  return { rows, phases, total_minutes, markdown: md + where };
}

const PHASE = { L0: () => "intake", L1: () => "plan", L2: (r) => `build r${r}`, L3: (r) => `evaluation r${r}`, QA: () => "verdict to hunt", H: () => "hunt and census", L4: () => "ship report", "COACH-1": () => "retro" };

/**
 * Where the wall clock went: the time that passed before each gate was crossed, named for the work that gate closes.
 * It covers everything between opening and closing — the loop's own planning and the deciding included, which no
 * per-dispatch figure sees.
 */
function timeline(cwd, slug, mine) {
  const opened = Date.parse(readJson(receipt(cwd, slug))?.started_at ?? "");
  if (!opened) return { phases: [], total_minutes: null };
  const crossings = jsonl(gatesLedger(cwd, slug)).filter(mine).filter((g) => g.status === "ok" && PHASE[g.gate])
    .map((g) => ({ phase: PHASE[g.gate](g.round ?? 1), at: Date.parse(g.at) }));
  const closed = Date.parse(readJson(join(localRoot(cwd, slug), "close.json"))?.at ?? "");
  if (closed) crossings.push({ phase: "close", at: closed });
  const phases = [];
  let since = opened;
  for (const c of crossings) {
    const minutes = Math.max(0, c.at - since) / 60000;
    since = Math.max(since, c.at);
    const last = phases.at(-1);
    if (last?.phase === c.phase) last.minutes += minutes; else phases.push({ phase: c.phase, minutes });
  }
  const total_minutes = +((since - opened) / 60000).toFixed(1);
  return { phases: phases.map((x) => ({ phase: x.phase, minutes: +x.minutes.toFixed(1) })), total_minutes };
}
