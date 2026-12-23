// A slow check runs once per round and is answered for by the slice it proves; what the hunt finds goes back to the
// build once; and what ships is the code a judge passed.
import { join } from "node:path";
import { existsSync, rmSync } from "node:fs";
import { scratch, put, kernel, slurp } from "../lib/fixture.mjs";

// S1 has a quick and a slow check, S2 only quick ones. A slow check leaves one line per run in a file git ignores.
const SLOW = "echo x >> ran.log && test -f device-ok";
const row = (n, req, kind, check, runs = "") => `| REQ-${req}.${n} | REQ-${req} | ${kind} | x | y | ${check} | ${runs} |`;
const PLAN = (extra = "") => `## Requirements
| req | clause |
|---|---|
| REQ-1 | a thing |
| REQ-2 | another |

## Cases
| case | req | kind | given | expect | check | runs |
|---|---|---|---|---|---|---|
${row(1, 1, "happy", "test -f a.mjs")}
${row(2, 1, "boundary", SLOW, "round")}
${["invalid", "state", "failure"].map((k, i) => row(i + 3, 1, k, "n/a: none")).join("\n")}
${row(1, 2, "happy", "test -f b.mjs")}
${["boundary", "invalid", "state", "failure"].map((k, i) => row(i + 2, 2, k, "n/a: none")).join("\n")}
${extra}
## Flows
| place | affordance | slice |
|---|---|---|
| n/a: none | | |

## Slices
| slice | reqs | files | entry_call_site |
|---|---|---|---|
| S1 | [REQ-1] | [a.mjs] | n/a: lib |
| S2 | [REQ-2] | [b.mjs] | n/a: lib |

## Risks
| risk | answer | cut |
|---|---|---|
| a rabbit hole | handled | |
`;
const RUNNABLE = ["REQ-1.1", "REQ-1.2", "REQ-2.1"];
const pause = () => new Promise((r) => setTimeout(r, 15));

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (c, m) => (c ? ok(m) : fail(m));
  const project = (name, { maxRounds = 3, profile } = {}) => {
    const s = scratch(name, { git: true });
    const cwd = s.dir;
    const K = (...a) => kernel(ROOT, [...a, "--cwd", cwd], { cwd });
    put(cwd, ".gitignore", ".shapeup/\nran.log\n");
    K("init", "run", "--slug", "w", "--intake-text", "t", "--max-rounds", String(maxRounds));
    put(cwd, "shapeup/w/plan.md", PLAN());
    if (profile) put(cwd, "shapeup/w/project-profile.md", profile);
    put(cwd, "a.mjs", "a\n"); put(cwd, "b.mjs", "b\n");
    return { s, cwd, K,
      ran: () => (existsSync(join(cwd, "ran.log")) ? slurp(join(cwd, "ran.log")).split("\n").filter(Boolean).length : 0),
      build: (slice, round, attempt = 1) => K("verify", "slice", "shapeup/w/plan.md", "--slice", slice, "--round", String(round), "--attempt", String(attempt)),
      checks: (round, ...x) => K("run", "checks", "--slug", "w", "--round", String(round), ...x),
      next: (round) => K("plan", "next", "--slug", "w", "--round", String(round)).out,
      auto: (id, round = 1, ...x) => K("gate", "--resolve", id, "--auto", "--slug", "w", "--round", String(round), ...x),
      answer: (id, decision, round = 1) => K("gate", "--resolve", id, "--answer", decision, "--by", "agent:gate-agent", "--slug", "w", "--round", String(round)),
      judge: (round, criteria = RUNNABLE, failing = null) => put(cwd, `.shapeup/w/results/evaluate-r${round}.json`, { status: "done", verdict: { overall: failing ? "FAIL" : "PASS", criteria: criteria.map((c) => ({ criterion: c, verdict: c === failing ? "FAIL" : "PASS" })) } }),
    };
  };

  section("slow checks — not at a slice's attempt, once at the round");
  const p = project("slow");
  try {
    check(p.K("plan", "check", "--slug", "w").status === 0, "a plan that marks a slow check is well formed");
    check(p.build("S1", 1).status === 0 && p.build("S2", 1).status === 0 && p.ran() === 0, "both slices go green on their quick checks and the slow one has not run");
    check(p.auto("L2").status === 4 && /have not run/.test(p.auto("L2").out.reason), "Round Close waits for it, with no whole-tree check declared");
    check(p.checks(1).status === 1 && p.ran() === 2, "a red one is run a second time and fails the round");
    let n = p.next(2);
    check(n.ready.map((r) => `${r.slice}:${r.operation}`).join() === "S1:fix" && n.done.join() === "S2", "with no verdict, only the slice whose case names the red check is rebuilt");
    put(p.cwd, "device-ok", "");
    await pause(); p.build("S1", 2);
    check(p.checks(2).status === 0 && p.ran() === 3 && p.auto("L2", 2).status === 0, "green: it ran once, and the round closes");
    const read = () => p.checks(2, "--read");
    check(read().status === 0 && read().out.results.some((r) => r.cmd === SLOW && r.pass) && p.ran() === 3, "the judge may read the result instead of running it again");
    put(p.cwd, "shapeup/w/notes.md", "x");
    check(read().status === 0, "a change to the run's own documents is not a change to the code");
    put(p.cwd, "a.mjs", "changed\n");
    check(read().status === 1 && /code changed/.test(read().out.reason) && !read().out.results.length, "a changed file, and the recorded results stand for nothing");
    put(p.cwd, "a.mjs", "a\n"); put(p.cwd, "new.mjs", "n\n");
    check(read().status === 1, "so does a file git does not track yet");
    rmSync(join(p.cwd, "new.mjs"));
    check(read().status === 0 && p.checks(7, "--read").status === 1, "the same code again holds; a round that recorded nothing does not");
  } finally { p.s.done(); }

  section("slow checks — not paid for over a red whole-tree check, and only trusted over code they left alone");
  const q = project("wide", { profile: "---\nround_checks: [test -f lint-ok]\n---\n" });
  try {
    q.build("S1", 1); q.build("S2", 1);
    check(q.checks(1).out?.not_run?.join() === SLOW && q.ran() === 0, "a red lint fails the round before the slow check is run");
    check(q.next(2).ready.length === 2, "and names no slice, so every slice answers for it");
    put(q.cwd, "lint-ok", ""); put(q.cwd, "device-ok", "");
    put(q.cwd, ".gitignore", ".shapeup/\n");
    check(q.checks(2).out?.pass === true && q.checks(2, "--read").status === 1, "a check that changed a file leaves a green record nobody may reuse");
  } finally { q.s.done(); }

  section("findings — sent back to the build once, on evidence");
  const f = project("findings", { maxRounds: 2 });
  try {
    put(f.cwd, "device-ok", "");
    const pass = async (round, cases) => { f.build("S1", round); if (round === 1) f.build("S2", round); await pause(); f.checks(round); f.judge(round, cases); return f.auto("L3", round, "--verdict", "pass"); };
    const hunt = (...discoveries) => put(f.cwd, ".shapeup/w/results/hunt.json", { status: "done", discoveries });
    const finding = { marker: "~", line: "[QA-001] [REQ-1] a double click makes two", repro: "1. click twice" };
    const census = () => put(f.cwd, ".shapeup/w/reports/hammer-census.json", { verdict: "ship-now", cut_list: [], ship_blocking: [] });
    f.answer("L3", "loop", 1);
    hunt(finding);
    check(/not a pass/.test(f.answer("H", "fix-findings").out?.reason ?? ""), "refused with no passed round to go on from");
    check((await pass(1)).status === 0, "round 1 passes");
    f.answer("QA", "run"); census();
    for (const [what, d] of [["nothing", []], ["a finding with no repro", [{ ...finding, repro: "" }]], ["a new idea no requirement covers", [{ ...finding, line: "[QA-002] [REQ-10] nicer" }]]]) {
      hunt(...d);
      check(f.answer("H", "fix-findings").out?.refused === "fix-findings", `refused over ${what}`);
    }
    hunt(finding);
    check(f.auto("H").status === 4, "the kernel never sends findings back by itself");
    check(f.answer("H", "fix-findings").status === 0, "a finding with a repro against a requirement goes back");
    check(f.answer("L4", "ship").out?.refused === "ship", "and nothing ships while it is out");
    f.checks(2);
    check(/nothing was built/.test(f.auto("L2", 2).out?.reason ?? ""), "a round that put no case in the plan built nothing, and does not close by itself");
    put(f.cwd, "shapeup/w/plan.md", PLAN().replace("| REQ-2.1 |", `${row(6, 1, "state", "test -s a.mjs")}\n| REQ-2.1 |`));
    check(f.next(2).ready.map((r) => r.slice).join() === "S1", "written as a case, it offers the slice that owns the requirement");
    await pause();
    check((await pass(2, [...RUNNABLE, "REQ-1.6"])).status === 0, "the fixed round is judged again");
    await pause();
    check(f.answer("H", "fix-findings").out?.refused === "fix-findings", "a second time is refused");
    f.answer("H", "accept-cut-list");
    put(f.cwd, ".shapeup/w/qa/hunt-report.md", "charters: 1/1\n");
    check(f.answer("L4", "ship").status === 0, "judged and reviewed, it ships");

    section("ship — only the code a judge passed");
    await pause(); f.build("S1", 2, 2);
    const late = f.answer("L4", "ship").out;
    check(late?.refused === "ship" && /S1 was built after round 2 passed/.test(late.reason), "a slice built after the last pass is not shipped on its own checks");
    check(f.K("order", "close", "--slug", "w", "--status", "shipped").status === 1, "and the run cannot be closed as shipped");
  } finally { f.s.done(); }
  const l = project("last", { maxRounds: 1 });
  try {
    put(l.cwd, "device-ok", ""); l.build("S1", 1); l.build("S2", 1); await pause(); l.checks(1); l.judge(1); l.auto("L3", 1, "--verdict", "pass");
    put(l.cwd, ".shapeup/w/results/hunt.json", { status: "done", discoveries: [{ marker: "~", line: "[REQ-1] x", repro: "1. y" }] });
    check(/was the last one/.test(l.answer("H", "fix-findings").out?.reason ?? ""), "with no round left a finding is a cut, not a fix");
  } finally { l.s.done(); }
}
