// `init --target gemini`, executed against a scratch project and scratch home.
import { join } from "node:path";
import { readFileSync, readdirSync, existsSync, mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { scratch } from "../lib/fixture.mjs";

const walk = (dir, rel = "", acc = []) => {
  if (!existsSync(join(dir, rel))) return acc;
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(dir, p, acc); else acc.push(p);
  }
  return acc;
};
const treeHash = (dir) => createHash("sha256").update(walk(dir).sort().map((f) => `${f}\0${readFileSync(join(dir, f), "utf8")}`).join("\n")).digest("hex");

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (cond, msg) => (cond ? ok(msg) : fail(msg));
  const version = JSON.parse(readFileSync(join(ROOT, ".claude-plugin/plugin.json"), "utf8")).version;
  const proj = scratch("gemini-proj");
  const home = mkdtempSync(join(tmpdir(), "struct-gemini-home-"));
  const env = { ...process.env, PATH: "/usr/bin:/bin" };
  const init = (args) => spawnSync(process.execPath, [join(ROOT, "installer/init.mjs"), "-d", proj.dir, "--home", home, ...args], { cwd: proj.dir, encoding: "utf8", env });
  try {
    section("init --target gemini — what lands where");
    mkdirSync(join(home, ".gemini"), { recursive: true });
    writeFileSync(join(home, ".gemini/settings.json"), JSON.stringify({ theme: "dark", hooks: { BeforeTool: [{ matcher: "run_shell_command", hooks: [{ name: "user-hook", type: "command", command: "echo mine" }] }] } }));
    const r = init(["--target", "gemini", "-y"]);
    const rt = join(home, ".shapeup-sdlc", version);
    check(r.status === 0 && existsSync(join(rt, "kernel/harness.mjs")) && existsSync(join(rt, "hooks/gemini-hooks.json")), "runtime is copied to versioned home directory");

    const cfg = JSON.parse(readFileSync(join(home, ".gemini/settings.json"), "utf8"));
    const shipped = JSON.parse(readFileSync(join(ROOT, "hooks/gemini-hooks.json"), "utf8")).hooks;
    const ours = Object.values(cfg.hooks).flat().filter((e) => e.hooks[0].name?.startsWith("shapeup-sdlc-") && e.hooks[0].command.includes(rt) && !e.hooks[0].command.includes("${extensionPath}"));
    check(cfg.theme === "dark" && cfg.hooks.BeforeTool.some((e) => e.hooks[0].command === "echo mine") && ours.length === Object.values(shipped).flat().length,
      "Gemini hooks are merged into ~/.gemini/settings.json preserving existing settings and user hooks");

    const agents = readdirSync(join(home, ".gemini/agents")).sort();
    check(agents.join(",") === readdirSync(join(ROOT, "agents")).sort().join(","), "one rendered Gemini agent file per shipped agent");
    const execAgent = readFileSync(join(home, ".gemini/agents/task-executor.md"), "utf8");
    check(/^kind:\s*local$/m.test(execAgent) && /- read_file/.test(execAgent) && /- write_file/.test(execAgent) && /- replace/.test(execAgent) && /- run_shell_command/.test(execAgent) && /- activate_skill/.test(execAgent) && !/^model:/m.test(execAgent),
      "rendered agent maps tools to Gemini names, sets kind: local, drops model");
    check(/activate_skill/.test(execAgent) && execAgent.includes(`${rt}/kernel/harness.mjs" attest skill task-executor --order`),
      "rendered agent instructs worker to activate_skill and attest via kernel");

    const skills = readdirSync(join(home, ".gemini/skills"));
    check(["building", "task-executor", "ship", "retro", "init"].every((s) => skills.includes(s)), "skills are installed under ~/.gemini/skills");

    const commands = readdirSync(join(home, ".gemini/commands")).sort();
    check(commands.join(",") === "init.toml,retro.toml,ship.toml", "TOML slash commands generated under ~/.gemini/commands");
    check(readFileSync(join(home, ".gemini/commands/ship.toml"), "utf8").includes("{{args}}"), "ship.toml passes {{args}}");

    section("init --target gemini — project files & no machine leaks");
    check(existsSync(join(proj.dir, "AGENTS.md")) && existsSync(join(proj.dir, "GEMINI.md")) && readFileSync(join(proj.dir, "GEMINI.md"), "utf8").includes("@AGENTS.md"), "project gets AGENTS.md and GEMINI.md importing @AGENTS.md");
    check(existsSync(join(proj.dir, ".gemini/policies/shapeup-sdlc.toml")) && readFileSync(join(proj.dir, ".gemini/policies/shapeup-sdlc.toml"), "utf8").includes("kernel/harness"), "project gets Gemini kernel policy TOML");
    check(!existsSync(join(proj.dir, ".claude/settings.json")), "project gets no Claude settings");
    const leaked = walk(proj.dir).filter((f) => !f.startsWith(".git/") && !f.startsWith(".shapeup/") && readFileSync(join(proj.dir, f), "utf8").includes(home));
    check(leaked.length === 0, `no machine-specific home path leaks into project files${leaked.length ? `: ${leaked}` : ""}`);

    const open = spawnSync(process.execPath, [join(rt, "kernel/harness.mjs"), "init", "run", "--cwd", proj.dir, "--slug", "g", "--intake-text", "hello", "--host", "gemini"], { encoding: "utf8" });
    check(open.status === 0 && JSON.parse(readFileSync(join(proj.dir, ".shapeup/g/run-args.json"), "utf8")).host === "gemini", "a run opens from the installed runtime with --host gemini");

    section("init --target gemini — idempotent, checkable, dry-run");
    init(["--target", "gemini", "-y"]);
    const settled = treeHash(home);
    init(["--target", "gemini", "-y"]);
    check(treeHash(home) === settled, "a further install moves no byte under the home");
    check(init(["--target", "gemini", "--check"]).status === 0, "--check reports a clean install");
    writeFileSync(join(rt, "skills/building/SKILL.md"), readFileSync(join(rt, "skills/building/SKILL.md"), "utf8").replace(`rendered by shapeup-sdlc ${version}`, "rendered by shapeup-sdlc 0.0.0"));
    const stale = init(["--target", "gemini", "--check"]);
    check(stale.status === 1 && /another version/.test(stale.stdout), "--check flags a rendered file stamped by another version");
    const dry = init(["--target", "gemini", "--dry-run"]);
    check(dry.status === 0 && /\[dry-run\]/.test(dry.stdout), "--dry-run describes the gemini steps");
  } finally {
    proj.done();
    rmSync(home, { recursive: true, force: true });
  }
}
