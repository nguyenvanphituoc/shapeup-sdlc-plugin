// The envelope check, executed in both of its modes: as the dispatch gate the host calls before an
// agent leaves, and as the command the loop runs over a result before it applies it.
//
// An order that does not match the schema never reaches a worker; a result that does not is sent back
// once. The gate fails open when no order is named (a standalone run stays free) and closed on one
// that is named and wrong, and that asymmetry is the thing worth pinning.
import { join } from "node:path";
import { scratch, put, kernel } from "../lib/fixture.mjs";

const ORDER = {
  schema_version: 1, order_id: "demo/orient", worker: "orient", mode: "orchestrated",
  operation: "orient", payload: { feature: "demo" },
};
const RESULT = { schema_version: 1, order_id: "demo/orient", worker: "orient", status: "done" };

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (cond, msg) => (cond ? ok(msg) : fail(msg));
  const ORDER_SCHEMA = join(ROOT, "kernel/schemas/work-order.schema.json");
  const RESULT_SCHEMA = join(ROOT, "kernel/schemas/work-result.schema.json");
  const s = scratch("envelope", { git: true });
  try {
    const cwd = s.dir;

    section("envelope — the order gate fires before a dispatch leaves");
    const gate = (toolInput) => kernel(ROOT, ["verify", "envelope"], {
      cwd, input: JSON.stringify({ tool_name: "Agent", tool_input: toolInput, cwd }),
      env: { SHAPEUP_DECISIONS_PATH: join(cwd, "decisions.jsonl") },
    });
    const denies = (r) => r.out?.hookSpecificOutput?.permissionDecision === "deny";
    const good = put(cwd, ".shapeup/demo/orders/orient.json", ORDER);
    const unopened = gate({ prompt: `--order "${good}"` });
    check(denies(unopened) && unopened.out.hookSpecificOutput.permissionDecisionReason.includes("order open"), "a valid order that was never opened denies the dispatch and says how to open it");
    kernel(ROOT, ["order", "open", "--slug", "demo", "--order", good], { cwd });
    check(!denies(gate({ prompt: `--order "${good}"` })) , "a schema-valid order is let through");
    const noWorker = put(cwd, ".shapeup/demo/orders/no-worker.json", { ...ORDER, worker: undefined });
    check(denies(gate({ prompt: `--order "${noWorker}"` })), "an order missing a required field denies the dispatch");
    const badMode = put(cwd, ".shapeup/demo/orders/bad-mode.json", { ...ORDER, mode: "freestyle" });
    check(denies(gate({ prompt: `--order "${badMode}"` })), "an order with a value outside the enum denies the dispatch");
    const retired = put(cwd, ".shapeup/demo/orders/spike.json", { ...ORDER, operation: "spike" });
    check(denies(gate({ prompt: `--order "${retired}"` })), "an order for an operation the schema no longer carries denies the dispatch");
    check(denies(gate({ prompt: `--order "${join(cwd, "nope.json")}"` })), "an order path that does not exist denies the dispatch");
    check(!denies(gate({ prompt: "a plain prompt with no order" })), "no --order named: a standalone dispatch stays free (fail-open)");
    check(denies(gate({ skill_args: `--order=${noWorker}` })) , "the order is found through the Skill form of the call as well");

    section("envelope — an order written the way the shipped instructions say is accepted");
    const documented = {
      orient: ["orient", { pitch: "p.md", feature: "demo", spec_folder: "shapeup/demo/spec/" }],
      execute: ["task-executor", { scope_contract: "shapeup/demo/spec/scopes/a.md", tasks: [{ id: "TASK-001", body_path: "t.md" }], verify: { test_cmd: "node --test" }, round: 1 }],
      fix: ["task-executor", { scope_contract: "shapeup/demo/spec/scopes/a.md", tasks: [], verify: { test_cmd: "node --test" }, round: 2, bugs: [], digested_errors: [], trial_history: [] }],
      evaluate: ["spec-evaluator", { spec_folder: "s/", feature: "demo", dimensions: ["spec-conformance"], run_cmd: "npm start", t0_artifacts: [], build_gate: "b.md", round: 1 }],
      hunt: ["qa-edge-hunter", { feature: "demo", spec_folder: "s/", eval_report: "e.md", app_url: null, round: 1 }],
      plan: ["building", { step: "plan", feature: "demo", spec_folder: "s/" }],
      learn: ["building", { feature: "demo" }],
    };
    for (const [operation, [worker, payload]] of Object.entries(documented)) {
      const file = put(cwd, `documented/${operation}.json`, { ...ORDER, operation, worker, payload });
      check(kernel(ROOT, ["verify", "envelope", file, ORDER_SCHEMA], { cwd }).status === 0, `a documented ${operation} order passes the schema`);
    }
    const notAPath = put(cwd, "documented/bad-scope.json", { ...ORDER, operation: "execute", worker: "task-executor", payload: { scope_contract: "a" } });
    check(kernel(ROOT, ["verify", "envelope", notAPath, ORDER_SCHEMA], { cwd }).status === 1, "a scope_contract that names no contract file is refused");

    section("envelope — a result is checked before the loop applies it");
    const check_ = (file, schema) => kernel(ROOT, ["verify", "envelope", file, schema], { cwd });
    check(check_(put(cwd, "ok-result.json", RESULT), RESULT_SCHEMA).status === 0, "a valid result exits 0");
    check(check_(put(cwd, "bad-status.json", { ...RESULT, status: "finished" }), RESULT_SCHEMA).status === 1,
      "a status outside done/partial/escalated/failed exits 1 and names the path");
    check(check_(put(cwd, "no-id.json", { schema_version: 1, status: "done" }), RESULT_SCHEMA).status === 1, "a result with no order_id exits 1");
    check(check_(good, ORDER_SCHEMA).status === 0, "the same command validates an order against the order schema");
    check(check_(join(cwd, "absent.json"), RESULT_SCHEMA).status === 1, "a result that was never written exits 1");
  } finally { s.done(); }
}
