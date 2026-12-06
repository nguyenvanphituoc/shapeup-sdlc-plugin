// The Codex reader of the host seam, replayed against the fixtures in tests/fixtures/codex/. Those are
// documented shapes, not recordings (see the README beside them): this pins what the adapter does with
// them, and says nothing about what a live Codex session sends.
import { join } from "node:path";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { parsePatch, normalizePayload } from "../../kernel/core/host.mjs";

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (cond, msg) => (cond ? ok(msg) : fail(msg));
  const fx = (n) => JSON.parse(readFileSync(join(ROOT, "tests/fixtures/codex", n), "utf8"));

  section("codex adapter — the patch reader");
  const multi = parsePatch(fx("apply-patch-multi.json").tool_input.command);
  check(multi.map((f) => `${f.op}:${f.path}`).join(",") === "update:src/a.js,add:shapeup/feat/ok.md,delete:src/b.js,update:src/c.js,move:shapeup/feat/moved.md",
    "a patch touching several files yields every file, including the delete and the move destination");
  check(multi[0].content === "new" && multi[1].content === "clean line", "only the added lines are content");
  const nb = normalizePayload({ tool_name: "Bash", tool_input: { command: ["bash", "-lc", "ls"] } }, "codex");
  check(nb.tool_name === "Bash" && nb.tool_input.command === "ls", "a Codex Bash call with an argv command is judged as its script");
  const n = normalizePayload(fx("shell-rm.json"), "codex");
  check(n.tool_name === "Bash" && n.tool_input.command === "rm -rf /", "a Codex shell call becomes a Bash call, an argv `bash -lc <script>` judged as the script");
  check(normalizePayload({ tool_name: "Write", tool_input: {} }, "claude").tool_name === "Write", "a Claude payload is returned untouched");

  section("attestation — a worker's own report is labelled as such");
  const att = mkdtempSync(join(tmpdir(), "struct-attest-"));
  try {
    mkdirSync(join(att, ".shapeup/w/orders"), { recursive: true });
    writeFileSync(join(att, ".shapeup/w/orders/o.json"), JSON.stringify({ order_id: "w/o", run_id: "r1", worker: "task-executor" }));
    const a = spawnSync("node", [join(ROOT, "kernel/harness.mjs"), "attest", "skill", "task-executor", "--order", ".shapeup/w/orders/o.json", "--cwd", att], { encoding: "utf8" });
    const rows = existsSync(join(att, ".shapeup/w/receipts/dispatch.jsonl")) ? readFileSync(join(att, ".shapeup/w/receipts/dispatch.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
    check(a.status === 0 && rows.length === 1 && rows[0].attestation === "worker-reported" && rows[0].attested_by === "worker" && rows[0].skill_invoked === "task-executor" && rows[0].usage === null,
      "attest records one row naming the skill, labelled worker-reported, claiming no host measurement");
    check(spawnSync("node", [join(ROOT, "kernel/harness.mjs"), "attest", "skill", "x", "--order", "nope.json", "--cwd", att], { encoding: "utf8" }).status === 2, "an unreadable order is a usage error, not a row");
  } finally { rmSync(att, { recursive: true, force: true }); }

  section("codex adapter — the hooks, end to end");
  const proj = mkdtempSync(join(tmpdir(), "struct-codex-"));
  mkdirSync(join(proj, ".git"));
  const fire = (script, payload) => {
    const dir = mkdtempSync(join(tmpdir(), "struct-codex-l-"));
    const ledger = join(dir, "d.jsonl");
    const r = spawnSync("node", [join(ROOT, script), "--host", "codex"], {
      cwd: proj, input: JSON.stringify({ ...payload, cwd: proj }), encoding: "utf8", env: { ...process.env, SHAPEUP_DECISIONS_PATH: ledger },
    });
    const rows = existsSync(ledger) ? readFileSync(ledger, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
    rmSync(dir, { recursive: true, force: true });
    let out = null; try { out = JSON.parse(r.stdout); } catch { /* empty */ }
    return { out, rows };
  };
  try {
    const leak = fire("hooks/sandbox-guard.mjs", fx("apply-patch-leak.json"));
    check(leak.out?.hookSpecificOutput?.permissionDecision === "deny" && /TIER-DIRECTION/.test(leak.out.hookSpecificOutput.permissionDecisionReason) && leak.rows[0]?.rule === "tier-direction",
      "an apply_patch that writes a run-trace path or a task id into the committed tier is denied, by name");
    const clean = fire("hooks/sandbox-guard.mjs", fx("apply-patch-multi.json"));
    check(clean.out === null && clean.rows[0]?.verdict === "allow", "a clean patch is allowed (no run in flight, nothing to fence) and the decision is recorded");
    const rm = fire("hooks/safety-spine.mjs", fx("shell-rm.json"));
    check(rm.out?.hookSpecificOutput?.permissionDecision === "deny", "the safety spine denies a destructive Codex shell command");
    const bash = fire("hooks/safety-spine.mjs", fx("bash-rm.json"));
    check(bash.out?.hookSpecificOutput?.permissionDecision === "deny", "the safety spine denies a destructive command Codex reports as Bash (its documented shell name)");
    const env = fire("hooks/safety-spine.mjs", { tool_name: "Bash", tool_input: { command: ["bash", "-lc", "cat .env"] } });
    check(env.out?.hookSpecificOutput?.permissionDecision === "deny" && /secret/.test(env.out.hookSpecificOutput.permissionDecisionReason), "a secret file read through the Codex shell is denied (Codex has no Read tool: reads go through the shell)");
    const ms = fire("hooks/sandbox-guard.mjs", { tool_name: "MultiEdit", tool_input: { edits: [{ file_path: join(proj, "shapeup/f/a.md"), new_string: "see TASK-001" }] } });
    check(ms.out?.hookSpecificOutput?.permissionDecision === "deny", "a Claude-only payload under --host codex is judged as Claude's, not waved through");
  } finally { rmSync(proj, { recursive: true, force: true }); }
}
