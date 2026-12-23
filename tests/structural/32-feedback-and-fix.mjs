// What a run says about the harness when it closes, and the check that replaces a rule advice did not keep.
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scratch, put, kernel } from "../lib/fixture.mjs";

const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const PLAN = `## Requirements
| req | clause |
|---|---|
| REQ-1 | a thing |

## Cases
| case | req | kind | given | expect | check |
|---|---|---|---|---|---|
| REQ-1.1 | REQ-1 | happy | x | y | test -f a.mjs |

## Slices
| slice | reqs | files | entry_call_site |
|---|---|---|---|
| S1 | [REQ-1] | [a.mjs] | n/a: lib |
`;

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (c, m) => (c ? ok(m) : fail(m));

  section("feedback — a closing run leaves one record of itself");
  {
    const s = scratch("feedback"); const cwd = s.dir;
    const K = (...a) => kernel(ROOT, [...a, "--cwd", cwd], { cwd });
    try {
      check(K("run", "feedback", "--slug", "w").status === 1, "with no run there is nothing to write");
      K("init", "run", "--slug", "w", "--intake-text", "t", "--max-rounds", "3");
      const runId = json(join(cwd, ".shapeup/w/receipt.json")).run_id;
      put(cwd, "shapeup/w/plan.md", PLAN);
      put(cwd, ".shapeup/w/orders/S1-r1-a1.json", { order_id: "w/S1-r1-a1", run_id: runId, worker: "task-executor", payload: { slice: "S1", round: 1 } });
      const build = (proofs) => put(cwd, ".shapeup/w/results/S1-r1-a1.json", { schema_version: 1, order_id: "w/S1-r1-a1", status: "done", proofs });
      const ask = () => K("plan", "proofs", "--slug", "w", "--slice", "S1", "--round", "1").status;
      build([]); ask(); ask();
      build([{ case: "REQ-1.1", removed: "all", red: "no a.mjs" }]); ask();
      check(readFileSync(join(cwd, ".shapeup/w/proofs.jsonl"), "utf8").trim().split("\n").length === 2, "asking twice for the same answer is one row");
      put(cwd, ".shapeup/w/results/evaluate-r1.json", { status: "done", proofs_repeated: [{ case: "REQ-1.1", held: false }], verdict: { overall: "FAIL", criteria: [{ criterion: "REQ-1.1", verdict: "FAIL", dimension: "tdd-surface", evidence: "a.mjs:1" }] } });
      put(cwd, ".shapeup/decisions.jsonl", [[runId, "deny"], [runId, "allow"], ["other", "deny"]].map(([run_id, verdict]) => JSON.stringify({ run_id, verdict, hook: "h", rule: "r", subject: "secret words" })).join("\n") + "\n");
      check(K("order", "close", "--slug", "w", "--status", "aborted", "--cause", "test").status === 0, "the run closes");
      const p = join(cwd, ".shapeup/_feedback", `${runId}.json`);
      const f = existsSync(p) ? json(p) : {};
      check(f.status === "aborted" && f.plugin_version && f.minutes?.phases?.some((x) => x.phase === "close"), "the close wrote it, with the ending, the plugin's version and the whole wall clock");
      check(f.rounds?.[0]?.failed_for.join() === "eval.fail.tdd-surface" && f.rounds[0].failed_cases.join() === "REQ-1.1", "a failed round says what it failed for");
      check(f.proofs?.sent_back[0]?.first_missing.join() === "REQ-1.1" && !f.proofs.sent_back[0].still_missing.length && f.proofs.cases_shown === 1 && f.proofs.false === 1, "a builder sent back for a proof, and a proof the judge found false, are both counted");
      check(f.denials?.length === 1 && f.denials[0].count === 1 && !JSON.stringify(f).includes("secret words"), "denials are counted for this run only, without what was being run");
      writeFileSync(join(cwd, ".shapeup/w/gates.jsonl"), "not json\n");
      check(K("run", "feedback", "--slug", "w").status === 0, "a damaged ledger does not stop it being written again");
    } finally { s.done(); }
  }

  section("fix — a rule becomes enforced only by a check seen to catch the mistake");
  {
    const s = scratch("enforce"); const cwd = s.dir;
    const K = (...a) => kernel(ROOT, ["kb", "enforce", ...a, "--cwd", cwd], { cwd });
    try {
      const id = "te-0000000a"; const file = join(cwd, "shapeup/knowledge-base/rules/task-executor", `${id}.x.md`);
      const rule = (status) => put(cwd, `shapeup/knowledge-base/rules/task-executor/${id}.x.md`, `---\nid: ${id}\nreader: task-executor\nkind: guide\nwhen: {}\nstatus: ${status}\n---\n\nNever leave a debug line.\n`);
      rule("needs-check");
      put(cwd, ".shapeup/_kb/effect.jsonl", `${JSON.stringify({ rule_id: id, slug: "older", recurred: true })}\n`);
      put(cwd, "src/a.txt", "clean\n");
      const bad = put(cwd, ".shapeup/_kb/enforce/m.txt", "clean\nDEBUG\n");
      const intact = () => readFileSync(join(cwd, "src/a.txt"), "utf8") === "clean\n" && !existsSync(join(cwd, ".shapeup/_kb/enforce/backup.json"));
      const status = () => /^status: (.*)$/m.exec(readFileSync(file, "utf8"))[1];
      const go = (by, ...more) => K("--id", id, "--by", by, "--file", "src/a.txt", "--mistake", bad, ...more);

      const l = K();
      check(l.out.needs_check[0]?.id === id && l.out.needs_check[0].came_back_in.join() === "older", "the rules that need a check are listed with the runs their failure came back in");
      check(K("--id", id).status === 2, "an id alone enforces nothing");
      let r = go("true");
      check(r.status === 1 && /still passes with the mistake/.test(r.err) && intact() && status() === "needs-check", "a check that passes over the mistake is refused, and the file is back");
      r = go("false");
      check(r.status === 1 && /already fails/.test(r.err) && intact(), "one that fails on the project as it is shows nothing");
      check(go("no-such-command-here").status === 1 && status() === "needs-check", "a missing command is not a red check");
      r = K("--id", id, "--by", "true", "--file", "../out.txt", "--mistake", bad);
      check(r.status === 1 && /not a file of the project/.test(r.err), "a file outside the project is refused");
      put(cwd, ".shapeup/active-scope", "x");
      check(go("! grep -q DEBUG src/a.txt").status === 1 && intact(), "nothing is tried while a run is open");
      const { rmSync } = await import("node:fs"); rmSync(join(cwd, ".shapeup/active-scope"));
      r = go("! grep -q DEBUG src/a.txt");
      check(r.status === 0 && intact() && status() === "enforced", "one that passes, then fails on the mistake, enforces the rule");
      const kb = await import(join(ROOT, "kernel/shapeup/kb.mjs"));
      check(kb.lintErrors(cwd).length === 0 && kb.loadRules(cwd)[0].meta.enforced_by === "! grep -q DEBUG src/a.txt", "the rule names the command and the table is clean");
      const sel = kernel(ROOT, ["kb", "select", "--reader", "task-executor", "--cwd", cwd], { cwd });
      check(sel.status === 0 && !JSON.stringify(sel.out).includes(id), "and no order loads it any more");
      rule("enforced");
      check(kb.lintErrors(cwd).some((p) => p.rule === "enforced-by"), "a hand-set `enforced` without a command is refused by lint");

      const b64 = (t) => Buffer.from(t).toString("base64");
      put(cwd, "src/a.txt", "clean\nDEBUG\n");
      put(cwd, ".shapeup/_kb/enforce/backup.json", { file: join(cwd, "src/a.txt"), original: b64("clean\n"), broken: b64("clean\nDEBUG\n") });
      check(K().status === 0 && intact(), "a check that was cut off is repaired by the next call");
      put(cwd, "src/a.txt", "edited by hand\n");
      put(cwd, ".shapeup/_kb/enforce/backup.json", { file: join(cwd, "src/a.txt"), original: b64("clean\n"), broken: b64("clean\nDEBUG\n") });
      check(K().status === 1 && readFileSync(join(cwd, "src/a.txt"), "utf8") === "edited by hand\n", "unless somebody has edited the file since: then it is left for a person");
    } finally { s.done(); }
  }
}
