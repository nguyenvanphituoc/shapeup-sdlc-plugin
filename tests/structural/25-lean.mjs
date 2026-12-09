// The lean default, executed: a plan is checked, signals are computed from it, and a gate is answered
// mechanically — or handed to the gate agent — with the source read back from the ledger.
import { join } from "node:path";
import { scratch, put, kernel, slurp, fire, existsSync } from "../lib/fixture.mjs";

const PLAN = (o = {}) => `---
scope_id: plan
allowed_file_substrate: [${o.files ?? "src/a.mjs, tests/a.test.mjs"}]
e2e_verification_fixtures: [node --test tests/a.test.mjs]
${o.extra ?? ""}---
## Requirements
| req | check |
|---|---|
| REQ-1 | ${o.check ?? "node --test tests/a.test.mjs"} |
`;

import { rmSync } from "node:fs";
const require_unlink = (cwd) => rmSync(join(cwd, ".shapeup/active-scope"), { force: true });

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (c, m) => (c ? ok(m) : fail(m));
  const s = scratch("lean", { git: true });
  try {
    const cwd = s.dir;
    const k = (a) => kernel(ROOT, ["lean", ...a, "--slug", "w", "--cwd", cwd], { cwd });
    const rows = () => slurp(join(cwd, ".shapeup/w/gates.jsonl")).split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const plan = (o) => put(cwd, "shapeup/w/plan.md", PLAN(o));
    kernel(ROOT, ["init", "run", "--slug", "w", "--intake-text", "t"], { cwd });

    section("lean — the plan is checked before anything is paid for");
    check(k(["check"]).status === 1, "no plan: check fails");
    plan({ check: "—" });
    check(k(["check"]).out?.problems?.some((p) => /REQ-1 has no runnable check/.test(p)), "a requirement with no check is named");
    put(cwd, "shapeup/w/plan.md", PLAN().replace("| REQ-1 |", "| REQ-1: it parses the input |"));
    check(k(["check"]).out?.problems?.some((p) => /first cell must be only its id/.test(p)), "a clause in the id cell is refused here, where the Round Close gate would refuse it later");
    plan();
    check(k(["check"]).status === 0, "a plan with files, a fixture and a check per REQ passes");

    section("lean — signals come from the plan, never from a model's feeling");
    const sig = () => (k(["signals"]).out?.signals ?? []).map((x) => x.signal);
    check(sig().length === 0, "a small plan earns nothing: the default stays plan → do → check → act");
    plan({ files: "src/auth/login.mjs, tests/a.test.mjs" });
    check(sig().includes("qa"), "a risky path asks for the QA hunt");
    plan({ files: Array.from({ length: 9 }, (_, i) => `src/f${i}.mjs`).join(", ") });
    check(sig().includes("spec"), "more than eight files asks for the spec tree");
    plan({ files: "stats/*.mjs" });
    check(sig().includes("orient"), "a glob in place of files asks for Orient: the plan cannot say what it touches");
    plan({ extra: "unresolved_risks: [which parser]\n" });
    check(sig().includes("orient"), "an unresolved risk asks for Orient");
    check((k(["signals", "--full"]).out?.signals ?? []).some((x) => x.signal === "full"), "--full names itself");

    section("lean — a gate is answered mechanically, or handed to the gate agent");
    plan();
    let r = k(["gate", "--gate", "L1a"]);
    check(r.status === 0 && rows().at(-1)?.source === "mechanical" && rows().at(-1)?.decision === "proceed", "L1a is answered, and the ledger names the source mechanical");
    r = k(["gate", "--gate", "L2"]);
    check(r.status === 4 && r.out?.status === "needs-gate-agent", "L2 with no T0 trial is not answered");
    put(cwd, ".shapeup/w/t0/trials.jsonl", JSON.stringify({ round: 1, attempt: 1, scope_id: "plan", status: "kept", score: { fixtures_passed: 1, fixtures_total: 1, db_probe: null } }) + "\n");
    check(k(["gate", "--gate", "L2"]).status === 0, "L2 over a green trial proceeds: the plan's requirement rows stand where a board would");
    plan({ extra: "unresolved_risks: [x]\n" });
    check(k(["gate", "--gate", "L1a"]).status === 4, "a signal hands L1a to the gate agent");
    plan();
    check(k(["gate", "--gate", "L1a", "--full"]).status === 4, "--full hands every gate to the gate agent");
    check(k(["gate", "--gate", "L4"]).status === 4, "L4 still needs a census: the resolver's rules apply to a mechanical answer");

    put(cwd, ".shapeup/w/override.md", "prefer the smaller diff");
    check(k(["status"]).out?.override === "prefer the smaller diff" && k(["status"]).out?.gates?.some((g) => /L1a proceed \(mechanical\)/.test(g)), "status shows a person's override and who answered each gate");

    const rep = k(["report"]).out;
    check(rep?.rows?.some((r) => r.step === "gate L1a" && r.by === "mechanical" && r.changed === "no") && rep?.rows?.some((r) => r.step === "T0 witness"), "the report lists each step that ran, from the ledgers, and says a mechanical answer changed nothing");

    put(cwd, "mathx-ok.mjs", "");
    put(cwd, "shapeup/w/plan.md", PLAN({ files: "a.mjs" }).replace("node --test tests/a.test.mjs]", "node -e 0]"));
    check(kernel(ROOT, ["verify", "t0", "shapeup/w/plan.md", "--round", "1", "--attempt", "1", "--cwd", cwd], { cwd }).status === 0 && existsSync(join(cwd, ".shapeup/w/t0/trials.jsonl")), "T0 over plan.md files its trial in the run's own ledger, with no --out");

    put(cwd, "shapeup/w/plan.md", PLAN());
    put(cwd, ".shapeup/w/results/evaluate-r1.json", "{}");
    const l3 = k(["gate", "--gate", "L3", "--verdict", "pass"]);
    check(l3.status === 0 && rows().at(-1)?.decision === "pass", "a passing round is recorded as pass, not as a loop that never happened");
    check(k(["gate", "--gate", "L3", "--verdict", "fail"]).out?.decision === "loop", "a failed round is recorded as loop");

    section("lean — the profile's setup probe is a preflight, and the app is served once");
    put(cwd, "shapeup/w/project-profile.md", "---\nsetup_probe: exit 1\nserve_cmd: node -e \"setInterval(()=>{},1000)\"\nready_probe: exit 0\n---\n");
    check(k(["setup"]).status === 1, "a setup_probe that fails refuses before any executor meets it");
    put(cwd, "shapeup/w/project-profile.md", "---\nsetup_probe: exit 0\nserve_cmd: node -e \"setInterval(()=>{},1000)\"\nready_probe: exit 0\n---\n");
    check(k(["setup"]).status === 0, "one that passes lets the run go on");
    const w = k(["warm"]);
    check(w.status === 0 && w.out?.pid > 0, "warm starts the app once and waits for the ready probe");
    check(k(["warm", "--gate", "stop"]).status === 0 && !existsSync(join(cwd, ".shapeup/w/warm.json")), "warm stop ends it and clears the record");

    section("lean — the fence canary reads the run's id, and a run never asks a person");
    const { judge, canary } = await import(join(ROOT, "kernel/verify/fence-canary.mjs"));
    const c = canary("w");
    const row = { hook: "sandbox-guard", verdict: "deny", rule: "tier-direction", subject: c.rel, at: new Date(2000).toISOString(), run_id: "A" };
    check(judge({ onDisk: false, rows: [row], since: 1000, rel: c.rel, runId: "A" }).ok, "a refusal carrying the run's id passes");
    check(!judge({ onDisk: false, rows: [{ ...row, run_id: null }], since: 1000, rel: c.rel, runId: "A" }).ok, "a refusal with no run id (a hook that never saw the run) does not");
    const ask = () => fire(ROOT, "hooks/safety-spine.mjs", { hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_input: {}, cwd }, { cwd });
    check(/"permissionDecision":"deny"/.test(ask().raw), "AskUserQuestion is refused while a run is open");
    require_unlink(cwd);
    check(!/"permissionDecision":"deny"/.test(ask().raw), "and permitted when no run is open");
  } finally { s.done(); }
}
