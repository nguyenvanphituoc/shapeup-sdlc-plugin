// Native Antigravity install target checks (no mutations to user plugin store).
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { TARGETS, TARGET_NAMES } from "../../installer/lib/targets/index.mjs";
import {
  PLUGIN_NAME,
  isPluginListed,
  installPlugin,
  pluginProblems,
  antigravityInstalled,
} from "../../installer/lib/targets/antigravity/index.mjs";

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (cond, msg) => (cond ? ok(msg) : fail(msg));

  section("antigravity install — native target registry & helpers");
  check(TARGET_NAMES.includes("antigravity") && !TARGET_NAMES.includes("gemini"), "TARGETS includes antigravity and excludes gemini");
  check(TARGETS.antigravity.steps().length === 1 && TARGETS.antigravity.steps()[0].id === "antigravity-plugin", "antigravity target runs single native plugin install step");
  check(antigravityInstalled.steps().length === 0, "antigravityInstalled adds no extra install steps when plugin is already loaded");

  check(isPluginListed(JSON.stringify([{ name: PLUGIN_NAME }])) === true, "isPluginListed matches array of objects");
  check(isPluginListed(JSON.stringify({ plugins: [PLUGIN_NAME] })) === true, "isPluginListed matches plugins[] strings");
  check(isPluginListed(JSON.stringify([{ name: "other-plugin" }])) === false, "isPluginListed returns false when absent");
  check(isPluginListed("not-json") === false, "isPluginListed handles invalid JSON safely");

  let called = null;
  installPlugin("/tmp/pkg", (cmd, args) => { called = { cmd, args }; return { status: 0, stdout: "", stderr: "" }; });
  check(called?.cmd === "agy" && called?.args[0] === "plugin" && called?.args[1] === "install" && called?.args[2] === "/tmp/pkg", "installPlugin invokes agy plugin install <pkgRoot>");

  check(pluginProblems(() => ({ status: 0, stdout: JSON.stringify([{ name: PLUGIN_NAME }]) })).length === 0, "pluginProblems is empty when listed");
  check(pluginProblems(() => ({ status: 0, stdout: "[]" })).length === 1, "pluginProblems reports missing plugin");
  check(pluginProblems(() => ({ error: new Error("ENOENT") })).length === 1, "pluginProblems reports missing agy binary");

  const have = spawnSync("agy", ["--version"], { encoding: "utf8" });
  if (have.status === 0) {
    const v = spawnSync("agy", ["plugin", "validate", ROOT], { cwd: ROOT, encoding: "utf8" });
    check(v.status === 0, `agy plugin validate . passes${v.status === 0 ? "" : `\n${(v.stdout + v.stderr).slice(0, 400)}`}`);
  } else {
    console.log("  (agy binary not found — `agy plugin validate` not run)");
  }
}
