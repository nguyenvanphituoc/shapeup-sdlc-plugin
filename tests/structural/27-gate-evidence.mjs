// The cases where the kernel must not answer, accept or open on its own: each one is a way a run could carry on,
// or stall, over evidence that does not support it.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { scratch, put, kernel, slurp, fire } from "../lib/fixture.mjs";

const KINDS = ["happy", "boundary", "invalid", "state", "failure"];
const PLAN = ({ files = "[a.mjs]", answer = "handled", state = "n/a: pure" } = {}) => `## Requirements
| req | clause |
|---|---|
| REQ-1 | a thing |

## Cases
| case | req | kind | given | expect | check |
|---|---|---|---|---|---|
${KINDS.map((k, i) => `| REQ-1.${i + 1} | REQ-1 | ${k} | x | ${i ? "y" : "''"} | ${k === "state" ? state : "test -f a.mjs"} |`).join("\n")}

## Flows
| place | affordance | slice |
|---|---|---|
| n/a: none | | |

## Slices
| slice | reqs | files | entry_call_site |
|---|---|---|---|
| S1 | [REQ-1] | ${files} | n/a: lib |

## Risks
| risk | answer | cut |
|---|---|---|
| a rabbit hole | ${answer} | |
`;

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (c, m) => (c ? ok(m) : fail(m));
  const { planProblems, openRisks, parsePlan, sliceContract } = await import(join(ROOT, "kernel/shapeup/plan.mjs"));

  section("plan — a cell is read for what its column holds");
  check(sliceContract(parsePlan(PLAN({ files: "a.mjs, b.mjs" })), "S1").allowed_file_substrate.join("|") === "a.mjs|b.mjs", "a files cell without brackets is still two files");
  check(sliceContract(parsePlan(PLAN({ files: "`a.mjs`, `b.mjs`" })), "S1").allowed_file_substrate.join("|") === "a.mjs|b.mjs", "backticked names are names");
  check(planProblems(PLAN()).length === 0, "an expected value of '' is a value");
  for (const empty of ["~", "null", "''"]) {
    check(openRisks(parsePlan(PLAN({ answer: empty }))).length === 1, `a risk answered ${empty} is still open`);
    check(planProblems(PLAN({ state: empty })).some((p) => p.rule === "case-check"), `a check of ${empty} is no check`);
  }

  const s = scratch("evidence", { git: true });
  try {
    const cwd = s.dir;
    put(cwd, ".gitignore", ".shapeup/\n");
    const K = (a) => kernel(ROOT, [...a, "--cwd", cwd], { cwd });
    K(["init", "run", "--slug", "w", "--intake-text", "t", "--max-rounds", "3"]);
    put(cwd, "shapeup/w/plan.md", PLAN());
    put(cwd, "a.mjs", "a\n");
    const auto = (id, round = 1, extra = []) => K(["gate", "--resolve", id, "--auto", "--slug", "w", "--round", String(round), ...extra]);
    const answer = (id, decision, round = 1) => K(["gate", "--resolve", id, "--answer", decision, "--by", "agent:gate-agent", "--slug", "w", "--round", String(round)]);
    const rows = () => slurp(join(cwd, ".shapeup/w/gates.jsonl")).trim().split("\n").map((l) => JSON.parse(l));

    section("order — a sliced build order is fenced or it does not open");
    const open = (substrate) => {
      const p = put(cwd, ".shapeup/w/orders/S1-r1-a1.json", { schema_version: 1, order_id: "w/S1-r1-a1", worker: "task-executor", mode: "orchestrated", operation: "execute", payload: { slice: "S1" }, ...(substrate ? { substrate } : {}) });
      return K(["order", "open", "--slug", "w", "--order", p]);
    };
    check(open(null).status === 1, "an order with no substrate is refused");
    check(open({ allowed: [] }).status === 1, "and one that allows nothing");

    section("verdict — a pass is the evaluator's, not the caller's");
    K(["verify", "t0", "shapeup/w/plan.md", "--slice", "S1", "--round", "1", "--attempt", "1"]);
    const graded = (round, overall, status = "done") => put(cwd, `.shapeup/w/results/evaluate-r${round}.json`, { status, verdict: { overall, criteria: [1, 2, 3, 5].map((i) => ({ criterion: `REQ-1.${i}`, verdict: "PASS" })) } });
    graded(1, "FAIL");
    check(auto("L3", 1, ["--verdict", "pass"]).status === 4, "every row passing under an overall FAIL is not recorded as a pass");
    graded(1, "PASS", "failed");
    check(auto("L3", 1, ["--verdict", "pass"]).status === 4, "nor is a result that says it failed");

    section("loop — a round with no verdict still has something to fix");
    answer("L3", "loop", 1);
    put(cwd, ".shapeup/w/results/evaluate-r1.json", "");
    const next = K(["plan", "next", "--slug", "w", "--round", "2"]).out;
    check(next?.ready?.map((r) => r.slice).join() === "S1", "after a skipped evaluation (red build) every slice owes a rebuild");

    section("retro — a failed round is a lesson to look for");
    check(auto("COACH-1").status === 4, "a run that looped does not skip Retro Ownership by itself");

    section("verdict — the agent's pass is a pass without the flag repeated");
    graded(2, "PASS");
    answer("L3", "pass", 2);
    check(rows().at(-1).verdict === "pass", "the row records the verdict the answer states");
    check(auto("QA").out?.decision === "run", "and the gates after it read it as a pass");

    section("cut list — anything to cut is a decision");
    K(["verify", "t0", "shapeup/w/plan.md", "--slice", "S1", "--round", "2", "--attempt", "1"]);
    const census = (c) => put(cwd, ".shapeup/w/reports/hammer-census.json", c);
    census({ verdict: "ship-now", cut_list: ["a nice-to-have"] });
    check(auto("H", 2).status === 4, "a census that cuts something goes to the gate agent");
    census({ verdict: "ship-after-fixes", cut_list: [] });
    check(auto("H", 2).status === 4, "so does one that says fixes are needed");
    census({ verdict: "ship-now", cut_list: [] });
    put(cwd, ".shapeup/w/results/S1-r1-a1.json", { status: "done", discoveries: [{ marker: "+", line: "an edge" }] });
    check(auto("H", 2).status === 4, "and a discovery a builder reported");
    put(cwd, ".shapeup/w/results/S1-r1-a1.json", { status: "done", discoveries: [] });
    check(auto("H", 2).out?.decision === "accept-cut-list", "with nothing to cut the kernel accepts");

    section("questions — refused to the session driving the run, and only to it");
    const hook = (tool_name, tool_input, session_id) => fire(ROOT, "hooks/safety-spine.mjs", { hook_event_name: "PreToolUse", tool_name, tool_input, cwd, session_id }, { cwd });
    const denied = (r) => /"permissionDecision":"deny"/.test(r.raw);
    check(!denied(hook("AskUserQuestion", {}, "other")), "a pointer left by a dead run stops nobody's questions");
    hook("Bash", { command: 'node "/p/kernel/harness.mjs" plan next --slug w --round 2' }, "driver");
    check(denied(hook("AskUserQuestion", {}, "driver")), "the session that runs the loop is refused");
    check(!denied(hook("AskUserQuestion", {}, "other")), "another session in the same project is not");
    hook("Bash", { command: 'node "/p/kernel/harness.mjs" run status --slug w' }, "watcher");
    check(!denied(hook("AskUserQuestion", {}, "watcher")), "watching a run does not make a session its driver");
  } finally { s.done(); }

  section("gate agent — it runs the command it was sent");
  check(!/the loop sent>\/kernel\/harness\.mjs/.test(readFileSync(join(ROOT, "skills/gate-agent/SKILL.md"), "utf8")), "the instruction does not append the kernel's path to a command that already carries it");
}
