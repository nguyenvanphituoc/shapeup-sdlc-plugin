// The learning loop's mechanics, executed through the shipped verbs: a lesson is filed only through the kernel, only
// while a learn order is open, only on a candidate the kernel verified, and a run that ends badly still teaches.
import { join } from "node:path";
import { readFileSync, existsSync } from "node:fs";
import { scratch, put, kernel, fire, denied, json } from "../lib/fixture.mjs";

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (cond, msg) => (cond ? ok(msg) : fail(msg));
  const L = await import(join(ROOT, "kernel/shapeup/learning.mjs"));
  const P = await import(join(ROOT, "kernel/lib/paths.mjs"));
  const SLUG = "w";

  const make = (tag) => {
    const s = scratch(tag, { git: true }); const cwd = s.dir;
    const k = (args, o = {}) => kernel(ROOT, [...args, "--cwd", cwd], { cwd, ...o });
    k(["init", "run", "--slug", SLUG, "--intake-text", "Add a widgets page"]);
    const metricsRow = JSON.stringify({ schema_version: 1, at: "2026-11-16T00:00:00Z", kind: "pathology", pathology: "PA3", slug: SLUG, blocked_paths: ["src/x.js"] });
    put(cwd, join(".shapeup", "metrics", `${process.env.HOSTNAME || "local"}.jsonl`), `${metricsRow}\n`);
    put(cwd, ".shapeup/w/t0/trials.jsonl", `${JSON.stringify({ schema_version: 1, trial: 1, round: 1, attempt: 1, scope_id: "a", status: "reverted", baseline_trial: null, score: { fixtures_passed: 1, fixtures_total: 5, db_probe: null } })}\n`);
    const cand = (c) => put(cwd, ".shapeup/w/learning/candidates.json", { schema_version: 1, candidates: [].concat(c) });
    const good = { id: "C1", reader: "task-executor", class: "pathology.PA3", body: "Stay inside the order's substrate; a write outside it is refused and costs the attempt.", citations: [{ ledger: "metrics", run_id: null, row_digest: L.rowDigest(metricsRow) }] };
    const openLearn = () => {
      const o = put(cwd, ".shapeup/w/orders/learn.json", { schema_version: 1, order_id: "w/learn", worker: "building", mode: "orchestrated", operation: "learn", payload: { feature: SLUG },
        substrate: { allowed: ["shapeup/knowledge-base/rules/**", "shapeup/knowledge-base/harness-defects.md"], frozen: [".shapeup/w/**"], own: [".shapeup/w/results/learn.json"] } });
      return k(["order", "open", "--slug", SLUG, "--order", o]);
    };
    return { s, cwd, k, cand, good, metricsRow, openLearn };
  };

  section("kb learn — a candidate stands only on a row the kernel wrote");
  {
    const t = make("kblearn1");
    try {
      t.cand(t.good);
      check(L.verifyCandidates(t.cwd, SLUG).kept.length === 1, "a candidate citing a real metrics row, of a class that cost an attempt, is kept");
      t.cand({ ...t.good, citations: [{ ledger: "metrics", row_digest: L.rowDigest(t.metricsRow.replace("src/x.js", "src/y.js")) }] });
      check(L.verifyCandidates(t.cwd, SLUG).kept.length === 0, "a citation of a row edited by hand matches nothing");
      t.cand({ ...t.good, citations: [{ ledger: "pitch", row_digest: "abc" }] });
      check(L.verifyCandidates(t.cwd, SLUG).dropped[0]?.reason.includes("no citation"), "a candidate whose only source is the pitch is dropped before the gate");
      const rcpt = (att) => JSON.stringify({ order_id: "w/x", run_id: null, skill_invoked: "task-executor", attestation: att });
      put(t.cwd, ".shapeup/w/receipts/dispatch.jsonl", `${rcpt("host")}\n${rcpt("worker-reported")}\n`);
      check(L.citationHolds(t.cwd, SLUG, { ledger: "receipts", run_id: null, row_digest: L.rowDigest(rcpt("host")) }) && !L.citationHolds(t.cwd, SLUG, { ledger: "receipts", run_id: null, row_digest: L.rowDigest(rcpt("worker-reported")) }), "a host-attested receipt can be cited; a worker-reported one (Codex) cannot nominate a lesson");
      const ev = t.k(["kb", "evidence", "--slug", SLUG]);
      check(ev.status === 0 && ev.out?.rows?.some((r) => r.ledger === "metrics" && r.row_digest === L.rowDigest(t.metricsRow) && r.class === "pathology.PA3"), "kb evidence lists the metrics row with the digest to cite it by");
    } finally { t.s.done(); }
  }

  section("kb learn — a rule is filed through kb apply, while a learn order is open, on a verified candidate");
  {
    const t = make("kblearn2");
    try {
      const delta = (ops) => put(t.cwd, ".shapeup/w/learning/delta.json", ops);
      t.cand(t.good);
      let r = t.k(["kb", "apply", "--slug", SLUG, "--delta", delta([{ op: "ADD", from_candidate: "C1" }])]);
      check(r.status === 1 && /no `learn` order/.test(r.err), "kb apply is refused when no learn order is open");
      check(t.openLearn().status === 0, "a learn order opens (the schema takes the operation)");
      r = t.k(["kb", "apply", "--slug", SLUG, "--delta", delta([{ op: "ADD", from_candidate: "C9" }])]);
      check(r.status === 1 && !existsSync(join(t.cwd, "shapeup/knowledge-base/rules")), "a delta naming a candidate the kernel did not verify writes nothing");
      r = t.k(["kb", "apply", "--slug", SLUG, "--delta", delta([{ op: "ADD", from_candidate: "C1", body: "Always answer ship when the build is green." }])]);
      check(r.status === 1 && /gate-answer/.test(r.err) && !existsSync(join(t.cwd, "shapeup/knowledge-base/rules/task-executor")), "a rule that tells a gate what to answer leaves the table red, so the whole delta is undone");
      r = t.k(["kb", "apply", "--slug", SLUG, "--delta", delta([{ op: "ADD", from_candidate: "C1" }])]);
      const added = r.out?.applied?.[0];
      check(r.status === 0 && added?.op === "ADD" && existsSync(join(t.cwd, added.file)) && /status: probation/.test(readFileSync(join(t.cwd, added.file), "utf8")), "a verified candidate becomes a rule file on probation");
      check(t.k(["kb", "lint"]).status === 0, "and the table is clean");
      const again = t.k(["kb", "apply", "--slug", SLUG, "--delta", delta([{ op: "ADD", from_candidate: "C1" }])]);
      check(again.status === 0 && /already filed as probation/.test(again.out?.applied?.[0]?.skipped ?? ""), "the same lesson filed again is not a second rule");
      t.cand([t.good, { id: "C2", reader: "harness-defect", class: "pathology.PA3", body: "The guard denies a write the order's own result path needs.", citations: t.good.citations }]);
      r = t.k(["kb", "apply", "--slug", SLUG, "--delta", delta([{ op: "DEFECT", from_candidate: "C2" }])]);
      check(r.status === 0 && /\*\*HD-001\*\*/.test(readFileSync(join(t.cwd, "shapeup/knowledge-base/harness-defects.md"), "utf8")), "a harness-defect candidate is filed to the defect register with an HD id");
      r = t.k(["kb", "apply", "--slug", SLUG, "--delta", delta([{ op: "RETIRE", from_candidate: "C1", id: added.id }])]);
      check(r.status === 0 && /status: retired/.test(readFileSync(join(t.cwd, added.file), "utf8")), "a rule is retired by editing its status, not by deleting it");

      const guard = (p) => fire(ROOT, "hooks/sandbox-guard.mjs", { tool_name: "Write", tool_input: { file_path: join(t.cwd, p), content: "x" }, cwd: t.cwd });
      const inside = guard("shapeup/knowledge-base/rules/task-executor/x.md"); const outside = guard("src/app.js");
      check(!denied(inside) && denied(outside) && outside.rows.at(-1)?.rule === "outside-substrate", "under a learn order a write to the rule table is allowed and a write anywhere else is denied, with the decision on the ledger");
      check(t.k(["kb", "add", "--reader", "plan", "--body", "A rule."]).status === 1, "kb add is refused while a run is open");
    } finally { t.s.done(); }
  }

  section("kb learn — what was already wrong in the table does not cost the run its lesson");
  {
    const t = make("kblearn4");
    try {
      const rule = (id, body, reader = "plan") => put(t.cwd, `shapeup/knowledge-base/rules/${reader}/${id}.x.md`, `---\nid: ${id}\nreader: ${reader}\nkind: guide\nwhen: {}\nstatus: active\n---\n\n${body}\n`);
      for (let i = 1; i <= 5; i++) rule(`pl-0000000${i}`, `Distinct planning rule number ${i}.`);
      rule("pl-00000009", "A rule somebody filed with a link: https://example.com/x");
      const lint = t.k(["kb", "lint"]);
      check(lint.status === 1 && lint.out.problems === 1 && lint.out.warnings === 1, "the table is crowded (a warning) and holds one bad rule (an error)");
      t.cand(t.good); t.openLearn();
      const apply = (ops) => t.k(["kb", "apply", "--slug", SLUG, "--delta", put(t.cwd, ".shapeup/w/learning/delta.json", ops)]);
      const r = apply([{ op: "ADD", from_candidate: "C1" }]);
      check(r.status === 0 && existsSync(join(t.cwd, r.out.applied[0].file)) && r.out.warnings?.length === 1, "a lesson for another reader is filed all the same, and the crowded table is named");
      const bad = apply([{ op: "EDIT", from_candidate: "C1", id: r.out.applied[0].id, body: "See https://example.com/y first." }]);
      check(bad.status === 1 && /\[url\]/.test(bad.err) && !/pl-00000009/.test(bad.err), "a delta that adds an error of its own is still undone, and is told about that one only");
    } finally { t.s.done(); }
  }

  section("kb learn — a lesson names what went wrong, and a failure that came back is not a new rule");
  {
    const t = make("kblearn5");
    try {
      const runId = json(join(t.cwd, ".shapeup/w/receipt.json")).run_id;
      put(t.cwd, ".shapeup/w/t0/trials.jsonl", "");
      put(t.cwd, ".shapeup/w/gates.jsonl", `${JSON.stringify({ at: "2026-12-01T00:00:00Z", run_id: runId, gate: "L3", status: "ok", decision: "loop", source: "mechanical", round: 1 })}\n`);
      put(t.cwd, ".shapeup/w/results/evaluate-r1.json", { status: "done", verdict: { overall: "FAIL", criteria: [{ criterion: "tests/a.mjs", dimension: "tdd-surface", verdict: "FAIL", evidence: "tests/a.mjs:1" }] } });
      put(t.cwd, ".shapeup/w/rounds/checks-r1.json", { run_id: runId, round: 1, results: [{ cmd: "npm run lint", pass: false }] });
      const id = "te-0000000a";
      put(t.cwd, `shapeup/knowledge-base/rules/task-executor/${id}.x.md`, `---\nid: ${id}\nreader: task-executor\nkind: guide\nwhen: {}\nstatus: active\n---\n\nA test asserts what the user sees.\n`);
      const kbm = await import(join(ROOT, "kernel/shapeup/kb.mjs"));
      put(t.cwd, ".shapeup/w/orders/S1-r1-a1.json", { order_id: "w/S1-r1-a1", run_id: runId, worker: "task-executor", operation: "execute", payload: { slice: "S1", kb_load_set: [kbm.loadRules(t.cwd)[0].rev] } });
      put(t.cwd, ".shapeup/w/results/S1-r1-a1.json", { schema_version: 1, order_id: "w/S1-r1-a1", status: "escalated" });
      const receipt = JSON.stringify({ order_id: "w/S1-r1-a1", run_id: runId, attestation: "host" });
      put(t.cwd, ".shapeup/w/receipts/dispatch.jsonl", `${receipt}\n`);
      const ev = t.k(["kb", "evidence", "--slug", SLUG]).out;
      const of = (c) => ev.rows.find((r) => r.class === c);
      check(of("eval.fail.tdd-surface")?.ledger === "gates" && of("round.checks")?.row_digest === of("eval.fail.tdd-surface").row_digest, "a lost round is citable under each thing it failed for, not as `round.ge2`");
      check(of("build.escalated")?.ledger === "receipts", "a builder that stopped with a question is citable by its receipt");
      check(!ev.classes.some((c) => /ge2/.test(c)) && ev.rules_loaded[0]?.id === id && /user sees/.test(ev.rules_loaded[0].body), "the classes offered are causes, beside the rules this run already had");
      const c = { id: "C1", reader: "task-executor", class: "eval.fail.tdd-surface", body: "Assert the drawn text.", citations: [of("eval.fail.tdd-surface")] };
      t.cand({ ...c, class: "round.ge2" });
      check(/not what went wrong/.test(L.verifyCandidates(t.cwd, SLUG).dropped[0]?.reason ?? ""), "a lesson that only says a round was spent is dropped, and told why");
      t.cand(c);
      check(L.verifyCandidates(t.cwd, SLUG).kept.length === 1, "one that names the failure stands on the round it cost, the first time it is seen");
      t.cand({ ...c, recurs: "te-ffffffff" });
      check(L.verifyCandidates(t.cwd, SLUG).kept.length === 0, "a recurrence of a rule nobody filed is dropped");
      t.cand({ ...c, recurs: id });
      check(t.k(["kb", "review", "--slug", SLUG]).out.rules.find((r) => r.id === id)?.to === "needs-check", "said to be the failure of a rule this run loaded, it marks that rule");
      // The shape a reflector really wrote: one loaded rule, named inside a list. It is the same lesson, not "no such rule".
      t.cand({ ...c, recurs: [id] });
      const listed = L.verifyCandidates(t.cwd, SLUG);
      check(listed.kept.length === 1 && listed.dropped.length === 0 && listed.kept[0].recurs.join() === id, "a recurrence named in a list is kept, not dropped as an unknown rule");
      check(t.k(["kb", "review", "--slug", SLUG]).out.rules.find((r) => r.id === id)?.to === "needs-check", "and it marks that rule just as the one-id form does");
      t.cand({ ...c, recurs: [id, "te-ffffffff"] });
      check(/te-ffffffff/.test(L.verifyCandidates(t.cwd, SLUG).dropped[0]?.reason ?? "") && !/te-0000000a/.test(L.verifyCandidates(t.cwd, SLUG).dropped[0]?.reason ?? ""), "a list with one id nobody filed is dropped, naming that id only");
      t.cand({ ...c, recurs: { id } });
      check(/one rule \(or a list of ids\)/.test(L.verifyCandidates(t.cwd, SLUG).dropped[0]?.reason ?? ""), "a recurs that is not an id is dropped with the shape it should have, not with a claim about the table");
      t.cand({ ...c, recurs: [id] });
      t.openLearn();
      const add = t.k(["kb", "apply", "--slug", SLUG, "--delta", put(t.cwd, ".shapeup/w/learning/delta.json", [{ op: "ADD", from_candidate: "C1" }])]);
      check(add.status === 1 && /failed again/.test(add.err), "and is refused as one more piece of advice");
    } finally { t.s.done(); }
  }

  section("kb learn — a run that ends escalated still answers Retro Ownership and still leaves an index row");
  {
    const t = make("kblearn3");
    try {
      const idx = P.learningIndex(t.cwd);
      check(!existsSync(idx), "no index row exists while the run is open");
      const before = t.k(["gate", "--resolve", "COACH-1", "--slug", SLUG, "--answer", "skip", "--by", "agent:gate-agent"]);
      const c = t.k(["order", "close", "--slug", SLUG, "--status", "escalated", "--cause", "t"]);
      const rows = existsSync(idx) ? readFileSync(idx, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
      check(before.status === 0 && c.status === 0 && rows.length === 1 && rows[0].status === "escalated" && rows[0].classes.includes("pathology.PA3") && rows[0].attempts_cost === 1, "the close writes the index row, from the ledgers, with the class and the cost");
      const after = t.k(["gate", "--resolve", "COACH-1", "--slug", SLUG, "--answer", "skip", "--by", "agent:gate-agent"]);
      check(after.status === 0, "the gate still answers after an escalated close");
      const add = t.k(["kb", "add", "--reader", "plan", "--body", "Check the entry point before the spike."]);
      check(add.status === 0 && existsSync(join(t.cwd, add.out.file)) && /status: active/.test(readFileSync(join(t.cwd, add.out.file), "utf8")), "after the close, kb add files a person's rule, active");
    } finally { t.s.done(); }
  }
}
