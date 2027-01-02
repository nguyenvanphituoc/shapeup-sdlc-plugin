// The one planning artifact, executed: a well-formed plan passes, and every rule the checker can name goes
// red on a plan broken in exactly that way. The list of rules is read from the checker's own source, so a rule
// added without a broken fixture fails here.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { scratch, put, kernel, slurp } from "../lib/fixture.mjs";

const GOOD = `---
schema_version: 1
feature: w
entry_point: index.mjs
design_source: [theme.mjs]
---
# Plan

## Requirements
| req | clause | source |
|---|---|---|
| REQ-1 | lerp returns the interpolated value | R1 |
| REQ-2 | the page shows it | R2 |

## Cases
| case | req | kind | given | expect | check | shows | picture |
|---|---|---|---|---|---|---|---|
| REQ-1.1 | REQ-1 | happy | 0, 10, 0.5 | 5 | node --test a.test.mjs | | |
| REQ-1.2 | REQ-1 | boundary | t = 1 | b | node --test a.test.mjs | | |
| REQ-1.3 | REQ-1 | invalid | t = NaN | RangeError | node --test a.test.mjs | | |
| REQ-1.4 | REQ-1 | state | | | n/a: a pure function | | |
| REQ-1.5 | REQ-1 | failure | | | n/a: nothing can fail but its input | | |
| REQ-2.1 | REQ-2 | happy | open | value shown | node --test b.test.mjs | P1 | n/a: no display |
| REQ-2.2 | REQ-2 | boundary | | | n/a: one value | | |
| REQ-2.3 | REQ-2 | invalid | | | n/a: no input | | |
| REQ-2.4 | REQ-2 | state | | | n/a: static | | |
| REQ-2.5 | REQ-2 | failure | | | n/a: static | | |

## Flows
| place | affordance | calls | slice |
|---|---|---|---|
| P1 | U1 | lerp | S2 |

## Slices
| slice | reqs | files | depends_on | entry_call_site |
|---|---|---|---|---|
| S1 | [REQ-1] | [a.mjs, a.test.mjs] | | index.mjs exports it |
| S2 | [REQ-2] | [b.mjs, b.test.mjs] | [S1] | index.mjs renders it |

## Risks
| risk | answer | cut |
|---|---|---|
| float drift | accepted: tests compare exact halves | |
`;

// The good plan with a `runs` cell on the one runnable case of REQ-2, and on every check of REQ-1.
const RUNS = (cell) => GOOD.replace("| check | shows | picture |\n|---|---|---|---|---|---|---|---|", "| check | shows | picture | runs |\n|---|---|---|---|---|---|---|---|---|")
  .replace("| P1 | n/a: no display |", `| P1 | n/a: no display | ${cell} |`);

// Two slices, S2 waiting on S1, with checks a scratch project can really run.
const SLICED = GOOD.replaceAll("node --test a.test.mjs", "test -f a.mjs").replaceAll("node --test b.test.mjs", "test -f b.mjs");

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (c, m) => (c ? ok(m) : fail(m));
  const { planProblems, openRisks, parsePlan, CASE_KINDS } = await import(join(ROOT, "kernel/shapeup/plan.mjs"));
  const rules = (md, inputs) => planProblems(md, inputs).map((p) => p.rule);
  const swap = (from, to) => { if (!GOOD.includes(from)) fail(`fixture drift: "${from}" is not in the good plan`); return GOOD.replace(from, to); };

  // The good plan with the states of its one place, and what its one drawn case shows.
  const STATES = (states, over, shows) => swap("| place | affordance | calls | slice |\n|---|---|---|---|\n| P1 | U1 | lerp | S2 |", `| place | affordance | calls | states | over it | slice |\n|---|---|---|---|---|---|\n| P1 | U1 | lerp | ${states} | ${over} | S2 |`)
    .replace("| P1 | n/a: no display |", `| ${shows} | n/a: no display |`);

  section("plan — every place is drawn by a case, and every state and overlay it names");
  check(rules(STATES("empty, error", "toast", "P1: empty, error + toast")).length === 0, "a case that shows them all answers");
  check(rules(swap("| P1 | n/a: no display |", "| P1 | p1.png |")).length === 0, "a picture is a file, or a reason it cannot be drawn");
  check(rules(STATES("`full` (at the limit), empty", "none (it is a sheet)", "P1: full + empty")).length === 0, "a code span or a note in brackets is not part of a name, and none with its reason names nothing");
  const two = STATES("—", "—", "P2").replace("| P1 | U1 |", "| P1, P2 | U1 |");
  check(planProblems(two).length === 1 && /P1/.test(planProblems(two)[0].detail) && rules(two.replace("| P2 |", "| P1, P2 |")).length === 0, "a cell that names two places asks for both, and one part of `shows` can answer for both");
  const missing = planProblems(STATES("empty, error", "toast", "P1: empty + toast"));
  check(missing.length === 1 && /"error"/.test(missing[0].detail), "a state no case shows is named");
  check(rules(STATES("empty, error", "—", "P1: empty").replace("accepted: tests compare exact halves | |", "accepted: tests compare exact halves | |\n| the error view | not this cycle | P1 error |")).length === 0, "or is cut under Risks, by place and name");
  check(rules(STATES("empty, error", "—", "P1: empty").replace("accepted: tests compare exact halves | |", "accepted: tests compare exact halves | P2 error |")).includes("state-unseen"), "a cut of another place's state does not answer");
  const board = "## Places\n| # | Place | Description | States | Over it |\n|---|---|---|---|---|\n| P1 | Page | main | loading | keyboard |\n\nU1\n";
  const fromBoard = planProblems(GOOD, { breadboard: board }).map((p) => p.detail).join("\n");
  check(/"loading"/.test(fromBoard) && /"keyboard"/.test(fromBoard), "what the breadboard says of a place counts, though the plan did not copy it");
  check(rules(swap("| open | value shown | node --test b.test.mjs |", "| open | value shown | n/a: by eye |")).includes("place-unseen"), "a case that does not run draws nothing");

  section("plan — a plan with screens names where their look comes from");
  const look = (v) => rules(swap("design_source: [theme.mjs]", v));
  check(look("design_source: none: no screen in src/").length === 0, "or says what was looked for and not found");
  check(look("design_source:").includes("design-source") && look("design_source: none").includes("design-source"), "blank, or a bare none, is refused");
  check(rules(swap("design_source: [theme.mjs]\n", "").replace("| P1 | U1 | lerp | S2 |", "| n/a: no user surface | | | |")).length === 0, "work with no user surface is not asked");

  section("plan — a well-formed plan has no problems");
  check(rules(GOOD, { breadboard: "P1 has U1" }).length === 0, `the good plan is clean: ${JSON.stringify(planProblems(GOOD))}`);
  for (const literal of ["''", '""', "null", "`null`"]) check(rules(swap("| 5 | node --test a.test.mjs |", `| ${literal} | node --test a.test.mjs |`)).length === 0, `an expected value of ${literal} is a value, not an empty cell`);
  check(rules(swap("[b.mjs, b.test.mjs]", "[a.mjs, b.mjs]")).length === 0, "two slices may share a file when one depends on the other");
  check(openRisks(parsePlan(GOOD)).length === 0 && openRisks(parsePlan(swap("accepted: tests compare exact halves", ""))).join() === "float drift", "a risk with neither an answer nor a cut is open");

  const BROKEN = {
    "table-unreadable": swap("## Risks", "## Dangers"),
    "table-missing": swap("| float drift | accepted: tests compare exact halves | |", ""),
    "req-id": swap("| REQ-2 | the page shows it |", "| REQ-2: the page shows it | the page |"),
    "req-clause": swap("the page shows it", ""),
    "case-id": swap("| REQ-2.2 |", "| REQ-2.1 |"),
    "case-req": swap("| REQ-2.2 | REQ-2 |", "| REQ-2.2 | REQ-9 |"),
    "case-kind": swap("| REQ-2.2 | REQ-2 | boundary |", "| REQ-2.2 | REQ-2 | edge |"),
    "case-check": swap("n/a: one value", "n/a"),
    "case-coverage": swap("| REQ-1.3 | REQ-1 | invalid | t = NaN | RangeError | node --test a.test.mjs | | |\n", ""),
    "case-unprovable": swap("| open | value shown | node --test b.test.mjs |", "| | | n/a: by eye |"),
    "slice-id": swap("| S2 | [REQ-2]", "| S1 | [REQ-2]"),
    "slice-files": swap("[b.mjs, b.test.mjs]", ""),
    "slice-glob": swap("[b.mjs, b.test.mjs]", "[stats/*.mjs]"),
    "slice-req": swap("[REQ-2] |", "[REQ-2, REQ-7] |"),
    "slice-entry": swap("index.mjs renders it", ""),
    "req-unsliced": swap("[REQ-2] |", "[REQ-1] |"),
    "req-multislice": swap("[REQ-2] |", "[REQ-1, REQ-2] |"),
    "slice-empty": swap("[REQ-2] |", " |"),
    "slice-depends": swap("[S1] |", "[S9] |"),
    "slice-cycle": swap("| [a.mjs, a.test.mjs] | |", "| [a.mjs, a.test.mjs] | [S2] |"),
    "slice-overlap": swap("[b.mjs, b.test.mjs] | [S1]", "[a.mjs, b.mjs] | "),
    "flow-na": swap("| P1 | U1 | lerp | S2 |", "| n/a | | | |"),
    "flow-slice": swap("| lerp | S2 |", "| lerp | S9 |"),
    "flow-affordance": GOOD,
    "case-picture": swap("n/a: no display", "n/a"),
    "place-unseen": swap("| P1 | n/a: no display |", "| P1 | |"),
    "state-unseen": STATES("empty, error", "toast", "P1: empty + toast"),
    "design-source": swap("design_source: [theme.mjs]\n", ""),
    "case-round-check": GOOD,
    "case-runs": RUNS("sometimes"),
    "slice-quick-check": RUNS("round"),
    "case-surface": GOOD.replace("| check | shows | picture |\n|---|---|---|---|---|---|---|---|", "| check | surface | shows | picture |\n|---|---|---|---|---|---|---|---|---|").replace("| P1 | n/a: no display |", "| hologram | P1 | n/a: no display |"),
    "case-seed": GOOD.replace("| check | shows | picture |\n|---|---|---|---|---|---|---|---|", "| check | seed | shows | picture |\n|---|---|---|---|---|---|---|---|---|").replace("| P1 | n/a: no display |", "| missing-seed | P1 | n/a: no display |"),
    "case-exclusive-runs": GOOD.replace("| check | shows | picture |\n|---|---|---|---|---|---|---|---|", "| check | surface | shows | picture |\n|---|---|---|---|---|---|---|---|---|").replace("| P1 | n/a: no display |", "| simulator | P1 | n/a: no display |"),
    "tier": swap("# Plan", "# Plan for TASK-001"),
  };
  section("plan — each rule goes red on a plan broken that way");
  const PROF = { surfaces: [{ surface: "browser", isolation: "shared" }, { surface: "simulator", isolation: "exclusive" }], seeds: [{ profile: "default", command: "true" }] };
  for (const [rule, md] of Object.entries(BROKEN)) {
    const inputs = rule === "flow-affordance" ? { breadboard: "U1 and U2" }
      : rule === "case-round-check" ? { roundChecks: ["node --test a.test.mjs"] }
      : ["case-surface", "case-seed", "case-exclusive-runs"].includes(rule) ? { profile: PROF } : {};
    check(rules(md, inputs).includes(rule), `${rule} is reported`);
  }
  check(rules(RUNS("").replace("| 5 | node --test a.test.mjs | | |", "| 5 | node --test a.test.mjs | | | round |")).includes("case-runs"), "one command marked slow in one case and not in another is refused");
  const named = [...new Set([...readFileSync(join(ROOT, "kernel/shapeup/plan.mjs"), "utf8").matchAll(/bad\("([a-z-]+)"/g)].map((m) => m[1]))];
  const unproven = named.filter((r) => !(r in BROKEN));
  check(named.length >= 20 && unproven.length === 0, `every rule the checker names has a broken plan here${unproven.length ? `: ${unproven.join(", ")}` : ""}`);
  const schema = ctx.readJSON(join(ROOT, "kernel/schemas/domain.schema.json")).$defs.Plan.properties.cases.items.properties.kind.enum;
  check(schema.join() === CASE_KINDS.join(), "the schema's case kinds are the checker's");

  section("plan — the command reads the file, the breadboard beside it, and exits by what it found");
  const s = scratch("plan", { git: true });
  try {
    const cmd = () => kernel(ROOT, ["plan", "check", "--slug", "w", "--cwd", s.dir], { cwd: s.dir });
    check(cmd().status === 1 && cmd().out?.problems?.[0]?.rule === "no-plan", "no plan: exit 1, rule no-plan");
    put(s.dir, "shapeup/w/plan.md", GOOD);
    check(cmd().status === 0 && cmd().out?.breadboard_read === false, "a good plan exits 0, and says no breadboard was read");
    const { roundChecks } = await import(join(ROOT, "kernel/shapeup/state.mjs"));
    put(s.dir, "shapeup/w/project-profile.md", "---\nschema_version: 1\nround_checks: [npm run lint]\n---\n");
    put(s.dir, "shapeup/w/plan.md", GOOD.replace("design_source: [theme.mjs]", "design_source: [theme.mjs]\ndesign_check: npm run tokens"));
    check(roundChecks(s.dir, "w").join() === "npm run lint,npm run tokens", "the plan's design_check runs once a round, with the profile's checks");
    put(s.dir, "shapeup/w/shaping/breadboard.md", "U1 and U2");
    check(cmd().status === 1 && cmd().out?.problems?.some((p) => p.rule === "flow-affordance" && /U2/.test(p.detail)), "an affordance the plan drops is named");
  } finally { s.done(); }

  section("plan — a verdict is read back through case, requirement and slice");
  const v = scratch("trace", { git: true });
  try {
    put(v.dir, "shapeup/w/plan.md", GOOD);
    const runnable = ["REQ-1.1", "REQ-1.2", "REQ-1.3", "REQ-2.1"];
    const verdict = (rows, overall) => put(v.dir, ".shapeup/w/results/evaluate-r1.json", { verdict: { overall, criteria: rows } });
    const trace = () => kernel(ROOT, ["plan", "trace", "--slug", "w", "--round", "1", "--cwd", v.dir], { cwd: v.dir });
    const row = (criterion, out = "PASS", traces_to) => ({ criterion, verdict: out, traces_to });
    verdict([...runnable.filter((c) => c !== "REQ-1.3").map((c) => row(c)), row("REQ-1.3", "FAIL"), row("REQ-2.state", "FAIL", ["REQ-2"])], "FAIL");
    const t = trace().out;
    check(t?.failed?.[0]?.req === "REQ-1" && t.failed[0].slice === "S1", "a failed case lands on its requirement and its slice");
    check(t?.failed?.[1]?.slice === "S2", "a dismissed case found to be real lands through its requirement");
    verdict(runnable.slice(1).map((c) => row(c)), "PASS");
    check(trace().status === 1 && trace().out?.ungraded?.join() === "REQ-1.1", "a case nobody graded is named, and the command says so");
    const auto = () => kernel(ROOT, ["gate", "--resolve", "L3", "--auto", "--slug", "w", "--round", "1", "--verdict", "pass", "--cwd", v.dir], { cwd: v.dir });
    check(auto().status === 4 && /ungraded: REQ-1\.1/.test(auto().out?.reason ?? ""), "the kernel will not record a pass over an ungraded case");
    verdict(runnable.map((c) => row(c)), "PASS");
    check(auto().status === 0, "with every runnable case graded PASS it will");
  } finally { v.done(); }

  section("plan — no pass over a picture the judge did not open");
  const pic = scratch("pictures", { git: true });
  try {
    const cwd = pic.dir;
    const K = (a) => kernel(ROOT, [...a, "--cwd", cwd], { cwd });
    put(cwd, ".gitignore", ".shapeup/\n");
    put(cwd, "old.png", "x");
    K(["init", "run", "--slug", "w", "--intake-text", "t"]);
    put(cwd, "shapeup/w/plan.md", GOOD.replace("| P1 | n/a: no display |", "| P1 | p1.png |").replace("| 5 | node --test a.test.mjs | | |", "| 5 | node --test a.test.mjs | P1 | old.png |"));
    const { planPictures } = await import(join(ROOT, "kernel/shapeup/state.mjs"));
    const { utimesSync } = await import("node:fs");
    utimesSync(join(cwd, "old.png"), new Date(2000, 0), new Date(2000, 0));
    check(planPictures(cwd, "w").map((p) => `${p.picture}:${p.there}:${p.written}`).join() === "old.png:true:false,p1.png:false:false", "a picture is there or not, and written by this run or not");
    put(cwd, "p1.png", "x");
    check(planPictures(cwd, "w").find((p) => p.picture === "p1.png").written, "one drawn since the run opened is this run's");
    const graded = (pictures) => put(cwd, ".shapeup/w/results/evaluate-r1.json", { verdict: { overall: "PASS", pictures, criteria: ["REQ-1.1", "REQ-1.2", "REQ-1.3", "REQ-2.1"].map((c) => ({ criterion: c, verdict: "PASS" })) } });
    const auto = () => K(["gate", "--resolve", "L3", "--auto", "--slug", "w", "--round", "1", "--verdict", "pass"]);
    const said = () => K(["gate", "--resolve", "L3", "--answer", "pass", "--by", "agent:gate-agent", "--slug", "w", "--round", "1"]);
    graded(["./p1.png"]);
    check(K(["plan", "trace", "--slug", "w", "--round", "1"]).out?.unopened?.join() === "old.png", "the judge is told which picture it did not list");
    check(auto().status === 4 && /old\.png/.test(auto().out?.reason ?? "") && said().status === 4, "neither the kernel nor the gate agent records the pass");
    graded(["p1.png", join(cwd, "old.png")]);
    check(K(["plan", "trace", "--slug", "w", "--round", "1"]).status === 0 && auto().status === 0, "with every picture listed it is recorded");
  } finally { pic.done(); }

  section("plan — the slice check, the order and Round Close work one slice at a time");
  const w = scratch("slices", { git: true });
  try {
    const cwd = w.dir;
    put(cwd, ".gitignore", ".shapeup/\n");
    kernel(ROOT, ["init", "run", "--slug", "w", "--intake-text", "t"], { cwd });
    put(cwd, "shapeup/w/plan.md", SLICED);
    const t0 = (extra) => kernel(ROOT, ["verify", "t0", "shapeup/w/plan.md", "--round", "1", "--attempt", "1", "--cwd", cwd, ...extra], { cwd });
    const gate = () => kernel(ROOT, ["gate", "--resolve", "L2", "--slug", "w", "--answer", "proceed", "--by", "agent:gate-agent", "--round", "1", "--cwd", cwd], { cwd });
    const open = (slice, allowed) => {
      const p = put(cwd, `.shapeup/w/orders/build-${slice}.json`, { schema_version: 1, order_id: `w/build-${slice}`, worker: "task-executor", mode: "orchestrated", operation: "execute", payload: slice ? { slice, scope_contract: "shapeup/w/plan.md" } : {}, substrate: { allowed } });
      return kernel(ROOT, ["order", "open", "--slug", "w", "--order", p, "--cwd", cwd], { cwd });
    };

    check(t0([]).status === 2 && /--slice/.test(t0([]).err), "the slice check over a sliced plan needs the slice named");
    check(t0(["--slice", "S9"]).status === 2, "and refuses a slice the plan does not have");
    check(gate().status === 4, "Round Close refuses proceed while no slice is green, with no board anywhere");
    let r = open(null, ["a.mjs"]);
    check(r.status === 1 && /payload\.slice/.test(r.err), "a build order that names no slice does not open");
    r = open("S1", ["a.mjs", "b.mjs"]);
    check(r.status === 1 && /b\.mjs/.test(r.err), "an order reaching outside its slice's files does not open");
    r = open("S2", ["b.mjs"]);
    check(r.status === 1 && /depends on S1/.test(r.err), "the later slice waits for the earlier one");
    check(open("S1", ["a.mjs", "a.test.mjs"]).status === 0, "the first slice opens over its own files");

    put(cwd, "a.mjs", "export const a = 1;\n");
    const green = t0(["--slice", "S1"]);
    const row = () => slurp(join(cwd, ".shapeup/w/t0/trials.jsonl")).trim().split("\n").map((l) => JSON.parse(l)).at(-1);
    check(green.status === 0 && row().scope_id === "S1" && row().score.fixtures_total === 1, "the slice check runs only the slice's checks and files its trial under the slice's id");
    check(open("S2", ["b.mjs"]).status === 0, "with S1 green, S2 opens");
    const g = gate();
    const crossed = slurp(join(cwd, ".shapeup/w/gates.jsonl")).trim().split("\n").map((l) => JSON.parse(l)).at(-1);
    check(g.status === 0 && /not green: S2/.test(crossed.note ?? ""), "Round Close crosses over an unfinished slice and the row says which");

    put(cwd, "shapeup/w/plan.md", SLICED.replace("[b.mjs, b.test.mjs] | [S1]", "[a.mjs, b.mjs] | "));
    check(t0(["--slice", "S1"]).status === 2 && open("S1", ["a.mjs"]).status === 1, "two independent slices sharing a file: neither the slice check nor the order accepts the plan");
  } finally { w.done(); }

  section("plan — the build loop: what a round still has to build, and what the kernel will not answer over a FAIL");
  const L = scratch("loop", { git: true });
  try {
    const cwd = L.dir;
    const K = (a) => kernel(ROOT, [...a, "--cwd", cwd], { cwd });
    put(cwd, ".gitignore", ".shapeup/\n");
    K(["init", "run", "--slug", "w", "--intake-text", "t", "--max-rounds", "2", "--attempts", "2"]);
    put(cwd, "shapeup/w/plan.md", SLICED);
    const next = (round) => K(["plan", "next", "--slug", "w", "--round", String(round)]).out;
    const t0 = (slice, round, attempt) => K(["verify", "t0", "shapeup/w/plan.md", "--slice", slice, "--round", String(round), "--attempt", String(attempt)]);
    const auto = (id, round, extra = []) => K(["gate", "--resolve", id, "--auto", "--slug", "w", "--round", String(round), ...extra]);
    let n = next(1);
    check(n?.ready.map((r) => r.slice).join() === "S1" && n.waiting.join() === "S2", "round 1 offers the slice with no dependency and holds the one behind it");
    t0("S1", 1, 1); t0("S1", 1, 2);
    n = next(1);
    check(n.exhausted.join() === "S1,S2" && !n.ready.length, "a slice out of attempts takes the slices behind it with it, so the round can close instead of waiting for ever");
    put(cwd, "a.mjs", "a\n"); put(cwd, "b.mjs", "b\n"); t0("S1", 1, 3); t0("S2", 1, 1);
    check(next(1).done.join() === "S1,S2", "green slices are done");

    const graded = (round, failing) => put(cwd, `.shapeup/w/results/evaluate-r${round}.json`, { verdict: { overall: failing ? "FAIL" : "PASS",
      criteria: ["REQ-1.1", "REQ-1.2", "REQ-1.3", "REQ-2.1"].map((c) => ({ criterion: c, verdict: c === failing ? "FAIL" : "PASS" })) } });
    const rowsNow = () => slurp(join(cwd, ".shapeup/w/t0/trials.jsonl")).trim().split("\n").length;
    const before = rowsNow();
    K(["verify", "t0", "shapeup/w/plan.md", "--slice", "S1", "--round", "1", "--attempt", "9", "--no-ratchet"]);
    check(rowsNow() === before, "a worker's --no-ratchet look is not an attempt: it leaves no trial to tie against");
    check(kernel(ROOT, ["init", "run", "--slug", "x", "--intake-text", "t", "--auto", "--unattended", "--cwd", cwd], { cwd }).status === 0, "the retired --auto and --unattended switches still open a run");
    graded(1, "REQ-2.1");
    check(auto("L3", 1, ["--verdict", "fail"]).out?.decision === "loop", "a failed round with budget left loops");
    n = next(2);
    check(n.ready.length === 1 && n.ready[0].slice === "S2" && n.ready[0].operation === "fix" && n.done.join() === "S1", "round 2 rebuilds the slice the verdict failed, although its checks are still green");
    check(auto("L2", 2).status === 4, "Round Close will not cross round 2 before that slice is witnessed again");
    t0("S2", 2, 1);
    check(next(2).done.join() === "S1,S2" && auto("L2", 2).status === 0, "witnessed in round 2, the round closes");
    graded(2, "REQ-2.1");
    check(auto("L3", 2, ["--verdict", "fail"]).out?.decision === "stop", "the last round's FAIL stops");
    put(cwd, ".shapeup/w/reports/hammer-census.json", { verdict: "ship-now" });
    put(cwd, ".shapeup/w/results/hunt.json", { status: "done", discoveries: [] });
    for (const [id, what] of [["QA", "hunt"], ["H", "cut list"], ["L4", "ship"]]) {
      const r = auto(id, 2);
      check(r.status === 4 && /not a pass/.test(r.out?.reason ?? ""), `the kernel never answers the ${what} over a failed verdict`);
    }
  } finally { L.done(); }

  section("plan — feedback goes into the plan between rounds: a new case under a check the slice already runs, or a new one");
  const F = scratch("feedback", { git: true });
  try {
    const cwd = F.dir;
    const K = (a) => kernel(ROOT, [...a, "--cwd", cwd], { cwd });
    put(cwd, ".gitignore", ".shapeup/\n");
    K(["init", "run", "--slug", "w", "--intake-text", "t", "--max-rounds", "3"]);
    put(cwd, "shapeup/w/plan.md", SLICED);
    const t0 = (round) => K(["verify", "t0", "shapeup/w/plan.md", "--slice", "S1", "--round", String(round), "--attempt", "1"]);
    const trial = () => slurp(join(cwd, ".shapeup/w/t0/trials.jsonl")).trim().split("\n").map((l) => JSON.parse(l)).at(-1);
    put(cwd, "a.mjs", "a\n"); t0(1);
    put(cwd, ".shapeup/w/results/evaluate-r1.json", { verdict: { overall: "FAIL",
      criteria: ["REQ-1.1", "REQ-1.2", "REQ-1.3", "REQ-2.1"].map((c) => ({ criterion: c, verdict: c === "REQ-1.3" ? "FAIL" : "PASS" })) } });
    const row = "| REQ-1.5 | REQ-1 | failure | | | n/a: nothing can fail but its input |";
    const add = (check) => SLICED.replace(row, `${row}\n| REQ-1.6 | REQ-1 | invalid | t = -0 | RangeError | ${check} |`);
    put(cwd, "shapeup/w/plan.md", add("test -f a.mjs"));
    check(K(["plan", "check", "--slug", "w"]).out?.ok === true, "a case added after a verdict, a second of its kind, passes plan check");
    const traced = K(["plan", "trace", "--slug", "w", "--round", "1"]).out;
    check(traced?.failed.map((f) => f.criterion).join() === "REQ-1.3" && traced.ungraded.join() === "REQ-1.6", "the earlier verdict still names its failure, and shows the new case as ungraded");
    put(cwd, ".shapeup/w/results/evaluate-r1.json", { verdict: { overall: "PASS", criteria: ["REQ-1.1", "REQ-1.2", "REQ-1.3", "REQ-2.1"].map((c) => ({ criterion: c, verdict: "PASS" })) } });
    const next = K(["plan", "next", "--slug", "w", "--round", "2"]).out;
    check(next?.ready.map((r) => `${r.slice}:${r.operation}`).join() === "S1:fix", "looped over a PASS, the green slice that owns the new case is offered again, and only that one");
    t0(2);
    check(trial().status === "kept" && trial().score.fixtures_total === 1, "under a check the slice already runs, the score is compared with the last round's");
    put(cwd, "shapeup/w/plan.md", add("test -f new.mjs"));
    t0(3);
    check(trial().status === "rebased" && trial().score.fixtures_passed === 1 && trial().score.fixtures_total === 2, "under a new check the baseline is reset and a red tree is kept");
  } finally { F.done(); }
}
