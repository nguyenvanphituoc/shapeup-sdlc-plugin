// Antigravity (`agy`) host adapter: payload normalization, JSON decision shapes,
// root `hooks.json` structure, SessionStart helper, and model floor ranking.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import {
  HOSTS,
  hostFrom,
  effectiveHost,
  denyPayload,
  allowPayload,
  sessionStartPayload,
  normalizePayload,
} from "../../kernel/core/host.mjs";
import { floorProblems } from "../../kernel/shapeup/floor.mjs";
import { DEFAULT_MODEL_BY_HOST } from "../../kernel/init/run.mjs";
import { contextFor } from "../../hooks/antigravity-session-start.mjs";

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (cond, msg) => (cond ? ok(msg) : fail(msg));

  section("antigravity adapter — host seam & payloads");
  check(HOSTS.includes("antigravity") && !HOSTS.includes("gemini"), "HOSTS includes antigravity and excludes legacy gemini");
  check(hostFrom(["--host", "antigravity"]) === "antigravity", "hostFrom reads --host antigravity");
  check(hostFrom(["--host=antigravity"]) === "antigravity", "hostFrom reads --host=antigravity");
  check(hostFrom(["--host", "gemini"]) === "claude", "legacy --host gemini falls back to default host");
  check(DEFAULT_MODEL_BY_HOST.antigravity === "inherit", "DEFAULT_MODEL_BY_HOST.antigravity is inherit");

  const shellCall = normalizePayload(
    { cwd: "/tmp/p", toolCall: { name: "run_command", args: { CommandLine: "echo hi" } } },
    "antigravity",
  );
  check(
    effectiveHost({ toolCall: { name: "run_command" } }, "claude") === "antigravity",
    "effectiveHost identifies Antigravity toolCall.name",
  );
  check(
    shellCall.tool_name === "Bash" && shellCall.tool_input.command === "echo hi" && shellCall.host_tool === "run_command",
    "run_command normalizes to canonical Bash payload",
  );

  const writeCall = normalizePayload(
    { toolCall: { name: "write_file", args: { Path: "/tmp/p/a.js", Content: "x" } } },
    "antigravity",
  );
  check(
    writeCall.tool_name === "Write" && writeCall.tool_input.file_path === "/tmp/p/a.js" && writeCall.tool_input.content === "x",
    "write_file normalizes to canonical Write payload",
  );

  const editCall = normalizePayload(
    { toolCall: { name: "edit_file", args: { Path: "/tmp/p/a.js", Target: "a", Replacement: "b" } } },
    "antigravity",
  );
  check(
    editCall.tool_name === "Edit" && editCall.tool_input.file_path === "/tmp/p/a.js" && editCall.tool_input.new_string === "b",
    "edit_file normalizes to canonical Edit payload",
  );

  const multiEditCall = normalizePayload(
    { toolCall: { name: "edit_file", args: { Path: "/tmp/p/a.js", Edits: [{ Target: "a", Replacement: "b" }] } } },
    "antigravity",
  );
  check(
    multiEditCall.tool_name === "MultiEdit" && multiEditCall.tool_input.edits.length === 1 && multiEditCall.tool_input.edits[0].new_string === "b",
    "edit_file with Edits array normalizes to canonical MultiEdit payload",
  );

  const subagentCall = normalizePayload(
    { toolCall: { name: "invoke_subagent", args: { TypeName: "task-executor", Prompt: '--order "o.json"', Model: "inherit" } } },
    "antigravity",
  );
  check(
    subagentCall.tool_name === "Agent" && subagentCall.tool_input.subagent_type === "task-executor" && subagentCall.tool_input.prompt.includes("--order"),
    "invoke_subagent normalizes to canonical Agent payload",
  );

  const deny = denyPayload("PreToolUse", "blocked", "antigravity");
  check(deny.decision === "deny" && deny.reason === "blocked" && deny.systemMessage === "blocked", "denyPayload emits top-level decision=deny for antigravity");
  check(allowPayload("antigravity")?.decision === "allow", "allowPayload emits top-level decision=allow for antigravity");
  const ss = sessionStartPayload("hi", "antigravity");
  check(ss.decision === "allow" && ss.hookSpecificOutput?.additionalContext === "hi", "sessionStartPayload emits decision=allow with additionalContext");
  check(contextFor("/abs/root").includes("--host antigravity"), "antigravity-session-start context names --host antigravity");

  section("antigravity adapter — root hooks.json & model floor");
  const rootHooks = JSON.parse(readFileSync(join(ROOT, "hooks.json"), "utf8"));
  const grp = rootHooks["shapeup-sdlc"];
  check(grp && grp.enabled === true, "root hooks.json defines enabled shapeup-sdlc group");
  check(Array.isArray(grp?.SessionStart) && grp.SessionStart[0]?.type === "command", "SessionStart uses flat command entry");
  check(Array.isArray(grp?.PreToolUse) && grp.PreToolUse.every((e) => Array.isArray(e.hooks) && e.hooks.length > 0), "PreToolUse entries nest handlers under hooks[]");
  check(Array.isArray(grp?.PostToolUse) && grp.PostToolUse.every((e) => Array.isArray(e.hooks) && e.hooks.length > 0), "PostToolUse entries nest handlers under hooks[]");

  check(floorProblems({ exec: "gemini-4-neon-high", eval: "gemini-4-carbon-medium" }).length === 0, "floor accepts Antigravity Gemini 4 Neon/Carbon models");
  check(floorProblems({ exec: "gemini-helium-medium", eval: "gemini-pro-orchestrator-neon" }).length === 0, "floor accepts Antigravity Helium and Orchestrator models");
  check(floorProblems({ exec: "gemini-2.5-pro", eval: "gemini-2.5-pro" }).length > 0, "floor rejects legacy gemini-2.5-pro when unranked");

  const safetyRun = spawnSync("node", [join(ROOT, "hooks/safety-spine.mjs"), "--host", "antigravity"], {
    input: JSON.stringify({ cwd: ROOT, toolCall: { name: "run_command", args: { CommandLine: "rm -rf /" } } }),
    encoding: "utf8",
  });
  const safetyOut = JSON.parse(safetyRun.stdout || "{}");
  check(safetyRun.status === 0 && safetyOut.decision === "deny", "safety-spine denies destructive Antigravity run_command with JSON decision");
}
