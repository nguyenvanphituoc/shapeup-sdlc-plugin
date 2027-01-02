// Two things an unattended run must do on the kernel grant alone: hash the evidence it cites, and hand a judge or a
// hunter that came back without an answer out again. The second must never become a way to re-roll a grade.
import { createHash } from "node:crypto";
import { join } from "node:path";
import { appendFileSync } from "node:fs";
import { scratch, put, kernel, existsSync } from "../lib/fixture.mjs";

const PLAN = `---
schema_version: 1
feature: w
entry_point: a.mjs
---
## Requirements
| req | clause | source |
|---|---|---|
| REQ-1 | it works | R1 |

## Cases
| case | req | kind | given | expect | check |
|---|---|---|---|---|---|
| REQ-1.1 | REQ-1 | happy | a | b | test -f a.mjs |

## Slices
| slice | reqs | files | depends_on | entry_call_site |
|---|---|---|---|---|
| S1 | REQ-1 | a.mjs | | a.mjs |
`;

const RUN = "w-20270101T000000Z-aaaaaaaa";
const row = (gate, round = null) => JSON.stringify({ at: new Date().toISOString(), run_id: RUN, gate, status: "ok", decision: "proceed", round }) + "\n";
const escalated = (extra = {}) => ({ schema_version: 1, order_id: "w/evaluate-r1", worker: "spec-evaluator", status: "escalated", deviations: ["may I run the check?"], ...extra });

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (c, m) => (c ? ok(m) : fail(m));
  const fx = scratch("held", { git: true });
  const cwd = fx.dir;
  const K = (...args) => kernel(ROOT, [...args, "--cwd", cwd], { cwd });
  const R = (...p) => join(cwd, ".shapeup", "w", ...p);
  const retry = (stem = "evaluate-r1") => K("order", "retry", "--slug", "w", "--stem", stem);
  const seed = (result) => {
    put(cwd, ".shapeup/w/orders/evaluate-r1.json", { order_id: "w/evaluate-r1" });
    put(cwd, ".shapeup/w/results/evaluate-r1.json", result);
  };
  try {
    section("held-dispatch — verify hash prints the digest a verdict cites, on the kernel grant alone");
    put(cwd, "evidence.json", "{\"a\":1}\n");
    const h = K("verify", "hash", "evidence.json");
    const want = createHash("sha256").update("{\"a\":1}\n").digest("hex");
    check(h.status === 0 && h.raw === `${want}  evidence.json\n`, "verify hash prints `<sha256>  <path>`");
    check(K("verify", "hash", "absent.json").status === 1, "verify hash exits 1 on a file that is not there");

    section("held-dispatch — an escalated judge is reported, and can be handed out again a bounded number of times");
    put(cwd, "shapeup/w/plan.md", PLAN);
    put(cwd, "shapeup/w/project-profile.md", "---\nschema_version: 1\narchetype: library\n---\n");
    put(cwd, ".shapeup/w/receipt.json", { run_id: RUN });
    put(cwd, ".shapeup/w/run-args.json", { slug: "w", budgets: { maxRounds: 2 } });
    put(cwd, ".shapeup/w/gates.jsonl", row("L0") + row("L1") + row("L2", 1));
    seed(escalated());
    const held = K("run", "next", "--slug", "w");
    check(held.out?.gate === "L3" && held.out?.held?.stem === "evaluate-r1" && held.out?.held?.question === "may I run the check?" && held.out?.held?.retries_left === 2,
      `run next names the judge that gave no verdict (got ${held.raw.slice(0, 200)})`);

    const first = retry();
    check(first.status === 0 && !existsSync(R("results", "evaluate-r1.json")) && !existsSync(R("orders", "evaluate-r1.json")), "retry moves the order and the result aside");
    check(existsSync(R("archive", RUN, "evaluate-r1-escalated-1", "result.json")) && existsSync(R("archive", RUN, "evaluate-r1-escalated-1", "order.json")), "and keeps both in the run's archive");
    check(K("run", "next", "--slug", "w").out?.step === "evaluate", "the run is back on the evaluate step");
    seed(escalated());
    check(retry().status === 0, "a second retry is allowed");
    seed(escalated());
    const third = retry();
    check(third.status === 1 && existsSync(R("results", "evaluate-r1.json")), "a third is refused, and nothing moves");

    section("held-dispatch — retry never re-rolls a grade");
    put(cwd, ".shapeup/w/receipt.json", { run_id: "w-other" });
    put(cwd, ".shapeup/w/gates.jsonl", "");
    seed(escalated({ status: "done", verdict: { overall: "FAIL" } }));
    check(retry().status === 1, "a finished evaluation is refused");
    seed(escalated({ verdict: { overall: "FAIL" } }));
    check(retry().status === 1, "an escalated result that carries a grade is refused");
    seed(escalated());
    check(retry("S1-r1-a1").status === 1, "a build order is not retried this way");
    appendFileSync(R("gates.jsonl"), JSON.stringify({ run_id: "w-other", gate: "L3", status: "ok", decision: "stop", round: 1 }) + "\n");
    check(retry().status === 1, "refused once the Verdict gate of that round is answered");
    put(cwd, ".shapeup/w/gates.jsonl", "");
    put(cwd, ".shapeup/w/close.json", { status: "escalated" });
    check(retry().status === 1, "refused on a closed run");
  } finally {
    fx.done();
  }
}
