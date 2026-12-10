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

  section("profile — the probes a run uses are declared and asked for");
  const props = ctx.readJSON(join(ROOT, "kernel/schemas/domain.schema.json")).$defs.ProjectProfile.properties;
  const asked = readFileSync(join(ROOT, "skills/building/resources/intake/open-run.md"), "utf8");
  for (const key of ["setup_probe", "serve_cmd", "ready_probe"]) check(key in props && asked.includes(`\`${key}\``), `${key} is in the profile schema and in the instruction that writes the profile`);

  section("report — where the wall clock went, and what deciding cost");
  const t = scratch("time", { git: true });
  try {
    const at = (m) => new Date(Date.UTC(2026, 0, 1, 0, m)).toISOString();
    put(t.dir, ".shapeup/w/receipt.json", { run_id: "r1", started_at: at(0) });
    put(t.dir, ".shapeup/w/gates.jsonl", [["L0", 0], ["L1", 4], ["L2", 9], ["L3", 12], ["L4", 15]].map(([gate, m]) => JSON.stringify({ gate, status: "ok", at: at(m), run_id: "r1", round: 1, decision: "x", source: "mechanical" })).join("\n") + "\n");
    put(t.dir, ".shapeup/active-scope", { slug: "w" });
    const timed = fire(ROOT, "hooks/dispatch-receipt.mjs", { hook_event_name: "PostToolUse", tool_name: "Agent", tool_input: { subagent_type: "shapeup-sdlc-plugin:gate-agent", prompt: "gate L1" }, tool_response: { status: "completed", agentType: "shapeup-sdlc-plugin:gate-agent", totalDurationMs: 90000, totalTokens: 500 }, cwd: t.dir }, { cwd: t.dir });
    check(timed.rows.at(-1)?.rule === "gate-timed", "a gate agent's dispatch is timed, and the ledger says so");
    const rep = kernel(ROOT, ["run", "report", "--slug", "w", "--cwd", t.dir], { cwd: t.dir }).out;
    check(rep?.phases?.find((x) => x.phase === "plan")?.minutes === 4 && rep.phases.find((x) => x.phase === "build r1")?.minutes === 5, "planning and building have their own minutes");
    check(rep.total_minutes === 15 && rep.phases.reduce((n, x) => n + x.minutes, 0) === 15, "the phases add up to the whole run: nothing is unaccounted");
    check(rep.rows.find((x) => x.by === "gate-agent")?.minutes === 1.5 && /\| plan \| 4 \|/.test(rep.markdown), "the gate agent's own time is a row, and the phase table is in the markdown");
  } finally { t.done(); }

  section("fence — the builder cannot write round it with a heredoc");
  const h = scratch("heredoc", { git: true });
  try {
    put(h.dir, ".shapeup/active-order", { slug: "w", order_path: "o.json" });
    const bash = (command, agent_type = "shapeup-sdlc-plugin:task-executor") => /"permissionDecision":"deny"/.test(fire(ROOT, "hooks/safety-spine.mjs", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd: h.dir, agent_id: "a1", agent_type }, { cwd: h.dir }).raw);
    check(bash("cat > src/a.mjs <<'EOF'\nexport const a = 1;\nEOF"), "cat > file <<EOF into the project is refused");
    check(bash("cat <<EOF >> src/a.mjs\nx\nEOF") && bash("tee src/b.mjs <<EOF\nx\nEOF"), "so are the other two spellings");
    check(!bash("node --input-type=module <<'EOF'\nif (1 << 2 > 0) console.log(1)\nEOF"), "a script fed to a program writes nothing, whatever its body holds");
    check(!bash("cat > /tmp/probe.mjs <<EOF\nx\nEOF") && !bash("cat > .shapeup/w/qa/p.mjs <<EOF\nx\nEOF"), "scratch space and the run trace are not the project");
    check(!bash("cat > src/a.mjs <<EOF\nx\nEOF", "general-purpose") && !bash("npm test > out.log 2>&1"), "only the builder, and only a heredoc");
  } finally { h.done(); }

  section("round checks — the whole tree is judged once a round, and nothing passes over a red one");
  const c = scratch("rounds", { git: true });
  try {
    const cwd = c.dir;
    const K = (a) => kernel(ROOT, [...a, "--cwd", cwd], { cwd });
    put(cwd, ".gitignore", ".shapeup/\n");
    K(["init", "run", "--slug", "w", "--intake-text", "t", "--max-rounds", "3"]);
    put(cwd, "shapeup/w/project-profile.md", "---\nround_checks: [test -f lint-ok, test -f a.mjs]\n---\n");
    put(cwd, "shapeup/w/plan.md", PLAN());
    let p = K(["plan", "check", "--slug", "w"]);
    check(p.status === 1 && p.out.problems.every((x) => x.rule === "case-round-check"), "a case that repeats a round check is refused");
    put(cwd, "shapeup/w/plan.md", PLAN().replaceAll("test -f a.mjs", "test -s a.mjs"));
    check(K(["plan", "check", "--slug", "w"]).status === 0, "its own narrower command is accepted");
    put(cwd, "a.mjs", "a\n");
    const t0 = (round) => K(["verify", "t0", "shapeup/w/plan.md", "--slice", "S1", "--round", String(round), "--attempt", "1"]);
    const auto = (id, round = 1, extra = []) => K(["gate", "--resolve", id, "--auto", "--slug", "w", "--round", String(round), ...extra]);
    t0(1);
    check(auto("L2").status === 4 && /have not run/.test(auto("L2").out.reason), "Round Close waits for them");
    check(K(["run", "checks", "--slug", "w", "--round", "1"]).status === 1, "a red one exits 1");
    check(/red/.test(auto("L2").out?.reason ?? ""), "and Round Close is not the kernel's over it");
    put(cwd, ".shapeup/w/results/evaluate-r1.json", { status: "done", verdict: { overall: "PASS", criteria: [1, 2, 3, 5].map((i) => ({ criterion: `REQ-1.${i}`, verdict: "PASS" })) } });
    check(auto("L3", 1, ["--verdict", "pass"]).status === 4, "nor is a pass, whatever the judge said");
    K(["gate", "--resolve", "L3", "--answer", "loop", "--by", "agent:gate-agent", "--slug", "w", "--round", "1"]);
    check(K(["plan", "next", "--slug", "w", "--round", "2"]).out?.ready?.length === 1, "the next round has the slices to rebuild");
    put(cwd, "lint-ok", "");
    t0(2);
    K(["run", "checks", "--slug", "w", "--round", "2"]);
    check(auto("L2", 2).status === 0, "green and newer than every witness: Round Close proceeds");
    await new Promise((r) => setTimeout(r, 20));
    t0(2);
    check(/run them again/.test(auto("L2", 2).out?.reason ?? ""), "a slice witnessed afterwards makes the record stale");
    K(["run", "checks", "--slug", "w", "--round", "2"]);
    put(cwd, ".shapeup/w/results/evaluate-r2.json", { status: "done", verdict: { overall: "PASS", criteria: [1, 2, 3, 5].map((i) => ({ criterion: `REQ-1.${i}`, verdict: "PASS" })) } });
    check(auto("L3", 2, ["--verdict", "pass"]).status === 0, "with them green the pass is recorded");
    check(K(["run", "report", "--slug", "w"]).out?.rows?.some((x) => x.step === "round checks r1" && x.changed === "yes"), "the report shows what they cost and that they caught something");
  } finally { c.done(); }

  section("gate agent — it runs the command it was sent");
  check(!/the loop sent>\/kernel\/harness\.mjs/.test(readFileSync(join(ROOT, "skills/gate-agent/SKILL.md"), "utf8")), "the instruction does not append the kernel's path to a command that already carries it");
}
