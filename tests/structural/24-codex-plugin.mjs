// The Codex plugin, read as Codex and the ChatGPT desktop app read it: the root manifest agrees with the
// Claude one, its hooks file names files that exist through the plugin root Codex sets, every hook is
// told it runs under Codex, and the session-start hook and the fence canary answer as they say.
import { join } from "node:path";
import { readFileSync, existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

export async function run(ctx) {
  const { ROOT, ok, fail, section, readJSON } = ctx;
  const check = (cond, msg) => (cond ? ok(msg) : fail(msg));

  section("codex plugin — the manifest");
  const root = readJSON(join(ROOT, "plugin.json"));
  const claude = readJSON(join(ROOT, ".claude-plugin/plugin.json"));
  check(root.name === claude.name && root.version === claude.version, `plugin.json and .claude-plugin/plugin.json name the same plugin at the same version (${root.version})`);
  check(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(root.name) && root.description, "the name is kebab-case and the manifest says what the plugin is");
  const oa = root.extensions?.["com.openai"] ?? {};
  check(oa.hooks === "./hooks/codex-hooks.json" && existsSync(join(ROOT, oa.hooks)), "the OpenAI overlay points at the Codex hooks file, which exists (so the Claude hooks file is never loaded in its place)");
  check(oa.interface?.displayName && oa.interface?.shortDescription, "the overlay gives a display name and a short description");
  check(!existsSync(join(ROOT, ".codex-plugin")), "no .codex-plugin/ folder: it would be ignored beside the overlay, and two manifests drift");

  section("codex plugin — the hooks file");
  const hooks = readJSON(join(ROOT, "hooks/codex-hooks.json")).hooks;
  const cmds = Object.values(hooks).flat().flatMap((g) => g.hooks.map((h) => h.command));
  check(cmds.length >= 5, `the Codex hooks file registers ${cmds.length} commands`);
  for (const c of cmds) {
    const rel = c.match(/\$\{PLUGIN_ROOT\}\/(\S+?\.mjs)/)?.[1];
    check(rel && existsSync(join(ROOT, rel)) && /--host codex/.test(c) && !c.includes("CLAUDE_PLUGIN_ROOT"), `${rel ?? c}: named through \${PLUGIN_ROOT}, exists, told it runs under Codex`);
  }
  const matchers = (ev) => (hooks[ev] ?? []).map((g) => g.matcher ?? "");
  const guarded = (ev, file) => (hooks[ev] ?? []).filter((g) => g.hooks.some((h) => h.command.includes(file))).map((g) => g.matcher);
  check(guarded("PreToolUse", "safety-spine.mjs").some((m) => /\bBash\b/.test(m) && /apply_patch/.test(m)), "the safety spine sees the shell (Bash) and every file edit (apply_patch)");
  check(guarded("PreToolUse", "sandbox-guard.mjs").some((m) => /apply_patch/.test(m)), "the write fence sees apply_patch");
  check(guarded("PreToolUse", "verify envelope").some((m) => /spawn_agent|Agent/.test(m)), "a dispatch is checked for a valid WorkOrder before it runs");
  check(guarded("PostToolUse", "dispatch-receipt.mjs").some((m) => /spawn_agent|Agent/.test(m)), "a dispatch leaves a receipt after it runs");
  check(matchers("SessionStart").length === 1, "one session-start hook tells the session where the plugin is");
  // Codex's matcher rule: empty or `*` matches all; a pattern of only [A-Za-z0-9_|] is an exact match with `|` as
  // alternation; anything else is an unanchored regex. A tool is matched by its name and its aliases.
  const ALIASES = { apply_patch: ["Write", "Edit"], spawn_agent: ["Agent"] };
  const fires = (matcher, tool) => {
    const names = [tool, ...(ALIASES[tool] ?? [])];
    if (!matcher || matcher === "*") return true;
    if (/^[A-Za-z0-9_|]+$/.test(matcher)) return names.some((n) => matcher.split("|").includes(n));
    return names.some((n) => new RegExp(matcher).test(n));
  };
  const runsFor = (ev, file, tool) => (hooks[ev] ?? []).some((g) => g.hooks.some((h) => h.command.includes(file)) && fires(g.matcher, tool));
  check(runsFor("PreToolUse", "safety-spine.mjs", "Bash") && runsFor("PreToolUse", "safety-spine.mjs", "apply_patch"), "by Codex's own matcher rule, the safety spine runs for Bash and apply_patch");
  check(runsFor("PreToolUse", "sandbox-guard.mjs", "apply_patch") && !runsFor("PreToolUse", "sandbox-guard.mjs", "Bash"), "the write fence runs for apply_patch, not for the shell");
  for (const t of ["spawn_agent", "collaborationspawn_agent"]) {
    check(runsFor("PreToolUse", "verify envelope", t) && runsFor("PostToolUse", "dispatch-receipt.mjs", t), `the order check and the receipt run for ${t} (the second multi-agent version reports its namespace with no separator)`);
  }
  check(!runsFor("PreToolUse", "verify envelope", "Bash"), "the order check does not run for the shell");

  section("codex plugin — the session-start hook");
  const s = spawnSync("node", [join(ROOT, "hooks/codex-session-start.mjs"), "--host", "codex"], { input: "{}", encoding: "utf8" });
  let out = null; try { out = JSON.parse(s.stdout); } catch { /* empty */ }
  check(s.status === 0 && out?.hookSpecificOutput?.hookEventName === "SessionStart" && out.hookSpecificOutput.additionalContext.includes(ROOT),
    "it exits 0 and gives the session this copy's own path as context");

  section("codex plugin — the fence canary");
  const { judge, canary } = await import(join(ROOT, "kernel/verify/fence-canary.mjs"));
  const c = canary("w");
  const row = { hook: "sandbox-guard", verdict: "deny", rule: "tier-direction", subject: c.rel, at: new Date(2000).toISOString() };
  check(judge({ onDisk: false, rows: [row], since: 1000, rel: c.rel }).ok, "a recorded refusal and no file on disk: the fence answered");
  check(!judge({ onDisk: false, rows: [], since: 1000, rel: c.rel }).ok, "no row: the fence did not answer (an untrusted hook says nothing)");
  check(!judge({ onDisk: true, rows: [row], since: 1000, rel: c.rel }).ok, "a row but the file on disk: the fence let it through");
  check(!judge({ onDisk: false, rows: [row], since: 5000, rel: c.rel }).ok, "a refusal from before this run opened does not count");
  const proj = mkdtempSync(join(tmpdir(), "struct-canary-"));
  mkdirSync(join(proj, ".git"));
  const ledgerDir = mkdtempSync(join(tmpdir(), "struct-canary-l-"));
  const env = { ...process.env, SHAPEUP_DECISIONS_PATH: join(ledgerDir, "d.jsonl") };
  const K = (args) => spawnSync("node", [join(ROOT, "kernel/harness.mjs"), ...args], { cwd: proj, encoding: "utf8", env });
  try {
    check(K(["init", "run", "--cwd", proj, "--slug", "w", "--intake-text", "hello", "--host", "codex"]).status === 0, "a run opens under --host codex");
    check(K(["verify", "fence-canary", "--slug", "w", "--cwd", proj]).status === 1, "before any refusal the canary fails");
    const patch = `*** Begin Patch\n*** Add File: ${c.rel}\n+${c.text}\n*** End Patch`;
    const g = spawnSync("node", [join(ROOT, "hooks/sandbox-guard.mjs"), "--host", "codex"], {
      cwd: proj, encoding: "utf8", env, input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_input: { command: patch }, cwd: proj }),
    });
    check(/"permissionDecision":"deny"/.test(g.stdout), "the canary write is refused by the fence");
    check(K(["verify", "fence-canary", "--slug", "w", "--cwd", proj]).status === 0, "after the refusal the canary passes");
    mkdirSync(join(proj, "shapeup/w"), { recursive: true });
    writeFileSync(join(proj, c.rel), c.text);
    check(K(["verify", "fence-canary", "--slug", "w", "--cwd", proj]).status === 1, "a canary file on disk fails it, refusal or not");
  } finally { rmSync(proj, { recursive: true, force: true }); rmSync(ledgerDir, { recursive: true, force: true }); }

  section("codex plugin — /init --target codex from the installed plugin");
  {
    const proj2 = mkdtempSync(join(tmpdir(), "struct-codex-init-"));
    const home2 = mkdtempSync(join(tmpdir(), "struct-codex-init-home-"));
    mkdirSync(join(proj2, ".git"));
    try {
      const r = spawnSync("node", [join(ROOT, "installer/init-plugin.mjs"), "-d", proj2, "-y", "--target", "codex", "--home", home2], { cwd: proj2, encoding: "utf8" });
      check(r.status === 0 && existsSync(join(proj2, "AGENTS.md")) && !existsSync(join(proj2, ".claude/settings.json")) && !existsSync(join(home2, ".codex")) && !existsSync(join(home2, ".shapeup-sdlc")),
        "it writes the harness block, no Claude settings, and installs nothing under the home (the host installed the plugin)");
    } finally { rmSync(proj2, { recursive: true, force: true }); rmSync(home2, { recursive: true, force: true }); }
  }

  section("codex plugin — a dispatch, from the fixtures read off the Codex source");
  const fx = (n, cwd, order) => JSON.parse(readFileSync(join(ROOT, "tests/fixtures/codex", n), "utf8").split("ORDER_PATH").join(order ?? "").split("/repo").join(cwd));
  const d = mkdtempSync(join(tmpdir(), "struct-codex-dispatch-"));
  mkdirSync(join(d, ".git"));
  const env2 = { ...process.env, SHAPEUP_DECISIONS_PATH: join(d, "decisions.jsonl") };
  const fire = (args, payload) => {
    const r = spawnSync("node", [join(ROOT, args[0]), ...args.slice(1)], { cwd: d, encoding: "utf8", env: env2, input: JSON.stringify(payload) });
    let out = null; try { out = JSON.parse(r.stdout); } catch { /* empty */ }
    return { status: r.status, out };
  };
  try {
    mkdirSync(join(d, ".shapeup/demo/orders"), { recursive: true });
    const order = { schema_version: 1, order_id: "demo/exec-1", run_id: "demo-20261204T100000Z-0123abcd", worker: "task-executor", mode: "orchestrated", operation: "execute", payload: { feature: "demo" } };
    const good = join(d, ".shapeup/demo/orders/exec-1.json");
    writeFileSync(good, JSON.stringify({ ...order, worker: "task-executor" }));
    const bad = join(d, ".shapeup/demo/orders/bad.json");
    writeFileSync(bad, JSON.stringify({ ...order, mode: "freestyle" }));
    spawnSync("node", [join(ROOT, "kernel/harness.mjs"), "order", "open", "--slug", "demo", "--order", good], { cwd: d, env: env2 });
    const env = ["kernel/harness.mjs", "verify", "envelope", "--host", "codex"];
    check(fire(env, fx("spawn-agent-pre.json", d, good)).out === null, "a spawn_agent whose message names a schema-valid order is let through");
    check(fire(env, fx("spawn-agent-pre.json", d, bad)).out?.hookSpecificOutput?.permissionDecision === "deny", "a spawn_agent whose message names a malformed order is denied before the agent starts");
    check(fire(env, fx("spawn-agent-pre.json", d, join(d, "nope.json"))).out?.hookSpecificOutput?.permissionDecision === "deny", "a spawn_agent naming an order that does not exist is denied");
    const deny = fire(env, fx("spawn-agent-pre.json", d, bad)).out;
    check(Object.keys(deny ?? {}).join() === "hookSpecificOutput" && Object.keys(deny.hookSpecificOutput).sort().join() === "hookEventName,permissionDecision,permissionDecisionReason",
      "the deny answer carries no key Codex would reject (an unknown key makes it ignore the answer)");

    const rec = ["hooks/dispatch-receipt.mjs", "--host", "codex"];
    fire(rec, fx("spawn-agent-post.json", d, good));
    fire(rec, fx("subagent-stop.json", d));
    const ledger = join(d, ".shapeup/demo/receipts/dispatch.jsonl");
    const rows = existsSync(ledger) ? readFileSync(ledger, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
    check(rows.length === 2 && rows.every((r) => r.attestation === "host-dispatch" && r.skill_invoked === null && r.agent_id === "th_1" && r.order_id === "demo/exec-1"),
      "the host's start and stop of the agent leave two host-dispatch rows keyed to the order, naming no skill");
    check(rows[0]?.stage === "start" && rows[0].dispatch_ok === true && rows[0].model_requested === "gpt-5" && rows[1]?.stage === "stop" && rows[1].usage?.model === "gpt-5",
      "the start row records the model asked for; the stop row the model the host says ran");
    const { modelEvidence } = await import(join(ROOT, "kernel/shapeup/gates.mjs"));
    const ev = modelEvidence(d, "demo");
    check(ev.ran.exec?.["gpt-5"] === 1 && ev.unreported === 0 && !ev.unattested.includes("demo/exec-1"), "Ship Sign-off reads the model the host reported for the order's worker");
    const stray = fire(rec, { ...fx("subagent-stop.json", d), agent_id: "th_unknown" });
    check(stray.status === 0 && readFileSync(ledger, "utf8").trim().split("\n").length === 2, "an agent this run never started leaves no receipt");

    // The second multi-agent version (the default for current models): a namespaced tool name, a result that
    // names only the task, and a stop that is linked to its order through the agent's own transcript.
    const v2pre = fx("spawn-agent-v2-pre.json", d, bad);
    check(fire(env, v2pre).out?.hookSpecificOutput?.permissionDecision === "deny", "a collaborationspawn_agent naming a malformed order is denied");
    check(fire(env, fx("spawn-agent-v2-pre.json", d, good)).out === null, "a collaborationspawn_agent naming a valid order is let through");
    writeFileSync(good, JSON.stringify({ ...order, order_id: "demo/exec-2", worker: "task-executor" }));
    fire(rec, fx("spawn-agent-v2-post.json", d, good));
    const transcript = join(d, "child.jsonl");
    writeFileSync(transcript, JSON.stringify({ type: "message", role: "user", content: `Load the task-executor skill. --order "${good}"` }) + "\n");
    fire(rec, { ...fx("subagent-stop.json", d), agent_id: "th_v2", model: "gpt-6.2-sol", agent_transcript_path: transcript });
    const v2 = readFileSync(ledger, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((r) => r.order_id === "demo/exec-2");
    check(v2.length === 2 && v2[0].stage === "start" && v2[0].task_name === "/root/exec-2" && v2[0].agent_id === null && v2[1].stage === "stop" && v2[1].agent_id === "th_v2" && v2[1].usage?.model === "gpt-6.2-sol",
      "a v2 dispatch leaves its start row by task name, and its stop row, found through the transcript, records the model that ran");
    const ev2 = modelEvidence(d, "demo");
    check(ev2.ran.exec?.["gpt-6.2-sol"] === 1 && ev2.below_floor.length === 0, "Ship Sign-off counts the v2 worker's model and finds it above the floor");
  } finally { rmSync(d, { recursive: true, force: true }); }
}
