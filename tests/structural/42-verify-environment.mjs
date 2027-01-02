// Verification environment v2.1: structured Surfaces and Seeds tables in project-profile.md,
// production-guarded tiered `run seed`, clean surface teardown on `warm --stop` and `order close`,
// two-phase single-command `run checks`, enriched evaluate/hunt orders, and mechanical `verify hunt`.
import { join } from "node:path";
import { writeFileSync, utimesSync, existsSync, symlinkSync } from "node:fs";
import { scratch, put, kernel, slurp, json } from "../lib/fixture.mjs";

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);

const PROFILE = `---
schema_version: 1
archetype: web-service
entry_point: src/server.mjs
app_url: http://localhost:3999
run_cmd: true
round_checks: [test -f lint-ok]
out_of_bounds: [live payments, real email]
---

## Surfaces

| surface | start | ready | stop | driver | isolation | evidence |
|---|---|---|---|---|---|---|
| browser | node -e "require('fs').writeFileSync('.tmp/warm-up','1'); setInterval(()=>{},10000)" | test -f .tmp/warm-up | node -e "require('fs').writeFileSync('.tmp/stopped','1'); require('fs').rmSync('.tmp/warm-up',{force:true})" | npx playwright | shared | screenshot |
| simulator | true | true | true | maestro | exclusive | screenshot |

## Seeds

| profile | command | fast_command | manifest | surfaces |
|---|---|---|---|---|
| default | node -e "require('fs').mkdirSync('.tmp',{recursive:true}); require('fs').appendFileSync('.tmp/seed.log','full:default\\n'); require('fs').writeFileSync('.tmp/manifest.json', JSON.stringify({users:['alice']}))" | node -e "require('fs').appendFileSync('.tmp/seed.log','fast:default\\n')" | .tmp/manifest.json | [browser] |
| empty | node -e "require('fs').appendFileSync('.tmp/seed.log','full:empty\\n')" | node -e "require('fs').appendFileSync('.tmp/seed.log','fast:empty\\n')" | .tmp/manifest.json | [browser] |
`;

const PLAN = `---
schema_version: 1
feature: w
entry_point: src/server.mjs
---
## Requirements
| req | clause | source |
|---|---|---|
| REQ-1 | checkout creates an order | R1 |

## Cases
| case | req | kind | given | expect | check | runs | surface | seed |
|---|---|---|---|---|---|---|---|---|
| REQ-1.1 | REQ-1 | happy | valid cart | order created | test -f a.mjs | | | none |
| REQ-1.2 | REQ-1 | boundary | empty cart | rejected | test -f .tmp/warm-up && grep -q default .tmp/seed.log | round | browser | default |
| REQ-1.3 | REQ-1 | invalid | empty store | 404 | grep -q empty .tmp/seed.log | round | browser | empty |
| REQ-1.4 | REQ-1 | state | | | n/a: covered | | | |
| REQ-1.5 | REQ-1 | failure | | | n/a: covered | | | |

## Flows
| place | affordance | slice |
|---|---|---|
| n/a: api test | | |

## Slices
| slice | reqs | files | depends_on | entry_call_site |
|---|---|---|---|---|
| S1 | [REQ-1] | [a.mjs] | | src/server.mjs |

## Risks
| risk | answer | cut |
|---|---|---|
| none | looked | |
`;

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (c, m) => (c ? ok(m) : fail(m));

  section("verify-env — profile tables, run setup, run seed safety and tiered fast reset");
  const s = scratch("verify-env", { git: true });
  try {
    const cwd = s.dir;
    const K = (...a) => kernel(ROOT, [...a, "--cwd", cwd], { cwd });
    const Kenv = (env, ...a) => kernel(ROOT, [...a, "--cwd", cwd], { cwd, env: { ...process.env, ...env } });
    put(cwd, ".gitignore", ".shapeup/\n.tmp/\n");
    put(cwd, "a.mjs", "export const ok = true;\n");
    K("init", "run", "--slug", "w", "--intake-text", "Checkout flow");

    // Invalid surface table refuses run setup
    put(cwd, "shapeup/w/project-profile.md", "---\nschema_version: 1\narchetype: web-service\nentry_point: a.mjs\n---\n\n## Surfaces\n| surface |\n|---|\n| spaceship |\n");
    const badSetup = K("run", "setup", "--slug", "w");
    check(badSetup.status === 1 && /spaceship/.test(badSetup.out?.reason || ""), "run setup refuses an unknown surface in ## Surfaces");

    // Valid profile passes setup, runs default seed once, copies manifest and logs seed-log.jsonl
    put(cwd, "shapeup/w/project-profile.md", PROFILE);
    const goodSetup = K("run", "setup", "--slug", "w");
    check(goodSetup.status === 0 && goodSetup.out?.ok === true, "run setup succeeds with valid ## Surfaces and ## Seeds");
    check(existsSync(join(cwd, ".shapeup/w/seed-manifest.json")) && json(join(cwd, ".shapeup/w/seed-manifest.json")).users?.[0] === "alice", "run setup copies the baseline seed manifest into the run trace");
    const logLines = () => slurp(join(cwd, ".shapeup/w/seed-log.jsonl")).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
    check(logLines().length === 1 && logLines()[0].mode === "full" && logLines()[0].ok === true, "run setup records a full passing seed row in seed-log.jsonl");

    // Production env guard refuses run seed without executing
    const prod = Kenv({ NODE_ENV: "production" }, "run", "seed", "--slug", "w", "--profile", "default");
    check(prod.status === 1 && /production/.test(prod.out?.reason || ""), "run seed refuses to execute when NODE_ENV=production");
    const disabled = Kenv({ SHAPEUP_ALLOW_SEED: "0" }, "run", "seed", "--slug", "w", "--profile", "default");
    check(disabled.status === 1 && /production|SHAPEUP_ALLOW_SEED/.test(disabled.out?.reason || ""), "run seed refuses to execute when SHAPEUP_ALLOW_SEED=0");

    // Fast reset uses fast_command
    const fast = K("run", "seed", "--slug", "w", "--profile", "default", "--fast");
    check(fast.status === 0 && fast.out?.mode === "fast" && /fast:default/.test(slurp(join(cwd, ".tmp/seed.log"))), "run seed --fast executes fast_command and logs mode fast");
    check(K("run", "seed", "--slug", "w", "--profile", "nope").status === 1, "run seed refuses an undeclared seed profile");

    section("verify-env — run checks two-phase order (static first, then warm + grouped seed + slow)");
    put(cwd, "shapeup/w/plan.md", PLAN);
    check(K("plan", "check", "--slug", "w").status === 0, "plan with valid surface and seed columns passes plan check");
    K("verify", "slice", "shapeup/w/plan.md", "--slice", "S1", "--round", "1", "--attempt", "1");

    // Phase 1 red: lint-ok missing -> must NOT warm surface or run slow checks
    const redChecks = K("run", "checks", "--slug", "w", "--round", "1");
    check(redChecks.status === 1 && !existsSync(join(cwd, ".tmp/warm-up")) && redChecks.out?.not_run?.length === 2, "red whole-tree check stops before warming surface or running slow checks");

    // Phase 1 green -> warms surface, runs grouped seeds (full for new profile `empty`), runs slow checks over warm surface
    put(cwd, "lint-ok", "1\n");
    const greenChecks = K("run", "checks", "--slug", "w", "--round", "1");
    check(greenChecks.status === 0 && existsSync(join(cwd, ".tmp/warm-up")), "green whole-tree check warms the surface and passes slow checks over it");
    check(/full:empty/.test(slurp(join(cwd, ".tmp/seed.log"))) && !/fast:empty/.test(slurp(join(cwd, ".tmp/seed.log"))), "a second seed profile that never ran full runs its full command, not fast_command");

    // Second warm call on the same surface reuses the already-live surface
    const reuse = K("run", "warm", "--slug", "w", "--surface", "browser");
    check(reuse.status === 0 && reuse.out?.already === true, "run warm reuses an already-live surface without restarting");

    // Partial `--surface` warm preserves existing tracked surfaces in warm.json
    const partial = K("run", "warm", "--slug", "w", "--surface", "simulator");
    check(partial.status === 0 && json(join(cwd, ".shapeup/w/warm.json")).surfaces?.length === 2, "run warm --surface merges into warm.json instead of overwriting earlier live surfaces");

    section("verify-env — orders carry surfaces, seeds, app_url, serve_cmd and out_of_bounds");
    const evalDraft = K("order", "draft", "--slug", "w", "--step", "evaluate");
    const evalOrder = json(join(cwd, evalDraft.out.orders[0].order));
    check(evalOrder.payload.surfaces?.length === 2 && evalOrder.payload.seeds?.length === 2, "evaluate order carries declared surfaces and seeds");
    put(cwd, ".shapeup/w/results/evaluate-r1.json", { schema_version: 1, order_id: "w/evaluate-r1", worker: "spec-evaluator", status: "done", verdict: { overall: "PASS", criteria: ["REQ-1.1", "REQ-1.2", "REQ-1.3"].map((c) => ({ criterion: c, verdict: "PASS" })) } });
    const huntDraft = K("order", "draft", "--slug", "w", "--step", "hunt");
    const huntOrder = json(join(cwd, huntDraft.out.orders[0].order));
    check(huntOrder.payload.app_url === "http://localhost:3999" && /docker|node/.test(huntOrder.payload.serve_cmd || "") && huntOrder.payload.out_of_bounds?.length === 2 && huntOrder.payload.surfaces?.length === 2 && huntOrder.payload.seeds?.length === 2,
      "hunt order carries app_url, serve_cmd, surfaces, seeds and out_of_bounds");

    section("verify-env — verify hunt enforces charters, evidence files, magic bytes, sha256 and seed logs");
    // 0 charters refused even when order has no app_url/launch_cmd
    put(cwd, ".shapeup/w/orders/hunt.json", { payload: {} });
    put(cwd, ".shapeup/w/qa/hunt-report.md", "charters: 0/3\n");
    put(cwd, ".shapeup/w/results/hunt.json", { schema_version: 1, order_id: "w/hunt", worker: "qa-edge-hunter", status: "done", discoveries: [] });
    check(K("verify", "hunt", "--slug", "w").status === 1 && /0 charters/.test(K("verify", "hunt", "--slug", "w").out?.problems?.[0]?.detail || ""), "verify hunt refuses 0 charters even without app_url or launch_cmd");

    // Missing evidence refused
    put(cwd, ".shapeup/w/qa/hunt-report.md", "charters: 2/3\n");
    const baseFinding = { marker: "~", lens: "concurrency", line: "[QA-001] [REQ-1] double submit creates two orders", repro: "1. click confirm twice" };
    put(cwd, ".shapeup/w/results/hunt.json", { schema_version: 1, order_id: "w/hunt", worker: "qa-edge-hunter", status: "done", discoveries: [baseFinding] });
    check(K("verify", "hunt", "--slug", "w").status === 1 && K("verify", "hunt", "--slug", "w").out?.problems?.some((p) => p.rule === "missing-evidence"), "verify hunt refuses a finding with no evidence[]");

    // Fake text screenshot refused
    put(cwd, ".shapeup/w/qa/evidence/fake.png", "not actually an image\n");
    put(cwd, ".shapeup/w/results/hunt.json", { schema_version: 1, order_id: "w/hunt", worker: "qa-edge-hunter", status: "done", discoveries: [{ ...baseFinding, evidence: [{ path: ".shapeup/w/qa/evidence/fake.png", kind: "screenshot" }] }] });
    check(K("verify", "hunt", "--slug", "w").status === 1 && /PNG\/JPEG\/WebP/.test(JSON.stringify(K("verify", "hunt", "--slug", "w").out)), "verify hunt refuses a plain-text file masquerading as a screenshot");

    // Path outside qa/evidence/ refused
    put(cwd, ".shapeup/w/qa/escape.txt", "real looking trace output with enough chars\n");
    put(cwd, ".shapeup/w/results/hunt.json", { schema_version: 1, order_id: "w/hunt", worker: "qa-edge-hunter", status: "done", discoveries: [{ ...baseFinding, evidence: [{ path: ".shapeup/w/qa/escape.txt", kind: "http-trace" }] }] });
    check(K("verify", "hunt", "--slug", "w").status === 1 && /qa\/evidence/.test(JSON.stringify(K("verify", "hunt", "--slug", "w").out)), "verify hunt refuses evidence outside .shapeup/<slug>/qa/evidence/");

    // Symlink inside qa/evidence/ pointing outside is refused
    try {
      symlinkSync(join(cwd, ".shapeup/w/qa/escape.txt"), join(cwd, ".shapeup/w/qa/evidence/link.txt"));
      put(cwd, ".shapeup/w/results/hunt.json", { schema_version: 1, order_id: "w/hunt", worker: "qa-edge-hunter", status: "done", discoveries: [{ ...baseFinding, evidence: [{ path: ".shapeup/w/qa/evidence/link.txt", kind: "http-trace" }] }] });
      check(K("verify", "hunt", "--slug", "w").status === 1 && /symlink|outside/.test(JSON.stringify(K("verify", "hunt", "--slug", "w").out)), "verify hunt refuses symlink evidence escaping qa/evidence/");
    } catch { ok("symlink test skipped on unsupported filesystem"); }

    // Real PNG + http-trace + --stamp passes and stamps sha256
    writeFileSync(join(cwd, ".shapeup/w/qa/evidence/shot.png"), PNG_HEADER);
    put(cwd, ".shapeup/w/qa/evidence/trace.json", JSON.stringify({ requests: [{ status: 200, orderId: 1 }, { status: 200, orderId: 2 }] }));
    put(cwd, ".shapeup/w/results/hunt.json", {
      schema_version: 1, order_id: "w/hunt", worker: "qa-edge-hunter", status: "done",
      discoveries: [{ ...baseFinding, evidence: [{ path: ".shapeup/w/qa/evidence/shot.png", kind: "screenshot" }, { path: ".shapeup/w/qa/evidence/trace.json", kind: "http-trace" }] }],
    });
    const stamped = K("verify", "hunt", "--slug", "w", "--stamp");
    check(stamped.status === 0 && stamped.out?.ok === true && stamped.out?.stamped === 2, "verify hunt --stamp fills sha256 and passes on real PNG and http-trace evidence");

    // Tampering evidence after stamp fails sha256 verification
    put(cwd, ".shapeup/w/qa/evidence/trace.json", JSON.stringify({ requests: [{ status: 500 }] }));
    check(K("verify", "hunt", "--slug", "w").status === 1 && /sha256 mismatch/.test(JSON.stringify(K("verify", "hunt", "--slug", "w").out)), "tampering an evidence file after stamping fails sha256 verification");

    // Stale evidence predating run start is refused
    put(cwd, ".shapeup/w/qa/evidence/trace.json", JSON.stringify({ requests: [{ status: 200, orderId: 1 }, { status: 200, orderId: 2 }] }));
    utimesSync(join(cwd, ".shapeup/w/qa/evidence/trace.json"), new Date(2000, 0), new Date(2000, 0));
    check(K("verify", "hunt", "--slug", "w").status === 1 && /predates this run/.test(JSON.stringify(K("verify", "hunt", "--slug", "w").out)), "evidence file predating the run is refused");

    // Gate integration: GATE H fix-findings and GATE L4 ship enforce evidence on structured profiles
    put(cwd, ".shapeup/w/reports/hammer-census.json", { schema_version: 1, verdict: "ship-now", cut_list: [], ship_blocking: [], breaker: null, baseline: null });
    K("gate", "--resolve", "L3", "--auto", "--slug", "w", "--round", "1", "--verdict", "pass");
    K("gate", "--resolve", "QA", "--auto", "--slug", "w", "--round", "1");
    put(cwd, ".shapeup/w/results/hunt.json", { schema_version: 1, order_id: "w/hunt", worker: "qa-edge-hunter", status: "done", discoveries: [baseFinding] });
    check(K("gate", "--resolve", "H", "--answer", "fix-findings", "--by", "agent:gate-agent", "--slug", "w", "--round", "1").out?.refused === "fix-findings", "GATE H refuses fix-findings over a finding without evidence on a structured profile");
    check(K("gate", "--resolve", "L4", "--answer", "ship", "--by", "agent:gate-agent", "--slug", "w", "--round", "1").out?.refused === "ship", "GATE L4 refuses ship over a finding without evidence on a structured profile");

    // With fresh valid stamped evidence, both GATE H and GATE L4 accept
    put(cwd, ".shapeup/w/qa/evidence/trace.json", JSON.stringify({ requests: [{ status: 200, orderId: 1 }, { status: 200, orderId: 2 }] }));
    put(cwd, ".shapeup/w/results/hunt.json", {
      schema_version: 1, order_id: "w/hunt", worker: "qa-edge-hunter", status: "done",
      discoveries: [{ ...baseFinding, evidence: [{ path: ".shapeup/w/qa/evidence/shot.png", kind: "screenshot" }, { path: ".shapeup/w/qa/evidence/trace.json", kind: "http-trace" }] }],
    });
    check(K("verify", "hunt", "--slug", "w", "--stamp").status === 0, "fresh evidence passes verify hunt --stamp");
    check(K("gate", "--resolve", "L4", "--answer", "ship", "--by", "agent:gate-agent", "--slug", "w", "--round", "1").status === 0, "GATE L4 accepts ship once evidence and seed logs are verified");

    section("verify-env — order close automatically stops warmed surfaces");
    const closed = K("order", "close", "--slug", "w", "--status", "aborted", "--cause", "test teardown");
    check(closed.status === 0 && existsSync(join(cwd, ".tmp/stopped")) && !existsSync(join(cwd, ".shapeup/w/warm.json")), "order close runs the surface's explicit stop command and removes warm.json");
  } finally {
    s.done();
  }

  section("verify-env — review regressions (legacy profile, shared start merge, manifest guard, slowChecks)");
  const r = scratch("verify-env-reg", { git: true });
  try {
    const cwd = r.dir;
    const K = (...a) => kernel(ROOT, [...a, "--cwd", cwd], { cwd });
    put(cwd, ".gitignore", ".shapeup/\n.tmp/\n");
    K("init", "run", "--slug", "w", "--intake-text", "Legacy profile");
    put(cwd, "shapeup/w/project-profile.md", "---\nschema_version: 1\narchetype: library\nentry_point: a.mjs\n---\n");
    put(cwd, ".shapeup/w/qa/hunt-report.md", "charters: 1/1\n");
    put(cwd, ".shapeup/w/results/hunt.json", { schema_version: 1, order_id: "w/hunt", worker: "qa-edge-hunter", status: "done", discoveries: [{ marker: "~", line: "[QA-001] [REQ-1] legacy finding", repro: "1. run" }] });
    check(K("verify", "hunt", "--slug", "w").status === 0, "verify hunt matches gates on legacy profiles (evidence not required without --strict)");
    check(K("verify", "hunt", "--slug", "w", "--strict").status === 1, "verify hunt --strict enforces evidence even on legacy profiles");

    // Seed manifest outside project root is refused
    put(cwd, "shapeup/w/project-profile.md", "---\nschema_version: 1\narchetype: web-service\nentry_point: a.mjs\n---\n\n## Seeds\n| profile | command | manifest |\n|---|---|---|\n| bad | true | ../outside.json |\n");
    check(K("run", "seed", "--slug", "w", "--profile", "bad").status === 1, "run seed refuses a manifest path resolving outside the project root");

    // Missing declared manifest fails seed and removes any stale copy
    put(cwd, ".shapeup/w/seed-manifest.json", JSON.stringify({ stale: true }));
    put(cwd, "shapeup/w/project-profile.md", "---\nschema_version: 1\narchetype: web-service\nentry_point: a.mjs\n---\n\n## Seeds\n| profile | command | manifest |\n|---|---|---|\n| missing | true | .tmp/does-not-exist.json |\n");
    check(K("run", "seed", "--slug", "w", "--profile", "missing").status === 1 && !existsSync(join(cwd, ".shapeup/w/seed-manifest.json")), "run seed fails when a declared manifest is missing and removes any stale manifest");

    // slowChecks ignores n/a seed and deduplicates by (cmd, surface, seed)
    const { parsePlan, slowChecks } = await import(join(ROOT, "kernel/shapeup/plan.mjs"));
    const sc = slowChecks(parsePlan("## Cases\n| case | req | kind | check | runs | surface | seed |\n|---|---|---|---|---|---|---|\n| REQ-1.1 | REQ-1 | happy | cmd1 | round | browser | default |\n| REQ-1.2 | REQ-1 | state | cmd1 | round | browser | empty |\n| REQ-1.3 | REQ-1 | boundary | cmd2 | round | browser | n/a: pure |\n## Slices\n| slice | reqs | files |\n|---|---|---|\n| S1 | [REQ-1] | [a.mjs] |\n"));
    check(sc.length === 3 && !sc.find((x) => x.cmd === "cmd2")?.seed, "slowChecks deduplicates by (cmd, surface, seed) and ignores n/a seed values");
  } finally {
    r.done();
  }
}
