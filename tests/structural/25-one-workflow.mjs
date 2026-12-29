// One workflow, executed: the kernel answers a gate by itself only over evidence nothing contests, and hands it
// to the gate agent otherwise — with no launch switch that chooses between the two.
import { join } from "node:path";
import { scratch, put, kernel, slurp, fire, existsSync, json } from "../lib/fixture.mjs";

const PLAN = (risk = "handled by a test") => `---
schema_version: 1
feature: w
---
## Requirements
| req | clause |
|---|---|
| REQ-1 | a file exists |

## Cases
| case | req | kind | expect | check |
|---|---|---|---|---|
| 1 | REQ-1 | happy | there | test -f a.mjs |
| 2 | REQ-1 | boundary | | n/a: one file |
| 3 | REQ-1 | invalid | | n/a: no input |
| 4 | REQ-1 | state | | n/a: static |
| 5 | REQ-1 | failure | | n/a: static |

## Flows
| place | affordance | slice |
|---|---|---|
| n/a: no user surface | | |

## Slices
| slice | reqs | files | entry_call_site |
|---|---|---|---|
| S1 | [REQ-1] | [a.mjs] | n/a: a library |

## Risks
| risk | answer | cut |
|---|---|---|
| a rabbit hole | ${risk} | |
`;

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (c, m) => (c ? ok(m) : fail(m));
  const s = scratch("one", { git: true });
  try {
    const cwd = s.dir;
    put(cwd, ".gitignore", ".shapeup/\n");
    const K = (a) => kernel(ROOT, [...a, "--cwd", cwd], { cwd });
    const auto = (id, extra = []) => K(["gate", "--resolve", id, "--auto", "--slug", "w", "--round", "1", ...extra]);
    const rows = () => slurp(join(cwd, ".shapeup/w/gates.jsonl")).split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const opened = kernel(ROOT, ["init", "run", "--slug", "w", "--intake-text", "t", "--full", "--cwd", cwd], { cwd });
    check(opened.status === 0 && /--full retired and ignored/.test(opened.err) && !("full" in json(join(cwd, ".shapeup/w/run-args.json"))), "--full is accepted, ignored, and absent from the launch record");

    section("gates — Plan Review is answered over a clean plan with no open risk, and by nobody else's guess");
    let r = auto("L1");
    check(r.status === 4 && r.out?.status === "needs-gate-agent" && /no plan/.test(r.out.reason), "no plan: handed to the gate agent");
    const before = rows().length;
    put(cwd, "shapeup/w/plan.md", PLAN(""));
    check(auto("L1").status === 4 && rows().length === before, "an open risk contests it, and nothing is ledgered");
    put(cwd, "shapeup/w/plan.md", PLAN());
    r = auto("L1");
    check(r.status === 0 && rows().at(-1)?.source === "mechanical" && rows().at(-1)?.gate === "L1", "a clean plan: proceed, source mechanical");
    check(K(["gate", "--resolve", "L1a", "--slug", "w", "--answer", "proceed"]).status === 2, "the retired planning gates are unknown ids");
    check(K(["gate", "--resolve", "L1", "--slug", "w", "--auto", "--answer", "proceed"]).status === 2, "--auto takes no answer");

    section("gates — Round Close, Verdict, QA, Cut-List Review, Retro");
    check(auto("L2").status === 4, "no slice green: Round Close is not the kernel's to cross");
    put(cwd, "a.mjs", "export const a = 1;\n");
    check(K(["verify", "t0", "shapeup/w/plan.md", "--slice", "S1", "--round", "1", "--attempt", "1"]).status === 0, "the slice is witnessed");
    check(auto("L2").status === 0, "every slice green: proceed");
    check(auto("L3", ["--verdict", "pass"]).status === 4, "a verdict with no evaluation result on disk is not recorded");
    put(cwd, ".shapeup/w/results/evaluate-r1.json", { status: "done", verdict: { overall: "PASS", criteria: [{ criterion: "1", verdict: "PASS" }] } });
    check(auto("L3", ["--verdict", "pass"]).out?.decision === "pass", "a passing round is recorded as pass");
    check(auto("L3", ["--verdict", "fail"]).out?.decision === "loop", "a failed round with budget left loops");
    check(K(["gate", "--resolve", "L3", "--auto", "--slug", "w", "--round", "9", "--verdict", "fail"]).status === 4, "and a round with no result is the gate agent's");
    check(auto("QA").status === 4, "after a failed verdict nothing past the build is the kernel's to answer");
    auto("L3", ["--verdict", "pass"]);
    check(auto("QA").out?.decision === "run", "every passing run is hunted");
    check(auto("H").status === 4, "the cut list is not accepted before the census exists");
    put(cwd, ".shapeup/w/reports/hammer-census.json", { verdict: "ship-now" });
    put(cwd, ".shapeup/w/results/hunt.json", { status: "done", discoveries: [{ title: "x" }] });
    r = auto("H");
    check(r.status === 4 && /1 finding/.test(r.out?.reason ?? ""), "a QA finding sends the cut list to the gate agent");
    put(cwd, ".shapeup/w/results/hunt.json", { status: "done", discoveries: [] });
    check(auto("H").status === 0, "no finding and every slice green: the kernel accepts the list");
    check(auto("COACH-1").status === 4, "this run failed a round, so Retro Ownership is the gate agent's");
    check(auto("L0").status === 4, "Intake & Config has no mechanical answer");

    section("run — what a watcher asks, and the probes");
    put(cwd, ".shapeup/w/override.md", "prefer the smaller diff");
    const st = K(["run", "status", "--slug", "w"]).out;
    check(st?.override === "prefer the smaller diff" && st.gates.some((g) => /L1 proceed \(mechanical\)/.test(g)), "status shows a person's override and who answered each gate");
    const receipt = (order_id, skill_invoked) => JSON.stringify({ order_id, skill_invoked, usage: { duration_ms: 60000, tokens_total: 10 } });
    put(cwd, ".shapeup/w/receipts/dispatch.jsonl", `${receipt("w/S1-r1-a1", "task-executor")}\n${receipt("w/hunt", "qa-edge-hunter")}\n`);
    const bought = K(["run", "report", "--slug", "w"]).out?.rows ?? [];
    check(bought.find((x) => x.by === "task-executor")?.changed === "yes" && bought.find((x) => x.by === "qa-edge-hunter")?.changed === "no", "a build that kept an attempt changed the run; a hunt that filed nothing did not");
    check(K(["order", "open", "--slug", "w", "--order", put(cwd, ".shapeup/w/orders/S1-r1-a1.json", { schema_version: 1, order_id: "w/S1-r1-a1", worker: "task-executor", mode: "orchestrated", operation: "execute", payload: { slice: "S1" }, substrate: { allowed: ["a.mjs"] } })]).status === 0, "an order id may carry the slice's own name, capital and all");
    const rep = K(["run", "report", "--slug", "w"]).out;
    check(rep?.rows?.some((x) => x.step === "gate L1" && x.by === "mechanical" && x.changed === "no") && rep.rows.some((x) => x.step === "slice checks"), "the report lists each step that ran, from the ledgers");
    put(cwd, "shapeup/w/project-profile.md", "---\nsetup_probe: exit 1\n---\n");
    check(K(["run", "setup", "--slug", "w"]).status === 1, "a failing setup_probe refuses before an executor meets it");
    put(cwd, "shapeup/w/project-profile.md", "---\nsetup_probe: exit 0\nserve_cmd: node -e \"setInterval(()=>{},1000)\"\nready_probe: exit 0\n---\n");
    check(K(["run", "setup", "--slug", "w"]).status === 0, "a passing one lets the run go on");
    const w = K(["run", "warm", "--slug", "w"]);
    check(w.status === 0 && w.out?.pid > 0, "the app is served once and waited for");
    const again = K(["run", "warm", "--slug", "w"]);
    check(again.status === 0 && again.out?.pid === w.out?.pid && again.out?.already === true, "a second call finds it serving and starts no second copy");
    check(K(["run", "warm", "--slug", "w", "--stop"]).status === 0 && !existsSync(join(cwd, ".shapeup/w/warm.json")), "and stopped");

    section("run — the fence canary reads the run's id, and a run never asks a person");
    const { judge, canary } = await import(join(ROOT, "kernel/verify/fence-canary.mjs"));
    const c = canary("w");
    const row = { hook: "sandbox-guard", verdict: "deny", rule: "tier-direction", subject: c.rel, at: new Date(2000).toISOString(), run_id: "A" };
    check(judge({ onDisk: false, rows: [row], since: 1000, rel: c.rel, runId: "A" }).ok, "a refusal carrying the run's id passes");
    check(!judge({ onDisk: false, rows: [{ ...row, run_id: null }], since: 1000, rel: c.rel, runId: "A" }).ok, "one with no run id does not");
    const spine = (tool_name, tool_input) => fire(ROOT, "hooks/safety-spine.mjs", { hook_event_name: "PreToolUse", tool_name, tool_input, cwd, session_id: "s1" }, { cwd });
    spine("Bash", { command: 'node "/p/kernel/harness.mjs" order open --slug w --order o.json' });
    check(/"permissionDecision":"deny"/.test(spine("AskUserQuestion", {}).raw), "AskUserQuestion is refused to the session driving an open run");
  } finally { s.done(); }
}
