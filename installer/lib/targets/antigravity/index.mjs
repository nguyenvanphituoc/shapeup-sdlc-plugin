// The native Antigravity (`agy`) target: installs the repository itself as an Antigravity plugin via
// `agy plugin install <pkgRoot>`, which loads `plugin.json`, root `hooks.json`, `skills/`, and `agents/`.
// Project-level `AGENTS.md`, `.gitignore`, scaffold, and knowledge-base steps are shared with every target.
import { spawnSync } from "node:child_process";

export const PLUGIN_NAME = "shapeup-sdlc-plugin";

/**
 * Whether `agy plugin list --json` reports this plugin as installed.
 * Exported for unit checks without mutating the user's real plugin store.
 */
export function isPluginListed(stdout) {
  try {
    const parsed = JSON.parse(stdout || "[]");
    const list = Array.isArray(parsed) ? parsed : (parsed?.plugins ?? []);
    return list.some((p) => (typeof p === "string" ? p === PLUGIN_NAME : p?.name === PLUGIN_NAME));
  } catch {
    return false;
  }
}

export function installPlugin(pkgRoot, run = spawnSync) {
  const res = run("agy", ["plugin", "install", pkgRoot], { encoding: "utf8" });
  if (res.error) {
    throw new Error(`Could not run \`agy plugin install\`: ${res.error.message}. Install Antigravity CLI (\`agy\`) first.`);
  }
  if (res.status !== 0) {
    const detail = [res.stdout, res.stderr].filter(Boolean).join("\n").trim();
    throw new Error(`\`agy plugin install ${pkgRoot}\` failed (exit ${res.status})${detail ? `: ${detail}` : ""}`);
  }
  return res;
}

export function pluginProblems(run = spawnSync) {
  const res = run("agy", ["plugin", "list", "--json"], { encoding: "utf8" });
  if (res.error) return [`agy CLI not found (${res.error.message}) — install Antigravity CLI and run \`agy plugin install\``];
  if (res.status !== 0) return [`\`agy plugin list --json\` exited ${res.status}`];
  return isPluginListed(res.stdout) ? [] : [`${PLUGIN_NAME} is not installed in Antigravity (run \`agy plugin install\`)`];
}

const pluginInstallStep = {
  id: "antigravity-plugin",
  plan(ctx) {
    return [{
      op: "run",
      describe: `install the native Antigravity plugin from ${ctx.pkgRoot} via \`agy plugin install\``,
      fn: () => {
        installPlugin(ctx.pkgRoot);
        console.log(`  [antigravity] installed ${PLUGIN_NAME} natively via \`agy plugin install\``);
      },
    }];
  },
  check: () => {
    const problems = pluginProblems();
    return { ok: problems.length === 0, problems };
  },
};

// When the plugin is already installed natively by `agy`, `/init` only writes the project scaffold.
export const antigravityInstalled = {
  name: "antigravity",
  steps: () => [],
  next: [
    "   Next: open Antigravity CLI (`agy`) in this directory and run /ship \"<your idea>\".",
    "   For unattended runs, pass `--mode accept-edits` (or `--mode auto`) and `--sandbox`.",
  ],
};

export const antigravity = {
  name: "antigravity",
  steps: () => [pluginInstallStep],
  next: [
    "   Next: open Antigravity CLI (`agy`) in this directory and run /ship \"<your idea>\".",
    "   For unattended runs, pass `--mode accept-edits` (or `--mode auto`) and `--sandbox`.",
    "   (Antigravity support is experimental and its hook payloads have not yet been recorded from a live session: see SECURITY.md.)",
  ],
};
