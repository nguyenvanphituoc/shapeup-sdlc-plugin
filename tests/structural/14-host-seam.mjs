// The host seam, executed: the hooks answer exactly as they did before the seam existed when they
// are handed a Claude Code payload, and a payload from another harness leaves a ledger row instead
// of silently switching the guard off.
//
// The "before" copy is the tree at the last commit that predates the seam, exported with `git
// archive`; when that history is not present (a shallow or packed copy) the parity half is skipped
// on the record rather than passed.
import { join } from "node:path";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { floorProblems } from "../../kernel/shapeup/floor.mjs";
import { resolveModels } from "../../kernel/init/run.mjs";
import { hostFrom, withoutHost, hostMismatch, effectiveHost, denyPayload } from "../../kernel/core/host.mjs";

const BEFORE = "70e1818";

function fireWith(root, script, args, payload, cwd) {
  const dir = mkdtempSync(join(tmpdir(), "struct-host-"));
  const ledger = join(dir, "decisions.jsonl");
  const r = spawnSync("node", [join(root, script), ...args], {
    cwd, input: JSON.stringify(payload), encoding: "utf8",
    env: { ...process.env, SHAPEUP_DECISIONS_PATH: ledger },
  });
  const rows = existsSync(ledger) ? readFileSync(ledger, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  rmSync(dir, { recursive: true, force: true });
  return { status: r.status, stdout: r.stdout, rows };
}
const strip = (rows) => rows.map(({ ts, at, time, timestamp, pid, ...rest }) => rest);

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (cond, msg) => (cond ? ok(msg) : fail(msg));

  section("host seam — the pure functions");
  check(hostFrom([]) === "claude" && hostFrom(["--host", "codex"]) === "codex" && hostFrom(["--host=codex"]) === "codex", "the host is read from --host, defaulting to claude");
  check(hostFrom(["--host", "nonsense"]) === "claude", "an unknown host name falls back to the default rather than inventing one");
  check(withoutHost(["a", "--host", "claude", "b", "--host=codex"]).join(",") === "a,b", "--host is removed before a subcommand parses its own arguments");
  check(hostMismatch({ tool_name: "apply_patch" }, "claude")?.includes("codex") && hostMismatch({ tool_name: "Write" }, "claude") === null, "a payload naming another host's tool is a mismatch; the host's own tools are not");
  check(["Bash", "Edit", "Write", "Agent"].every((t) => hostMismatch({ tool_name: t }, "codex") === null && hostMismatch({ tool_name: t }, "claude") === null), "the names both hosts send (Codex reports its shell as Bash) are no mismatch under either");
  check(effectiveHost({ tool_name: "apply_patch" }, "claude") === "codex" && effectiveHost({ tool_name: "MultiEdit" }, "codex") === "claude" && effectiveHost({ tool_name: "Bash" }, "codex") === "codex", "a payload is judged as the host that owns its tool");
  check(denyPayload("PreToolUse", "why").hookSpecificOutput.permissionDecision === "deny", "the deny answer is the permissionDecision shape");

  section("model floor — ranked per family, not just denylisted");
  const fp = (m, o) => floorProblems({ exec: m, eval: m }, o).length;
  check(fp("sonnet") === 0 && fp("claude-opus-4-1") === 0 && fp("claude-sonnet-5-5") === 0 && fp("fable") === 0, "a Claude id keeps today's behaviour");
  check(fp("claude-haiku-4-5") > 0 && fp("gpt-5-mini") > 0 && fp("deepseek-lite") > 0, "a cheap tier is refused whatever the family");
  check(fp("deepseek-v4-pro") === 0 && fp("gpt-5") === 0 && fp("gpt-5.5") === 0 && fp("gpt-6.2-sol") === 0 && fp("gpt-5.6-terra") === 0, "a ranked model of another family passes, the current Codex catalog's names included");
  check(fp("gpt-6-mini") > 0 && fp("gpt-50x") > 0, "a cheap tier of a ranked family is still refused, and a lookalike id is not ranked");
  check(fp("deepseek-flash") > 0 && fp("totally-new-model") > 0, "an id outside every ranked family is refused");
  check(fp("deepseek-flash", { acceptUnranked: true }) === 0 && fp("gpt-5-mini", { acceptUnranked: true }) > 0, "naming unranked ids at launch passes them but never a denylisted tier");
  check(fp("totally-new-model", { acceptUnranked: true }) === 0, "…and an unknown id passes once accepted");
  check(resolveModels({ host: "codex" }, {}).exec === "inherit" && resolveModels({}, {}).exec === "sonnet", "the default model follows the host");

  section("host seam — a payload from another harness is judged, not waved through");
  const proj = mkdtempSync(join(tmpdir(), "struct-host-proj-"));
  mkdirSync(join(proj, ".git"));
  try {
    // A host that reads both plugin manifests can load the Claude hooks file on Codex: the guard must still bite.
    const leakPatch = { tool_name: "apply_patch", tool_input: { command: "*** Begin Patch\n*** Add File: shapeup/feat/notes.md\n+see .shapeup/feat/board.json\n*** End Patch" }, cwd: proj };
    const g = fireWith(ROOT, "hooks/sandbox-guard.mjs", ["--host", "claude"], leakPatch, proj);
    check(/"permissionDecision":"deny"/.test(g.stdout) && g.rows.some((x) => x.verdict === "deny"), "hooks/sandbox-guard.mjs wired for Claude still denies a Codex apply_patch that leaks a run-trace path");
    const s = fireWith(ROOT, "hooks/safety-spine.mjs", ["--host", "claude"], { tool_name: "shell", tool_input: { command: ["bash", "-lc", "rm -rf /"] }, cwd: proj }, proj);
    check(/"permissionDecision":"deny"/.test(s.stdout), "hooks/safety-spine.mjs wired for Claude still denies a destructive Codex shell call");
    const r = fireWith(ROOT, "hooks/dispatch-receipt.mjs", ["--host", "claude"], { tool_name: "spawn_agent", tool_input: {}, cwd: proj }, proj);
    check(r.rows.some((x) => x.rule === "no-order"), "dispatch-receipt wired for Claude reads a Codex spawn_agent as a Codex dispatch (here: one with no order)");

    section("host seam — Claude payloads answer exactly as before");
    const old = mkdtempSync(join(tmpdir(), "struct-host-old-"));
    const tar = spawnSync("sh", ["-c", `git -C "${ROOT}" archive ${BEFORE} | tar -x -C "${old}"`]);
    if (tar.status !== 0 || !existsSync(join(old, "hooks/sandbox-guard.mjs"))) {
      ok(`parity with ${BEFORE} skipped: that commit is not in this checkout's history`);
    } else {
      const cases = [
        ["hooks/sandbox-guard.mjs", { tool_name: "Write", tool_input: { file_path: join(proj, "shapeup/f/spec.md"), content: "see .shapeup/f/board.json and TASK-001" }, cwd: proj }],
        ["hooks/sandbox-guard.mjs", { tool_name: "Write", tool_input: { file_path: join(proj, "src/a.js"), content: "x" }, cwd: proj }],
        ["hooks/sandbox-guard.mjs", { tool_name: "Read", tool_input: { file_path: "a" }, cwd: proj }],
        ["hooks/safety-spine.mjs", { tool_name: "Bash", tool_input: { command: "rm -rf /" }, cwd: proj }],
        ["hooks/safety-spine.mjs", { tool_name: "Bash", tool_input: { command: "ls" }, cwd: proj }],
        ["hooks/dispatch-receipt.mjs", { tool_name: "Bash", tool_input: {}, cwd: proj }],
        ["hooks/dispatch-receipt.mjs", { tool_name: "Agent", tool_input: { subagent_type: "x" }, tool_response: { status: "completed" }, cwd: proj }],
      ];
      for (const [script, payload] of cases) {
        const a = fireWith(old, script, [], payload, proj);
        const b = fireWith(ROOT, script, ["--host", "claude"], payload, proj);
        const same = a.status === b.status && a.stdout === b.stdout && JSON.stringify(strip(a.rows)) === JSON.stringify(strip(b.rows));
        check(same, `${script} ${payload.tool_name}: same exit, stdout and ledger rows as ${BEFORE}`);
      }
      const e = [{ tool_name: "Skill", tool_input: { skill: "x", skill_args: "--order /nope.json" }, cwd: proj }];
      const a = spawnSync("node", [join(old, "kernel/harness.mjs"), "verify", "envelope"], { cwd: proj, input: JSON.stringify(e[0]), encoding: "utf8" });
      const b = spawnSync("node", [join(ROOT, "kernel/harness.mjs"), "verify", "envelope", "--host", "claude"], { cwd: proj, input: JSON.stringify(e[0]), encoding: "utf8" });
      check(a.status === b.status && a.stdout === b.stdout, "the envelope gate denies the same way with --host claude as without");
      rmSync(old, { recursive: true, force: true });
    }
  } finally {
    rmSync(proj, { recursive: true, force: true });
  }
}
