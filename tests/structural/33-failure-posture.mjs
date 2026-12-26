// The failure posture, executed: for every enforcement point, what it lets through when it cannot tell and
// what it refuses once it can prove. A guard that fails closed on a doubt gets disabled by the people it
// serves; a guard that fails open on a proof protects nobody. docs/how-a-run-works.md states the table; each row of it is
// run here against the real hook, and the table's rows are counted against the hooks the plugin registers.
import { join } from "node:path";
import { scratch, put, fire, denied, kernel, slurp } from "../lib/fixture.mjs";

const SLUG = "demo";

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (cond, msg) => (cond ? ok(msg) : fail(msg));
  const s = scratch("posture", { git: true });
  try {
    const root = s.dir;
    const spine = (p, o) => fire(ROOT, "hooks/safety-spine.mjs", { cwd: root, ...p }, o);
    const fence = (p) => fire(ROOT, "hooks/sandbox-guard.mjs", { cwd: root, ...p });
    const gate = (tool_input, tool_name = "Agent") => {
      const r = kernel(ROOT, ["verify", "envelope"], {
        cwd: root, input: JSON.stringify({ tool_name, tool_input, cwd: root }),
        env: { SHAPEUP_DECISIONS_PATH: join(root, "decisions.jsonl") },
      });
      return { ...r, denied: r.out?.hookSpecificOutput?.permissionDecision === "deny" };
    };
    const write = (path) => fence({ tool_name: "Write", tool_input: { file_path: join(root, path), content: "x" } });

    section("posture — when a guard cannot tell, the call goes through and the ledger says why");
    for (const [name, script] of [["shell and read safety", "hooks/safety-spine.mjs"], ["write fence", "hooks/sandbox-guard.mjs"], ["dispatch receipt", "hooks/dispatch-receipt.mjs"]]) {
      const r = fire(ROOT, script, "NOT JSON {{{");
      check(r.status === 0 && !denied(r) && r.rows.at(-1)?.verdict === "error", `${name}: an unreadable payload exits 0, denies nothing, and is a ledger row`);
    }
    const junk = kernel(ROOT, ["verify", "envelope"], { cwd: root, input: "NOT JSON {{{", env: { SHAPEUP_DECISIONS_PATH: join(root, "decisions.jsonl") } });
    check(junk.status === 0 && !junk.out, "dispatch check: an unreadable payload exits 0 and denies nothing");
    check(!spine({ tool_name: "Bash", tool_input: { command: "rm build/out.txt" } }).out, "shell and read safety: a command no rule names is let through");
    check(!gate({ prompt: "no order here" }).denied, "dispatch check: a dispatch that names no order is let through…");
    check(!gate({ subagent_type: "general-purpose", prompt: "hi" }).denied, "…unless it names one of the plugin's own workers");
    check(!write("src/a.js").out, "write fence: with no run open, every write is let through");
    put(root, ".shapeup/active-order", { slug: SLUG, order_path: join(root, "gone.json") });
    check(!write("src/a.js").out, "write fence: a pointer to an order that is not there fences nothing");
    put(root, ".shapeup/active-order", "{ not json");
    check(!write("src/a.js").out, "write fence: a pointer that cannot be read fences nothing");
    const order = put(root, ".shapeup/demo/orders/b.json", {
      schema_version: 1, order_id: "demo/b", worker: "task-executor", mode: "orchestrated",
      operation: "execute", payload: {}, substrate: { allowed: ["src/**"] },
    });
    check(kernel(ROOT, ["order", "open", "--slug", SLUG, "--order", order], { cwd: root }).status === 0, "(a run is opened with a live order)");
    const inner = scratch("posture-inner", { git: true });
    try {
      const r = fire(ROOT, "hooks/sandbox-guard.mjs", { tool_name: "Write", tool_input: { file_path: join(inner.dir, "x.js"), content: "x" }, cwd: inner.dir }, { cwd: inner.dir });
      check(r.status === 0 && !denied(r), "write fence: a folder that is another project is not fenced by this run");
    } finally { inner.done(); }

    check(!fence({ tool_name: "Write", tool_input: { content: "x" } }).out, "write fence: a call that names no file path is let through");
    const lone = scratch("posture-lone", { git: true });
    try {
      const bare = put(lone.dir, ".shapeup/demo/orders/bare.json", { schema_version: 1, order_id: "demo/bare", worker: "task-executor", mode: "orchestrated", operation: "execute", payload: {} });
      kernel(ROOT, ["order", "open", "--slug", SLUG, "--order", bare], { cwd: lone.dir });
      const r = fire(ROOT, "hooks/sandbox-guard.mjs", { tool_name: "Write", tool_input: { file_path: join(lone.dir, "lib/anywhere.js"), content: "x" }, cwd: lone.dir }, { cwd: lone.dir });
      check(r.status === 0 && !denied(r) && r.rows.at(-1)?.rule === "no-substrate", "write fence: when no live order declares a substrate, nothing is fenced");
    } finally { lone.done(); }

    section("posture — once a guard can prove the violation, it refuses");
    check(denied(spine({ tool_name: "Bash", tool_input: { command: "rm -rf /" } })), "shell and read safety: a destructive command is refused");
    check(denied(spine({ tool_name: "Read", tool_input: { file_path: join(root, ".env") } })), "shell and read safety: a read of a secret file is refused");
    check(gate({ subagent_type: "shapeup-sdlc-plugin:task-executor", prompt: "go" }).denied, "dispatch check: one of the plugin's workers with no order is refused");
    check(gate({ prompt: `--order "${join(root, "nope.json")}"` }).denied, "dispatch check: a named order that is not there is refused");
    check(gate({ prompt: `--order "${put(root, "bad-order.json", { order_id: "x" })}"` }).denied, "dispatch check: a named order that fails its schema is refused");
    check(denied(write("lib/outside.js")), "write fence: a write outside the live order's substrate is refused");
    check(!denied(write("src/inside.js")), "write fence: …and a write inside it is not");

    section("posture — the one channel that fails closed");
    put(root, ".shapeup/safety-overrides.json", "{ not json");
    check(denied(spine({ tool_name: "Bash", tool_input: { command: "rm -rf /" } })), "a malformed overrides file is read as absent, so the refusal stands");
    check(denied(spine({ tool_name: "Write", tool_input: { file_path: join(root, ".shapeup/safety-overrides.json"), content: "{}" } })), "a write to the overrides file is refused");

    section("posture — the receipt only records");
    const rec = fire(ROOT, "hooks/dispatch-receipt.mjs", { tool_name: "Skill", tool_input: { skill: "shapeup-sdlc-plugin:task-executor", args: "--order x" }, tool_response: { success: true }, cwd: root });
    check(rec.status === 0 && !denied(rec), "the dispatch receipt never denies");

    section("posture — the reference states a row for every registered guard");
    const reg = JSON.parse(slurp(join(ROOT, "hooks/hooks.json"))).hooks;
    const registered = new Set(Object.values(reg).flat().flatMap((m) => m.hooks.map((h) => h.command.match(/(?:hooks\/([\w-]+)\.mjs|(verify envelope))/)?.slice(1).find(Boolean))));
    const doc = slurp(join(ROOT, "docs/how-a-run-works.md"));
    const block = doc.match(/### Failure posture[\s\S]*?(?=\n### |\n## )/)?.[0] ?? "";
    const rows = block.split("\n").filter((l) => /^\| \*\*/.test(l));
    check(rows.length === registered.size, `the failure-posture table has ${rows.length} rows for ${registered.size} registered guards`);
  } finally { s.done(); }
}
