// A green check counts only if it could have been red: the builder says how it saw each quick check fail, the kernel
// names the cases nobody showed, and Round Close is not the kernel's to answer over them.
import { join } from "node:path";
import { rmSync } from "node:fs";
import { scratch, put, kernel } from "../lib/fixture.mjs";

const row = (n, kind, check, runs = "") => `| REQ-1.${n} | REQ-1 | ${kind} | x | y | ${check} | ${runs} |`;
const PLAN = `## Requirements
| req | clause |
|---|---|
| REQ-1 | a thing |

## Cases
| case | req | kind | given | expect | check | runs |
|---|---|---|---|---|---|---|
${row(1, "happy", "test -f a.mjs")}
${row(2, "boundary", "test -s a.mjs")}
${row(3, "invalid", "test -d .git", "round")}
${row(4, "state", "n/a: none")}
${row(5, "failure", "n/a: none")}

## Flows
| place | affordance | slice |
|---|---|---|
| n/a: none | | |

## Slices
| slice | reqs | files | entry_call_site |
|---|---|---|---|
| S1 | [REQ-1] | [a.mjs] | n/a: lib |

## Risks
| risk | answer | cut |
|---|---|---|
| a rabbit hole | handled | |
`;

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (c, m) => (c ? ok(m) : fail(m));
  const s = scratch("proofs", { git: true });
  const cwd = s.dir;
  const K = (...a) => kernel(ROOT, [...a, "--cwd", cwd], { cwd });
  try {
    put(cwd, ".gitignore", ".shapeup/\n");
    K("init", "run", "--slug", "w", "--intake-text", "t", "--max-rounds", "3");
    put(cwd, "shapeup/w/plan.md", PLAN);
    put(cwd, "a.mjs", "a\n");
    const proofs = (round = 1, slice = "S1") => K("plan", "proofs", "--slug", "w", "--slice", slice, "--round", String(round));
    const build = (round, list, extra = {}) => {
      put(cwd, `.shapeup/w/orders/S1-r${round}-a1.json`, { order_id: `w/S1-r${round}-a1`, worker: "task-executor", operation: "execute", payload: { slice: "S1", round } });
      return put(cwd, `.shapeup/w/results/S1-r${round}-a1.json`, { schema_version: 1, order_id: `w/S1-r${round}-a1`, status: "done", proofs: list, ...extra });
    };
    const shown = (c) => ({ case: c, removed: "the export — a.mjs:1", red: "expected a file" });
    const close = (round) => { K("verify", "slice", "shapeup/w/plan.md", "--slice", "S1", "--round", String(round), "--attempt", "1"); K("run", "checks", "--slug", "w", "--round", String(round)); return K("gate", "--resolve", "L2", "--auto", "--slug", "w", "--round", String(round)); };

    section("proofs — the cases nobody has seen fail");
    check(proofs().status === 0, "a slice no builder has answered for is asked nothing");
    check(proofs(1, "S9").status === 2, "a slice the plan does not have is a usage error");
    build(1, [shown("REQ-1.1")]);
    check(proofs().status === 1 && proofs().out.unproven.join() === "REQ-1.2", "a quick case without a proof is named; the slow one and the dismissed ones are not");
    build(1, [shown("REQ-1.1"), { case: "REQ-1.2", removed: "x", red: " " }]);
    check(proofs().out.unproven.join() === "REQ-1.2", "a proof that does not say what failed is none");
    let g = close(1);
    check(g.status === 4 && /REQ-1\.2 can fail/.test(g.out.reason), "and Round Close goes to the gate agent, though every check is green");
    build(1, [shown("REQ-1.1"), { case: "REQ-1.2", none: "the size is set by the platform" }]);
    check(proofs().status === 0 && proofs().out.waived[0]?.case === "REQ-1.2", "a stated reason answers the case, and stays visible");
    check(close(1).status === 0, "with every quick case answered the round closes by itself");

    section("proofs — a case the judge failed is shown again in the round that fixes it");
    put(cwd, ".shapeup/w/results/evaluate-r1.json", { status: "done", verdict: { overall: "FAIL", criteria: [{ criterion: "REQ-1.1", verdict: "FAIL", evidence: "a.mjs:1" }, { criterion: "REQ-1.2", verdict: "PASS" }, { criterion: "REQ-1.3", verdict: "PASS" }] } });
    build(2, []);
    check(proofs(2).out.unproven.join() === "REQ-1.1", "its earlier proof does not count: the check was green over something broken");
    build(2, [shown("REQ-1.1")]);
    check(proofs(2).status === 0, "the new one does, and the other case keeps the answer it had");

    section("proofs — a slice with a call site is shown once at the place it is hooked up");
    put(cwd, "shapeup/w/plan.md", PLAN.replace("| n/a: lib |", "| main.mjs |"));
    const both = [shown("REQ-1.1"), shown("REQ-1.2")];
    const hooked = { ...shown("REQ-1.1"), removed: "the registration — a.mjs:1", at: "call-site" };
    build(1, both); build(2, []);
    check(proofs().status === 1 && proofs().out.unhooked === "main.mjs" && !proofs().out.unproven.length, "cases proven on their own do not show the slice is reached");
    g = close(1);
    check(g.status === 4 && /main\.mjs/.test(g.out.reason), "and Round Close goes to the gate agent");
    build(1, [...both, { ...hooked, removed: "not written yet" }]);
    check(proofs().out.unhooked === "main.mjs", "a check run before the code existed says nothing about the hook-up");
    build(1, [shown("REQ-1.2"), hooked]);
    check(proofs().status === 0 && proofs().out.unhooked === null, "one call-site proof answers the slice, and its own case");
    build(1, [...both, { case: "REQ-1.1", none: "main.mjs is not this slice's file", at: "call-site" }]);
    check(proofs().status === 0 && proofs().out.waived[0]?.case === "REQ-1.1", "a stated reason answers the slice too, and stays visible");
    build(1, [shown("REQ-1.2"), { case: "REQ-1.1", none: "main.mjs is not this slice's file", at: "call-site" }]);
    check(proofs().out.unproven.join() === "REQ-1.1" && !proofs().out.unhooked, "but it is no proof of the case it names");
    put(cwd, ".shapeup/w/results/evaluate-r1.json", { status: "done", verdict: { overall: "FAIL", criteria: [{ criterion: "S1", verdict: "FAIL", evidence: "main.mjs:1" }] } });
    build(1, [shown("REQ-1.2"), hooked]); build(2, []);
    check(proofs(2).out.unhooked === "main.mjs", "a slice the judge found unreached is shown again");
    build(2, [hooked]);
    check(proofs(2).status === 0, "by the round that fixes it");
    put(cwd, "shapeup/w/plan.md", PLAN);
    put(cwd, ".shapeup/w/results/evaluate-r1.json", { status: "done", verdict: { overall: "FAIL", criteria: [{ criterion: "REQ-1.1", verdict: "FAIL", evidence: "a.mjs:1" }] } });

    section("proofs — a case that writes a picture is answered by somebody who opened it");
    const PICTURED = PLAN.replace("| check | runs |\n|---|---|---|---|---|---|---|", "| check | runs | picture |\n|---|---|---|---|---|---|---|---|")
      .replace(/(test -f a\.mjs \|\s*\|)/, "$1 one.png |").replace(/(test -s a\.mjs \|\s*\|)/, "$1 n/a: no display |");
    put(cwd, "shapeup/w/plan.md", PICTURED);
    rmSync(join(cwd, ".shapeup/w/results/evaluate-r1.json"));
    const look = { case: "REQ-1.1", picture: "one.png", cut: false, covered: false, missing: false, unreadable: false, same_name: false };
    build(1, both); build(2, []);
    check(proofs().status === 1 && proofs().out.unseen.join() === "REQ-1.1", "a picture nobody opened is named; a case that cannot be drawn owes nothing");
    g = close(1);
    check(g.status === 4 && /picture of REQ-1\.1/.test(g.out.reason), "and Round Close goes to the gate agent");
    build(1, both, { seen: [{ ...look, covered: true, note: "the label is under the button" }] });
    check(proofs().out.unseen.join() === "REQ-1.1", "a fault left in the answer does not answer");
    build(2, [], { seen: [look] });
    check(proofs().status === 0, "a later, sound look does");
    build(1, both, { seen: [{ case: "REQ-1.1", none: "needs a simulator this machine lacks" }] }); build(2, []);
    check(proofs().status === 0 && proofs().out.waived.some((w) => w.at === "picture"), "a stated reason answers, and stays visible");
    put(cwd, ".shapeup/w/results/evaluate-r1.json", { status: "done", verdict: { overall: "FAIL", criteria: [{ criterion: "REQ-1.1", verdict: "FAIL", evidence: "a.mjs:1" }] } });
    build(1, both, { seen: [look] }); build(2, [shown("REQ-1.1")]);
    check(proofs(2).out.unseen.join() === "REQ-1.1", "a case the judge failed is looked at again in the round that fixes it");
    put(cwd, "shapeup/w/plan.md", PLAN);

    section("proofs — the result carries them in a shape the envelope checks");
    const env = (f) => kernel(ROOT, ["verify", "envelope", f, join(ROOT, "kernel/schemas/work-result.schema.json")], { cwd }).status;
    check(env(build(2, [shown("REQ-1.1"), { case: "REQ-1.2", none: "why" }])) === 0, "a proof and a stated reason both validate");
    check(env(build(2, [hooked])) === 0 && env(build(2, [{ ...hooked, at: "elsewhere" }])) === 1, "`at` is call-site or absent");
    check(env(build(2, [{ case: "REQ-1.1" }])) === 1, "a case with neither is an invalid result");
    check(env(build(2, [], { seen: [look, { case: "REQ-1.2", none: "why" }] })) === 0 && env(build(2, [], { seen: [{ case: "REQ-1.1", picture: "one.png", cut: false }] })) === 1, "a look answers all five questions, or says why there is none");
  } finally { s.done(); }
}
