// The workflow as data, executed: the blueprint is sound, a run driven by nothing but `run next` reaches its ending on
// every path, and a blueprint with a step moved, dropped or misnamed is caught.
import { join } from "node:path";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, existsSync, rmSync } from "node:fs";
import { project } from "../lib/drive.mjs";
import { put, json } from "../lib/fixture.mjs";

const hashTree = (dir) => {
  const h = createHash("sha256");
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else h.update(p).update(String(statSync(p).mtimeMs)).update(readFileSync(p)); } };
  walk(dir);
  return h.digest("hex");
};

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (c, m) => (c ? ok(m) : fail(m));
  const { BLUEPRINT, blueprintProblems, stepsOf } = await import(join(ROOT, "kernel/shapeup/blueprint.mjs"));
  const { VALID_BY_GATE } = await import(join(ROOT, "kernel/gate.mjs"));
  const { PAYLOAD } = await import(join(ROOT, "kernel/shapeup/draft.mjs"));
  const operations = json(join(ROOT, "kernel/schemas/domain.schema.json")).$defs.Operation.enum;
  const env = { payload: PAYLOAD, operations, gates: VALID_BY_GATE, units: (s) => existsSync(join(ROOT, s.runs === "agent" ? `agents/${s.unit}.md` : `skills/building/${s.unit}`)) };
  const problems = (edit = () => {}) => { const bp = structuredClone(BLUEPRINT); edit(bp, (id) => stepsOf(bp).find((s) => s.id === id)); return blueprintProblems(bp, env); };

  section("blueprint — sound as shipped, and unsound when broken");
  check(!problems().length, `the shipped blueprint has no problem${problems().map((p) => `\n    ${p}`).join("")}`);
  for (const [what, edit] of [
    ["a predicate nobody wrote", (bp, s) => { s("build").when = "slices-opened"; }],
    ["an expression where a name belongs", (bp, s) => { s("hunt").when = "hunt-owed && always"; }],
    ["a step that is dropped", (bp) => { bp.stages[1].steps = bp.stages[1].steps.filter((s) => s.id !== "census"); }],
    ["an answer that leads nowhere", (bp, s) => { s("verdict").answers.stop = "cencus"; }],
    ["an answer the gate does not allow", (bp, s) => { s("sign-off").answers.maybe = "close"; }],
    ["a unit that is not there", (bp, s) => { s("report").unit = "resources/ship/gone.md"; }],
    ["a step with no output", (bp, s) => { delete s("census").output; }],
    ["an order field nothing fills", (bp, s) => { s("hunt").order.payload.push("appurl"); }],
    ["a field no order carries any more", (bp, s) => { s("build").order.payload = ["slice"]; }],
    ["a place that stands for nothing", (bp, s) => { s("build").order.own.push("<runs>/x"); }],
    ["an order with no freeze", (bp, s) => { delete s("evaluate").order.frozen; }],
    ["an agent with no order", (bp, s) => { delete s("evaluate").order; }],
    ["a gate with nothing to read", (bp, s) => { delete s("verdict").reads; }],
    ["no unconditional last step", (bp) => { bp.stages[2].steps.pop(); }],
  ]) check(problems(edit).length > 0, `${what} is a problem`);

  const seen = new Map(); // step -> steps that followed it, by answer
  const order = stepsOf(BLUEPRINT).map((s) => s.id);
  const note = (p) => p.trail.forEach((t, i) => { const to = p.trail[i + 1]?.step; if (t.answer && to) seen.set(`${t.step}:${t.answer}`, (seen.get(`${t.step}:${t.answer}`) ?? new Set()).add(to)); });
  const visited = new Set();
  const scenario = async (name, opts, expected, body = (p) => p.drive()) => {
    const p = project(ROOT, opts);
    try {
      await body(p);
      note(p); p.trail.forEach((t) => visited.add(t.step));
      check(p.path() === expected, `${name}${p.path() === expected ? "" : `\n    expected ${expected}\n    went     ${p.path()}`}`);
      return p.has(".shapeup/w/close.json") ? json(join(p.cwd, ".shapeup/w/close.json")).status : null;
    } catch (e) { fail(`${name}: ${e.message}\n    after ${p.path()}`); return null; } finally { p.done(); }
  };
  const START = "open intake-review plan plan-review", BUILD = (r) => `build${r} round-close${r} evaluate${r} verdict${r}`;
  const SHIP = "census cut-list-review report sign-off reflect retro-review close ended";
  const finding = { marker: "~", line: "[QA-001] [REQ-1] a double click makes two", repro: "1. click twice" };

  section("run next — every path reaches its ending");
  let st = await scenario("a pass in the first round", {}, `${START} ${BUILD(1)} hunt-review hunt ${SHIP}`);
  check(st === "shipped", `and it is recorded as shipped (${st})`);
  await scenario("two slices, one behind the other", { shape: "two" }, `${START} ${BUILD(1)} hunt-review hunt ${SHIP}`);
  await scenario("a failed round is fed back and built again", { verdicts: ["FAIL", "PASS"], init: ["--max-rounds", "3"] }, `${START} ${BUILD(1)} feedback2 ${BUILD(2)} hunt-review hunt ${SHIP}`);
  await scenario("the rounds run out: the census still runs, and nothing is hunted", { verdicts: ["FAIL", "FAIL"], init: ["--max-rounds", "2"] }, `${START} ${BUILD(1)} feedback2 ${BUILD(2)} ${SHIP}`);
  await scenario("a finding sent back opens one more round, and is not hunted twice", { init: ["--max-rounds", "3"], findings: [finding], answers: { H: ["fix-findings", "accept-cut-list"] } }, `${START} ${BUILD(1)} hunt-review hunt census cut-list-review feedback2 ${BUILD(2)} ${SHIP}`);
  await scenario("--no-qa", { init: ["--no-qa"] }, `${START} ${BUILD(1)} hunt-review ${SHIP}`);
  await scenario("--no-eval", { init: ["--no-eval"], answers: { L3: "pass", QA: "skip" } }, `${START} build1 round-close1 verdict1 hunt-review ${SHIP}`);
  await scenario("a red round check skips the judge", { profile: "---\nround_checks: [test -f lint-ok]\n---\n", init: ["--max-rounds", "2"], answers: { L2: "proceed", L3: ["loop", "pass"] } },
    `${START} build1 round-checks1 round-close1 verdict1 feedback2 build2 round-checks2 round-close2 ${BUILD(2).split(" ").slice(2).join(" ")} hunt-review hunt ${SHIP}`,
    (p) => p.drive({ until: (n) => { if (n.step === "feedback") put(p.cwd, "lint-ok", "x"); return false; } }));
  await scenario("a slice out of attempts does not hold the round", { shape: "two", init: ["--attempts", "2"], broken: (s) => s === "S2", verdicts: ["FAIL"], answers: { L3: "stop" } }, `${START} ${BUILD(1)} ${SHIP}`);
  st = await scenario("an abort goes straight to the ending", { answers: { L1: "abort" } }, `${START} reflect retro-review close ended`);
  check(st === "aborted", `and it is recorded as aborted (${st})`);
  st = await scenario("a hold does too", { answers: { L4: "hold" } }, `${START} ${BUILD(1)} hunt-review hunt ${SHIP}`);
  check(st === "escalated", `and it is recorded as escalated (${st})`);
  st = await scenario("a run that cannot go on reflects before it closes", {}, `${START} reflect retro-review close ended`,
    async (p) => { await p.drive({ until: (n) => n.step === "build" }); await p.drive({ flags: ["--escalate"] }); });
  check(st === "escalated", `and it is recorded as escalated (${st})`);
  await scenario("a lesson is filed before the close", { verdicts: ["FAIL", "PASS"], init: ["--max-rounds", "2"], answers: { "COACH-1": "file" } }, `${START} ${BUILD(1)} feedback2 ${BUILD(2)} hunt-review hunt ${SHIP.replace("close", "learn close")}`,
    (p) => {
      p.act.reflect = () => {
        const e = p.K("kb", "evidence", "--slug", "w").out;
        const cited = (e.rows ?? e.evidence).find((r) => r.ledger === "gates") ?? (e.rows ?? e.evidence)[0];
        put(p.cwd, ".shapeup/w/learning/candidates.json", { schema_version: 1, candidates: [{ id: "C1", reader: "task-executor", class: cited.class ?? "eval.fail.spec-conformance", body: "Assert the value the case names, because a file that is merely there proves nothing.", citations: [{ ledger: cited.ledger, run_id: cited.run_id, row_digest: cited.row_digest ?? cited.digest }] }] });
      };
      return p.drive();
    });

  section("run next — each answer leads where the blueprint says");
  // The step an answer names is where it leads; when that step has nothing to do in this run, a later one follows.
  const wrong = [];
  for (const s of stepsOf(BLUEPRINT)) for (const [answer, to] of Object.entries(s.answers ?? {})) {
    const went = [...(seen.get(`${s.id}:${answer}`) ?? [])];
    if (went.length && !(went.includes(to) && went.every((w) => order.indexOf(w) >= order.indexOf(to)))) wrong.push(`${s.id} ${answer}: says ${to}, went ${went.join(", ")}`);
  }
  check(seen.size >= 14 && !wrong.length, `${seen.size} answers were followed, each to its step${wrong.map((w) => `\n    ${w}`).join("")}`);
  const unvisited = stepsOf(BLUEPRINT).map((s) => s.id).filter((id) => !visited.has(id));
  check(!unvisited.length, `every step was reached${unvisited.length ? ` (not: ${unvisited.join(", ")})` : ""}`);

  section("run next — a gate that was skipped");
  const j = project(ROOT, {});
  try {
    const n = await j.drive({ until: (x) => x.step === "round-close" });
    check(n.step === "round-close", "before the verdict, the gate that was not crossed is still asked for");
    j.act.evaluate({ round: 1, stem: "evaluate-r1" });
    check(j.next().step === "round-close", "even when the judge was sent past it");
    j.K("gate", "--resolve", "L3", "--auto", "--slug", "w", "--round", "1", "--verdict", "pass");
    check(j.next().step === "hunt-review", "once the round is judged, the run goes on and is not sent back");
  } finally { j.done(); }

  section("run next — killed anywhere, it says where the run was");
  const k = project(ROOT, { shape: "one" });
  try {
    const n = await k.drive({ until: (x) => x.step === "build" });
    const stem = n.dispatch[0].stem;
    k.dispatch("build");
    let r = k.next();
    check(r.step === "build" && r.wait && r.in_flight.join() === stem && !r.dispatch.length, "an order in flight is waited for, not sent again");
    put(k.cwd, "a.mjs", "x"); k.result(stem, "task-executor");
    r = k.next();
    check(r.check.map((c) => c.stem).join() === stem && !r.wait, "an answered attempt whose slice check never ran is checked, not built again");
    rmSync(join(k.cwd, `.shapeup/w/results/${stem}.json`));
    k.K("order", "abandon", "--slug", "w");
    check(k.next().dispatch.map((c) => c.stem).join() === stem, "an abandoned one is dispatched again");
    const before = hashTree(k.cwd);
    k.next(); k.next("--escalate");
    check(hashTree(k.cwd) === before, "asking changes nothing in the project");
    put(k.cwd, "shapeup/w/plan.md", "# no tables\n");
    const lost = k.K("run", "next", "--slug", "w");
    check(lost.status === 1 && lost.out.step === null && /Slices/.test(lost.out.reason), "a state it cannot place is said, never guessed");
  } finally { k.done(); }
}
