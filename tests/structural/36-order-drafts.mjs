// The orders and gate packets the kernel writes from the blueprint: each is one the schema and `order open` accept
// (the driven runs of 35 open every one), carries what the round left behind, and is refused where it would do harm.
import { join } from "node:path";
import { writeFileSync, rmSync, existsSync } from "node:fs";
import { project } from "../lib/drive.mjs";
import { put, json, slurp, fire } from "../lib/fixture.mjs";

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (c, m) => (c ? ok(m) : fail(m));
  const eq = (got, want, m) => check(JSON.stringify(got) === JSON.stringify(want), `${m}${JSON.stringify(got) === JSON.stringify(want) ? "" : `\n    got ${JSON.stringify(got)}`}`);
  const PROFILE = "---\narchetype: library\nbuild_probe: make build\nlaunch_probe: make launch\n---\n";

  section("order draft — every order of a run, from the files");
  const p = project(ROOT, { shape: "two", profile: PROFILE, init: ["--max-rounds", "2"], verdicts: ["FAIL", "PASS"], broken: (s, r, a) => s === "S1" && r === 1 && a === 1, answers: { "COACH-1": "skip" } });
  try {
    await p.drive({ until: (n) => { if (n.step === "evaluate") put(p.cwd, `.shapeup/w/build/r${n.round}.md`, "built\n"); return false; } });
    const by = (stem) => p.orders.find((o) => o.stem === stem)?.body;
    eq(p.orders.map((o) => o.stem), ["plan-plan", "S1-r1-a1", "S1-r1-a2", "S2-r1-a1", "evaluate-r1", "S1-r2-a1", "evaluate-r2", "hunt"], "a failed attempt, a dependent slice, a failed round and a hunt: one order each");
    const build = by("S1-r1-a1");
    eq(build.substrate, { allowed: ["a.mjs"], frozen: [".shapeup/w/**"], own: [".shapeup/w/results/S1-r1-a1.json", ".shapeup/w/discovery/**"] }, "a build order writes its slice's files and its own bookkeeping");
    check(build.payload.verify.test_cmd === "test -s a.mjs" && build.payload.scope_contract === "shapeup/w/plan.md" && build.payload.round === 1, "and carries the slice's quick checks and the plan");
    check(!["bugs", "digested_errors", "trial_history"].some((k) => k in build.payload), "a first attempt has no history to carry");
    check(existsSync(build.kernel) && build.run_id === json(join(p.cwd, ".shapeup/w/receipt.json")).run_id, "the kernel is an absolute path that is there, and the run is this one");
    check(by("S1-r1-a2").payload.trial_history?.length === 1 && by("S1-r1-a2").operation === "execute", "a second attempt carries the first one's trial");
    const fix = by("S1-r2-a1");
    check(fix.operation === "fix" && fix.payload.bugs.some((b) => b.criterion === "REQ-1.1") && fix.payload.bugs.some((b) => b.criterion === "REQ-1.10" && b.expected === "still there"), "a fix carries the criterion that failed, bug filed or not, and the case added since");
    const evaluate = by("evaluate-r1").payload;
    eq([evaluate.t0_artifacts, evaluate.run_cmd, evaluate.launch_cmd, evaluate.build_gate], [[".shapeup/w/t0/verdicts/r1-a2-t1.json", ".shapeup/w/t0/verdicts/r1-a1-t2.json"], "make build", "make launch", ".shapeup/w/build/r1.md"], "the judge gets the green check of each slice, the project's commands and the build note");
    check(evaluate.proofs.length === 3 && !("scopes_without_t0" in evaluate), "and the results that carry proofs");
    eq(by("evaluate-r1").substrate.allowed, [], "the judge may write no project file");
    check(existsSync(join(p.cwd, by("hunt").payload.eval_report)) && by("hunt").payload.app_url === null, "the hunt gets the report, and no address it was not told");
    check(p.orders.find((o) => o.stem === "hunt").omitted.includes("app_url"), "what the files do not say is named, never guessed");
  } catch (e) { fail(`the run stopped: ${e.message}`); } finally { p.done(); }

  section("order draft — what a failed round hands on");
  const failing = async (name, opts, setup, assert) => {
    const q = project(ROOT, opts);
    try { await q.drive({ until: (n) => { setup?.(q, n); return n.step === "build" && n.round === 2; } }); q.K("order", "draft", "--slug", "w"); assert((slice) => json(join(q.cwd, `.shapeup/w/orders/${slice}-r2-a1.json`)).payload, q); }
    catch (e) { fail(`${name}: ${e.message}`); } finally { q.done(); }
  };
  const loop = { L2: "proceed", L3: ["loop", "pass"] };
  await failing("whole-tree check", { shape: "one", profile: "---\nround_checks: [echo lint-broke; false]\n---\n", answers: loop }, null,
    (of) => { const b = of("S1").bugs; check(b.length === 1 && /lint-broke/.test(b[0].actual) && b[0].unowned, "a red whole-tree check goes to every slice, with what it printed"); });
  await failing("no owner", { shape: "two", verdicts: ["FAIL"], answers: loop }, (q, n) => {
    if (n.step !== "verdict") return;
    const path = join(q.cwd, ".shapeup/w/results/evaluate-r1.json"), r = json(path);
    r.verdict.criteria.push({ criterion: "AC-UNKNOWN", verdict: "FAIL", evidence: "seen broken" });
    r.verdict.bugs = [{ severity: "major", criterion: "REQ-1.1", file_line: "a.mjs:1", repro: "run it", expected: "x", actual: "y" }];
    writeFileSync(path, JSON.stringify(r));
  }, (of) => {
    const b = of("S1").bugs;
    check(b.filter((x) => x.criterion === "REQ-1.1").length === 1 && b.find((x) => x.criterion === "REQ-1.1").file_line === "a.mjs:1", "a filed bug stands for its criterion, once");
    check(b.find((x) => x.criterion === "AC-UNKNOWN")?.unowned === true, "a failure that traces to no slice is marked, not dropped");
  });
  await failing("sent back", { answers: { H: "fix-findings" }, findings: [{ marker: "~", line: "[QA-001] [REQ-1] a double click makes two", repro: "1. click twice" }] }, null,
    (of) => { const b = of("S1").bugs; check(b.length === 1 && b[0].criterion === "REQ-1.10" && /click twice/.test(b[0].repro), "a finding sent back arrives as its new case, with the hunt's repro"); });

  section("order draft — a green slice sent back in the same round");
  const r = project(ROOT, { profile: "---\nround_checks: [test -f lint-ok]\n---\n" });
  try {
    await r.drive({ until: (n) => n.step === "round-close" });
    const d = r.K("order", "draft", "--slug", "w", "--step", "build", "--slice", "S1").out;
    const o = json(join(r.cwd, d.orders[0].order));
    check(d.orders[0].stem === "S1-r1-a2" && o.operation === "fix" && o.payload.bugs[0].check === "test -f lint-ok", "it is a fix, one attempt on, with the round's red check");
    check(r.next().step === "build" && r.next().dispatch[0].stem === "S1-r1-a2", "once drafted, it is the run's next work");
    r.K("order", "open", "--slug", "w", "--order", d.orders[0].order);
    check(r.next().wait === true, "opened, it is waited for before the round closes");
    put(r.cwd, "lint-ok", "x"); r.result("S1-r1-a2", "task-executor");
    check(r.next().check[0].attempt === 2, "answered, its slice check is owed");
    r.K("verify", "slice", "shapeup/w/plan.md", "--slice", "S1", "--round", "1", "--attempt", "2");
    check(r.next().step === "round-checks", "and the round's checks run again after it");
  } catch (e) { fail(`the run stopped: ${e.message}`); } finally { r.done(); }

  section("order draft — refusals");
  const k = project(ROOT, { shape: "two" });
  const draft = (...a) => k.K("order", "draft", "--slug", "w", ...a);
  try {
    check(draft().status === 1, "with no run open there is nothing to draft");
    await k.drive({ until: (n) => n.step === "build" });
    const path = join(k.cwd, ".shapeup/w/orders/S1-r1-a1.json");
    const d = draft();
    check(d.status === 0 && d.out.step === "build" && d.out.orders.length === 1 && !d.out.off_course, "with no step named, it drafts the one the run is on");
    const write = { tool_name: "Write", tool_input: { file_path: join(k.cwd, "elsewhere.mjs"), content: "x" }, cwd: k.cwd };
    const denied = () => fire(ROOT, "hooks/sandbox-guard.mjs", write, { cwd: k.cwd }).out?.hookSpecificOutput?.permissionDecision === "deny";
    check(!denied(), "a draft fences nothing");
    const noted = json(path); noted.payload.decisions = [{ id: "ESC-01", answer: "keep the cache" }]; put(k.cwd, ".shapeup/w/orders/S1-r1-a1.json", noted);
    check(draft().out.orders[0].kept && json(path).payload.decisions?.[0].id === "ESC-01", "a draft the loop added an answer to is kept");
    check(draft("--slice", "S2").status === 1, "a slice behind another is not drafted");
    const early = draft("--step", "evaluate");
    check(early.status === 0 && /"build"/.test(early.out.off_course), "a step the run is not on is drafted, and the answer says where the run is");
    check(json(join(k.cwd, ".shapeup/w/orders/evaluate-r1.json")).payload.scopes_without_t0.join() === "S2,S1", "its unbuilt slices are named to the judge");
    check(draft("--step", "census").status === 1 && draft("--step", "nope").status === 1, "a step with no order, and one that is not there, are refused");
    k.K("order", "open", "--slug", "w", "--order", ".shapeup/w/orders/S1-r1-a1.json");
    check(denied(), "opened, it fences");
    const live = slurp(path);
    check(draft("--slice", "S1").status === 1 && slurp(path) === live, "an order in flight is not written again");
    k.K("order", "abandon", "--slug", "w");
    check(draft("--slice", "S1").status === 0 && slurp(path) !== live, "an abandoned one is");
  } catch (e) { fail(`the run stopped: ${e.message}`); } finally { k.done(); }

  section("run next — what each gate is sent");
  const g = project(ROOT, { shape: "two" });
  const sent = new Map();
  try {
    await g.drive({ until: (n) => { if (n.gate) sent.set(n.gate, n); return false; } });
    check(sent.size === 8, `all eight gates were asked (${[...sent.keys()].join(", ")})`);
    check([...sent.values()].every((n) => n.read.length && n.read.every((r) => !r.includes("<"))), "each with paths that are there");
    eq(sent.get("L2").ask, ["plan next --round 1 --slug w", "plan proofs --slice S1 --slug w", "plan proofs --slice S2 --slug w"], "Round Close gets the proofs of every slice");
    check(sent.get("L1").absent.includes(".shapeup/w/breadboard.md"), "a path that is not there is said to be absent");
    const bad = [...sent.values()].flatMap((n) => n.ask).filter((c) => g.K(...c.split(" ")).status === 2);
    check(!bad.length, `every command it names is one the kernel runs${bad.length ? `: not ${bad.join("; ")}` : ""}`);
    rmSync(join(g.cwd, ".shapeup/w/close.json")); put(g.cwd, ".shapeup/w/gates.jsonl", ""); put(g.cwd, ".shapeup/w/override.md", "slow down\n");
    check(g.next().read.at(-1) === ".shapeup/w/override.md", "a person's note goes with every gate");
  } catch (e) { fail(`the run stopped: ${e.message}`); } finally { g.done(); }
}
