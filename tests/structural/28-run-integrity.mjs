// What a run may not do over weak evidence: record a pass nobody gave, answer a gate from a replaced run's files,
// keep a withdrawn sign-off, dispatch a worker with no order, or stay fenced by a worker that never answered.
import { join } from "node:path";
import { scratch, put, kernel, json, slurp, denied, existsSync } from "../lib/fixture.mjs";

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (c, m) => (c ? ok(m) : fail(m));
  const s = scratch("integrity", { git: true });
  try {
    const cwd = s.dir;
    const K = (...a) => kernel(ROOT, [...a, "--cwd", cwd], { cwd });
    const init = (...extra) => K("init", "run", "--slug", "w", "--intake-text", "t", ...extra);
    const gate = (id, answer, ...extra) => K("gate", "--resolve", id, "--slug", "w", "--round", "1", "--answer", answer, ...extra);
    const lastRow = () => JSON.parse(slurp(join(cwd, ".shapeup/w/gates.jsonl")).trim().split("\n").at(-1));
    const evaluation = (overall) => put(cwd, ".shapeup/w/results/evaluate-r1.json", { status: "done", verdict: { overall, criteria: [{ criterion: "1", verdict: overall }] } });
    init();

    section("verdict — a pass is the evaluator's, whoever answers");
    let r = gate("L3", "pass");
    check(r.status === 4 && r.out?.refused === "pass", "no evaluation on disk: pass is refused");
    evaluation("FAIL");
    check(gate("L3", "pass").status === 4, "an evaluation that says FAIL: pass is refused");
    check(gate("L3", "loop", "--verdict", "pass").status === 4, "and so is a pass stated beside another answer");
    check(gate("L3", "loop").status === 0, "loop is still answerable");
    evaluation("PASS");
    check(gate("L3", "pass").status === 0 && lastRow().verdict === "pass", "an evaluation that says PASS is recorded as pass");

    section("sign-off — the latest answer is the one that stands");
    put(cwd, ".shapeup/w/reports/hammer-census.json", { verdict: "ship-now", cut_list: [], ship_blocking: ["core broken"] });
    gate("QA", "skip");
    r = gate("L4", "ship");
    check(r.status === 4 && r.out?.census === "cannot-ship", "a census naming a ship-blocking item cannot ship, whatever its verdict says");
    put(cwd, ".shapeup/w/reports/hammer-census.json", { verdict: "ship-now", cut_list: [], ship_blocking: [] });
    check(gate("L4", "ship").status === 0, "a clear census signs off");
    gate("L4", "hold");
    check(K("order", "close", "--slug", "w", "--status", "shipped").status === 1, "a later hold withdraws the sign-off");

    section("--force — nothing of the replaced run answers the new one");
    check(init("--force").status === 0, "the run reopens");
    check(!existsSync(join(cwd, ".shapeup/w/results/evaluate-r1.json")) && !existsSync(join(cwd, ".shapeup/w/reports/hammer-census.json")), "the old evaluation and census are archived");
    check(K("gate", "--resolve", "L3", "--auto", "--slug", "w", "--round", "1", "--verdict", "pass").status === 4, "so the kernel records no pass from them");

    section("no judge — a run launched with --no-eval never records a pass");
    check(init("--force", "--no-eval").status === 0, "the run reopens with no evaluation");
    check(gate("L3", "pass").status === 0 && lastRow().verdict === "not-evaluated", "its crossing says not-evaluated");

    section("a worker that never answered, and one dispatched with no order");
    const order = put(cwd, ".shapeup/w/orders/hunt.json", { schema_version: 1, order_id: "w/hunt", worker: "qa-edge-hunter", mode: "orchestrated", operation: "hunt", payload: { feature: "w" }, substrate: { allowed: [], frozen: [".shapeup/w/**"], own: [".shapeup/w/qa/**"] } });
    check(K("order", "open", "--slug", "w", "--order", order).status === 0, "the order opens");
    r = K("order", "abandon", "--slug", "w");
    check(r.status === 0 && r.out?.abandoned?.join() === "hunt" && json(join(cwd, ".shapeup/w/results/hunt.json")).synthetic === true, "order abandon answers it with a self-labelled marker");
    const envelope = (subagent_type) => kernel(ROOT, ["verify", "envelope"], { cwd, input: JSON.stringify({ tool_name: "Agent", tool_input: { subagent_type, prompt: "build it" }, cwd }), env: { SHAPEUP_DECISIONS_PATH: join(cwd, "ledger.jsonl") } });
    check(denied(envelope("shapeup-sdlc-plugin:task-executor")), "a worker agent with no --order is denied");
    check(!denied(envelope("shapeup-sdlc-plugin:gate-agent")) && !denied(envelope("general-purpose")), "the gate agent and any other agent are not");

    section("lessons — a delta of the wrong shape is refused");
    put(cwd, "delta.json", { operations: [] });
    check(K("kb", "apply", "--slug", "w", "--delta", join(cwd, "delta.json")).status !== 0, "an object where a list belongs is not an empty success");
  } finally { s.done(); }
}
