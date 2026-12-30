// The Gemini CLI reader of the host seam, hooks manifest, session-start hook, model floor and
// end-to-end enforcement (using documented Gemini CLI payload shapes — not yet recorded from a live session).
import { join } from "node:path";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { hostFrom, withoutHost, hostMismatch, effectiveHost, normalizePayload, denyPayload, allowPayload, sessionStartPayload } from "../../kernel/core/host.mjs";
import { floorProblems } from "../../kernel/shapeup/floor.mjs";
import { resolveModels } from "../../kernel/init/run.mjs";

export async function run(ctx) {
  const { ROOT, ok, fail, section, readJSON } = ctx;
  const check = (cond, msg) => (cond ? ok(msg) : fail(msg));

  section("gemini adapter — host seam & model floor");
  check(hostFrom(["--host", "gemini"]) === "gemini" && hostFrom(["--host=gemini"]) === "gemini", "hostFrom reads --host gemini");
  check(withoutHost(["a", "--host", "gemini", "b"]).join(",") === "a,b", "withoutHost strips --host gemini");
  check(hostMismatch({ tool_name: "run_shell_command" }, "claude")?.includes("gemini"), "Gemini-only tool is a mismatch under --host claude");
  check(effectiveHost({ tool_name: "write_file" }, "claude") === "gemini", "effectiveHost detects Gemini write_file even under --host claude");
  check(denyPayload("BeforeTool", "nope", "gemini").decision === "deny" && denyPayload("BeforeTool", "nope", "gemini").reason === "nope", "denyPayload emits top-level decision:deny for Gemini");
  check(allowPayload("gemini")?.decision === "allow" && allowPayload("claude") === null && allowPayload("codex") === null, "allowPayload emits decision:allow only for Gemini");
  check(sessionStartPayload("hi", "gemini").decision === "allow" && sessionStartPayload("hi", "gemini").hookSpecificOutput?.additionalContext === "hi", "sessionStartPayload wraps additionalContext with decision:allow for Gemini");

  const fp = (m, o) => floorProblems({ exec: m, eval: m }, o).length;
  check(fp("gemini-2.5-pro") === 0 && fp("gemini-2.5-flash") === 0 && fp("gemini-3-pro") === 0 && fp("gemini-3.1-pro") === 0, "ranked Gemini pro/flash models pass the floor");
  check(fp("gemini-2.5-flash-lite") > 0 && fp("gemini-nano") > 0, "cheap Gemini tiers (flash-lite, nano) are refused");
  check(fp("gemini-2.5-flash-lite", { acceptUnranked: true }) > 0, "acceptUnranked never waives a denylisted Gemini tier");
  check(resolveModels({ host: "gemini" }, {}).exec === "inherit", "default model for --host gemini is inherit");

  section("gemini adapter — payload normalization");
  check(normalizePayload({ tool_name: "run_shell_command", tool_input: { command: "ls" } }, "gemini").tool_name === "Bash", "run_shell_command normalizes to Bash");
  const nw = normalizePayload({ tool_name: "write_file", tool_input: { file_path: "a.txt", content: "hi" } }, "gemini");
  check(nw.tool_name === "Write" && nw.tool_input.file_path === "a.txt" && nw.tool_input.content === "hi", "write_file normalizes to Write");
  const ne = normalizePayload({ tool_name: "replace", tool_input: { file_path: "a.txt", old_string: "a", new_string: "b" } }, "gemini");
  check(ne.tool_name === "Edit" && ne.tool_input.new_string === "b", "replace normalizes to Edit");
  const nr = normalizePayload({ tool_name: "read_file", tool_input: { path: ".env" } }, "gemini");
  check(nr.tool_name === "Read" && nr.tool_input.file_path === ".env", "read_file normalizes to Read");
  const na = normalizePayload({ tool_name: "delegate_to_agent", tool_input: { agent_name: "task-executor", query: "--order o.json" } }, "gemini");
  check(na.tool_name === "Agent" && na.tool_input.subagent_type === "task-executor" && na.tool_input.prompt === "--order o.json", "delegate_to_agent normalizes to Agent");

  section("gemini hooks manifest & session-start");
  const gh = readJSON(join(ROOT, "hooks/gemini-hooks.json")).hooks;
  const cmds = Object.values(gh).flat().flatMap((g) => g.hooks.map((h) => h.command));
  check(cmds.length >= 5, `hooks/gemini-hooks.json registers ${cmds.length} commands`);
  for (const c of cmds) {
    const rel = c.match(/\$\{extensionPath\}\/(\S+?\.mjs)/)?.[1];
    check(rel && existsSync(join(ROOT, rel)) && /--host gemini/.test(c) && !c.includes("CLAUDE_PLUGIN_ROOT"), `${rel ?? c}: uses \${extensionPath}, exists, and passes --host gemini`);
  }
  const ss = spawnSync("node", [join(ROOT, "hooks/gemini-session-start.mjs"), "--host", "gemini"], { input: "{}", encoding: "utf8" });
  const ssOut = JSON.parse(ss.stdout);
  check(ss.status === 0 && ssOut.decision === "allow" && ssOut.hookSpecificOutput?.additionalContext?.includes(ROOT), "gemini-session-start emits context with plugin root and decision:allow");

  section("gemini adapter — hooks end to end");
  const proj = mkdtempSync(join(tmpdir(), "struct-gemini-"));
  mkdirSync(join(proj, ".git"));
  const ledgerDir = mkdtempSync(join(tmpdir(), "struct-gemini-l-"));
  const env = { ...process.env, SHAPEUP_DECISIONS_PATH: join(ledgerDir, "d.jsonl") };
  const fire = (args, payload) => {
    const r = spawnSync("node", [join(ROOT, args[0]), ...args.slice(1)], {
      cwd: proj, input: JSON.stringify({ ...payload, cwd: proj }), encoding: "utf8", env,
    });
    let out = null; try { out = JSON.parse(r.stdout); } catch { /* empty */ }
    return { status: r.status, out };
  };
  try {
    // sandbox-guard
    const leak = fire(["hooks/sandbox-guard.mjs", "--host", "gemini"], {
      hook_event_name: "BeforeTool", tool_name: "write_file",
      tool_input: { file_path: "shapeup/feat/notes.md", content: "see .shapeup/feat/board.json" },
    });
    check(leak.out?.decision === "deny" && /TIER-DIRECTION/.test(leak.out.reason), "sandbox-guard denies Gemini write_file leaking run-trace path");
    const leakRep = fire(["hooks/sandbox-guard.mjs", "--host", "gemini"], {
      hook_event_name: "BeforeTool", tool_name: "replace",
      tool_input: { file_path: "shapeup/feat/notes.md", old_string: "x", new_string: "TASK-001" },
    });
    check(leakRep.out?.decision === "deny", "sandbox-guard denies Gemini replace leaking TASK- id");
    const clean = fire(["hooks/sandbox-guard.mjs", "--host", "gemini"], {
      hook_event_name: "BeforeTool", tool_name: "write_file",
      tool_input: { file_path: "src/a.js", content: "export const x = 1;" },
    });
    check(clean.out?.decision === "allow", "sandbox-guard emits decision:allow for clean Gemini write_file");

    // safety-spine
    const rm = fire(["hooks/safety-spine.mjs", "--host", "gemini"], {
      hook_event_name: "BeforeTool", tool_name: "run_shell_command", tool_input: { command: "rm -rf /" },
    });
    check(rm.out?.decision === "deny", "safety-spine denies destructive Gemini run_shell_command");
    const secRead = fire(["hooks/safety-spine.mjs", "--host", "gemini"], {
      hook_event_name: "BeforeTool", tool_name: "read_file", tool_input: { file_path: ".env" },
    });
    check(secRead.out?.decision === "deny", "safety-spine denies Gemini read_file on .env");
    const okShell = fire(["hooks/safety-spine.mjs", "--host", "gemini"], {
      hook_event_name: "BeforeTool", tool_name: "run_shell_command", tool_input: { command: "ls" },
    });
    check(okShell.out?.decision === "allow", "safety-spine emits decision:allow for safe Gemini shell call");

    // envelope gate & dispatch receipt & fence-canary
    const K = (args) => spawnSync("node", [join(ROOT, "kernel/harness.mjs"), ...args], { cwd: proj, encoding: "utf8", env });
    check(K(["init", "run", "--cwd", proj, "--slug", "demo", "--intake-text", "hello", "--host", "gemini"]).status === 0, "init run opens under --host gemini");
    const canary = JSON.parse(K(["verify", "fence-canary", "--slug", "demo", "--cwd", proj, "--path"]).stdout);
    const cg = fire(["hooks/sandbox-guard.mjs", "--host", "gemini"], {
      hook_event_name: "BeforeTool", tool_name: "write_file", tool_input: { file_path: canary.rel, content: canary.text },
    });
    check(cg.out?.decision === "deny" && K(["verify", "fence-canary", "--slug", "demo", "--cwd", proj]).status === 0, "fence-canary passes after Gemini write_file denial");

    const orderPath = join(proj, ".shapeup/demo/orders/exec-1.json");
    const badPath = join(proj, ".shapeup/demo/orders/bad.json");
    mkdirSync(join(proj, ".shapeup/demo/orders"), { recursive: true });
    const order = { schema_version: 1, order_id: "demo/exec-1", run_id: "demo-20261230T100000Z-0123abcd", worker: "task-executor", mode: "orchestrated", operation: "execute", payload: { feature: "demo" } };
    writeFileSync(orderPath, JSON.stringify(order));
    writeFileSync(badPath, JSON.stringify({ ...order, mode: "freestyle" }));
    K(["order", "open", "--slug", "demo", "--order", orderPath]);

    const envGate = ["kernel/harness.mjs", "verify", "envelope", "--host", "gemini"];
    check(fire(envGate, { hook_event_name: "BeforeTool", tool_name: "delegate_to_agent", tool_input: { agent_name: "task-executor", query: `--order "${orderPath}"` } }).out?.decision === "allow", "envelope gate allows valid delegate_to_agent order");
    check(fire(envGate, { hook_event_name: "BeforeTool", tool_name: "delegate_to_agent", tool_input: { agent_name: "task-executor", query: `--order "${badPath}"` } }).out?.decision === "deny", "envelope gate denies malformed delegate_to_agent order");
    check(fire(envGate, { hook_event_name: "BeforeTool", tool_name: "task-executor", tool_input: { query: "no order here" } }).out?.decision === "deny", "envelope gate denies bare Gemini worker tool without --order");

    const rec = fire(["hooks/dispatch-receipt.mjs", "--host", "gemini"], {
      hook_event_name: "AfterTool", tool_name: "delegate_to_agent",
      tool_input: { agent_name: "task-executor", query: `--order "${orderPath}"`, model: "gemini-2.5-pro" },
      tool_response: { agent_id: "g_1", resolvedModel: "gemini-2.5-pro" },
    });
    const ledger = join(proj, ".shapeup/demo/receipts/dispatch.jsonl");
    const rows = existsSync(ledger) ? readFileSync(ledger, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
    check(rec.out?.decision === "allow" && rows.length === 1 && rows[0].attestation === "host-dispatch" && rows[0].order_id === "demo/exec-1" && rows[0].usage?.model === "gemini-2.5-pro", "dispatch-receipt records Gemini host-dispatch row and emits decision:allow");
  } finally {
    rmSync(proj, { recursive: true, force: true });
    rmSync(ledgerDir, { recursive: true, force: true });
  }
}
