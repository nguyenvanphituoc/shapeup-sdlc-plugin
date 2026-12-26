// Drive a whole run with no model: ask the kernel for the next step, do it with a stub, ask again. The stubs stand in
// for the workers and the gate agent; the gates, the orders, the slice check, the round checks and the close are the
// real ones. A scenario says what the stubs answer.
import { join } from "node:path";
import { scratch, put, kernel, json, existsSync } from "./fixture.mjs";

const row = (req, id, kind, expect, check) => `| ${id} | ${req} | ${kind} | | ${expect} | ${check} | |`;
const na = (req, from) => ["boundary", "invalid", "state", "failure"].map((k, i) => row(req, `${req}.${from + i}`, k, "", `n/a: nothing to ${k}`)).join("\n");
const SLICES = { one: [["S1", "REQ-1", "a.mjs", ""]], two: [["S1", "REQ-1", "a.mjs", ""], ["S2", "REQ-2", "b.mjs", "S1"]] };
export const PLAN = (shape = "one", extra = "") => `---
schema_version: 1
feature: w
---
## Requirements
| req | clause |
|---|---|
${SLICES[shape].map(([, req, file]) => `| ${req} | ${file} exists |`).join("\n")}

## Cases
| case | req | kind | given | expect | check | runs |
|---|---|---|---|---|---|---|
${SLICES[shape].map(([, req, file]) => `${row(req, `${req}.1`, "happy", "there", `test -s ${file}`)}\n${na(req, 2)}`).join("\n")}${extra}

## Flows
| place | affordance | slice |
|---|---|---|
| n/a: no user surface | | |

## Slices
| slice | reqs | files | depends_on | entry_call_site |
|---|---|---|---|---|
${SLICES[shape].map(([id, req, file, dep]) => `| ${id} | [${req}] | [${file}] | [${dep}] | n/a: a library |`).join("\n")}

## Risks
| risk | answer | cut |
|---|---|---|
| none | looked | |
`;

const pause = () => new Promise((r) => setTimeout(r, 12)); // a file must be later than the row it answers

/** A run in a scratch project. `verdicts[r]` is what the judge says in round r; `answers[gate]` what the gate agent says. */
export function project(ROOT, { shape = "one", init = [], profile = null, verdicts = [], answers = {}, findings = [], broken = () => false } = {}) {
  const s = scratch("drive", { git: true });
  const cwd = s.dir;
  const K = (...a) => kernel(ROOT, [...a, "--cwd", cwd], { cwd });
  const trail = [], orders = [];
  const local = (p) => `.shapeup/w/${p}`;
  put(cwd, ".gitignore", ".shapeup/\n");
  if (profile) put(cwd, "shapeup/w/project-profile.md", profile);
  const next = (...x) => K("run", "next", "--slug", "w", ...x).out;

  /** The kernel's own draft of the step's order (one per slice for a build), opened. */
  const dispatch = (step, ...x) => {
    const d = K("order", "draft", "--slug", "w", "--step", step, ...x);
    if (d.status !== 0) throw new Error(`no draft for ${step}: ${d.out?.reason ?? d.err}`);
    for (const o of d.out.orders) {
      const opened = K("order", "open", "--slug", "w", "--order", o.order);
      if (opened.status !== 0) throw new Error(`order ${o.stem} did not open: ${opened.err}`);
      orders.push({ ...o, body: json(join(cwd, o.order)) });
    }
    return d.out;
  };
  const result = (stem, worker, extra = {}) => put(cwd, local(`results/${stem}.json`), { schema_version: 1, order_id: `w/${stem}`, worker, status: "done", ...extra });

  /** What each step does here, by its id. A step with none of its own is one the scenario reports as unknown. */
  const act = {
    open: () => { K("init", "run", "--slug", "w", "--intake-text", "t", ...init); if (!profile) put(cwd, "shapeup/w/project-profile.md", "---\narchetype: library\n---\n"); },
    plan: () => { dispatch("plan"); put(cwd, "shapeup/w/plan.md", PLAN(shape)); result("plan-plan", "building"); },
    feedback: (n) => {
      // The case the last round showed was missing, under the first requirement.
      put(cwd, "shapeup/w/plan.md", PLAN(shape, `\n${Array.from({ length: n.round - 1 }, (_, i) => row("REQ-1", `REQ-1.${10 + i}`, "state", "still there", "test -s a.mjs")).join("\n")}`));
      put(cwd, local(n.output), "cases added\n");
    },
    build: (n) => {
      if (n.dispatch.length) dispatch("build");
      for (const { slice, attempt, stem } of n.dispatch) {
        const file = slice === "S1" ? "a.mjs" : "b.mjs";
        put(cwd, file, broken(slice, n.round, attempt) ? "" : `round ${n.round} attempt ${attempt}\n`);
        const req = slice === "S1" ? "REQ-1" : "REQ-2";
        result(stem, "task-executor", { proofs: [`${req}.1`, ...(slice === "S1" ? Array.from({ length: n.round }, (_, i) => `REQ-1.${10 + i}`) : [])].map((c) => ({ case: c, removed: "the write", red: "no such file" })) });
      }
      for (const { slice, attempt } of n.check) K("verify", "slice", "shapeup/w/plan.md", "--slice", slice, "--round", String(n.round), "--attempt", String(attempt));
    },
    launch: (n) => put(cwd, local(n.output), "green\n"),
    "round-checks": (n) => K("run", "checks", "--slug", "w", "--round", String(n.round)),
    evaluate: (n) => {
      dispatch("evaluate");
      const cases = [...SLICES[shape].map(([, req]) => `${req}.1`), ...Array.from({ length: n.round - 1 }, (_, i) => `REQ-1.${10 + i}`)];
      const fail = verdicts[n.round - 1] === "FAIL";
      result(n.stem, "spec-evaluator", { verdict: { overall: fail ? "FAIL" : "PASS", criteria: cases.map((c, i) => ({ criterion: c, verdict: fail && !i ? "FAIL" : "PASS" })) } });
    },
    hunt: () => {
      dispatch("hunt");
      put(cwd, local("qa/hunt-report.md"), "---\ncharters: 1\n---\n");
      result("hunt", "qa-edge-hunter", { discoveries: findings });
    },
    census: () => put(cwd, local("reports/hammer-census.json"), { verdict: "ship-now", cut_list: [], ship_blocking: [] }),
    report: () => put(cwd, "shapeup/w/REPORT.md", "# shipped\n"),
    reflect: () => put(cwd, local("learning/candidates.json"), { schema_version: 1, candidates: [] }),
    learn: () => { dispatch("learn"); result("learn", "building"); },
    close: (n) => K("order", "close", "--slug", "w", "--status", n.status, "--cause", "drive"),
  };

  const gate = (n) => {
    const round = n.round ? ["--round", String(n.round)] : [];
    const judged = verdicts[n.round - 1] === "FAIL" ? "fail" : "pass";
    const scripted = [answers[n.gate]].flat();
    const count = trail.filter((t) => t.step === n.step).length;
    const forced = scripted[Math.min(count, scripted.length - 1)];
    if (!forced) {
      const auto = K("gate", "--resolve", n.gate, "--auto", "--slug", "w", ...round, ...(n.gate === "L3" ? ["--verdict", judged] : []));
      if (auto.status === 0) return auto.out.decision;
    }
    const usual = { L0: "proceed", L1: "proceed", L2: "proceed", L3: judged === "fail" ? "stop" : "pass", QA: "skip", H: "accept-cut-list", L4: "ship", "COACH-1": "skip" };
    const decision = forced ?? usual[n.gate];
    const r = K("gate", "--resolve", n.gate, "--answer", decision, "--by", "agent:gate-agent", "--slug", "w", ...round);
    if (![0, 5].includes(r.status)) throw new Error(`gate ${n.gate} refused ${decision}: ${r.out?.reason ?? r.err}`);
    return r.out?.decision ?? decision;
  };

  /** Follow `run next` to the end, or until `until` says so. `flags` go to every ask. */
  const drive = async ({ until = () => false, flags = [], max = 80 } = {}) => {
    for (let i = 0; i < max; i++) {
      const n = next(...flags);
      if (!n?.step) throw new Error(`no next step after ${trail.at(-1)?.step}: ${n?.reason}`);
      if (until(n, trail)) return n;
      if (n.wait) throw new Error(`stuck waiting at ${n.step}`);
      const t = { step: n.step, round: n.round ?? null };
      if (n.runs === "gate") t.answer = gate(n);
      else if (act[n.step]) await act[n.step](n);
      trail.push(t);
      if (n.step === "ended") return n;
      await pause();
    }
    throw new Error(`no ending after ${max} steps: ${trail.slice(-6).map((t) => t.step).join(" > ")}`);
  };
  return { cwd, K, next, drive, trail, orders, act, dispatch, result, done: s.done,
    path: () => trail.map((t) => t.step + (t.round ? t.round : "")).filter((x, i, a) => x !== a[i - 1]).join(" "),
    has: (p) => existsSync(join(cwd, p)) };
}
