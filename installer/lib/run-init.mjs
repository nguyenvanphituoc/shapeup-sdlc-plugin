// The installer itself, shared by its two entry points:
//   • installer/init.mjs        — `npx shapeup-sdlc init`: registers the plugin at project scope and grants it;
//   • installer/init-plugin.mjs — the plugin's own init command: the plugin is already installed, so the
//                           Claude target writes the grant and leaves the registration alone.
// The two differ in nothing else — the same arguments, steps, checks and output — so what one entry
// point installs the other installs the same way, apart from that one step.
//
// A faithful Node port of the shell installer, with the two differences that were the point of
// porting it:
//   • no bash, no jq, no python3 — Node parses JSON natively, so the settings.json merge
//     that needed a jq→python3→give-up fallback chain is just JSON.parse. Works on Windows.
//   • no Playwright prerequisite — the browser is a lazy dependency, checked by the eval
//     skill at the moment a [ui] criterion is actually probed (see
//     skills/spec-evaluator/references/probing.md), never at install time.
//
// What it configures (identical to the shell installer):
//   AGENTS.md harness block · Claude Code plugin (CLI or settings.json merge) ·
//   CLAUDE.md @AGENTS.md import · .gitignore rules · shapeup/metrics/ · Tier C templates

import { existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { apply } from "./steps/fsx.mjs";
import { createPrompter, formatPlanSummary, countActionable } from "./prompt.mjs";
import { agentsMdStep } from "./steps/agents-md.mjs";
import { gitignoreStep } from "./steps/gitignore.mjs";
import { kbStep } from "./steps/kb.mjs";
import { scaffoldStep } from "./steps/scaffold.mjs";
import { TARGETS, TARGET_NAMES } from "./targets/index.mjs";
import { claudeInstalled } from "./targets/claude/index.mjs";
import { codexInstalled } from "./targets/codex/index.mjs";
import { antigravityInstalled } from "./targets/antigravity/index.mjs";

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * Parse the arguments and run the installer.
 * @param {string[]} argv - The arguments after the script's own name.
 * @param {{prog: string, registerPlugin: boolean}} o - `prog` names the entry point in the help text;
 *   `registerPlugin` false swaps the Claude target for the one that writes the grant only, and the Codex
 *   target for the one that copies nothing (the host installed the plugin).
 * @returns {Promise<void>} Exits the process on any refusal, and with --check's verdict.
 */
export async function runInit(argv, { prog, registerPlugin, io = null, exit = (code) => process.exit(code) }) {
  const targets = registerPlugin ? TARGETS : { ...TARGETS, claude: claudeInstalled, codex: codexInstalled, antigravity: antigravityInstalled };
  const log = io?.log ?? console.log;
  const errLog = io?.error ?? console.error;
  const usage = `Usage: ${prog} [options]
Options:
  -d, --directory <path>   Target project directory (default: current directory)
  -o, --override           Overwrite existing files in target
  -y, --yes                Run unattended (answer yes to all prompts)
      --target <name>      Where the plugin runs: ${TARGET_NAMES.join(" | ")} (default: claude; "both" runs the two)
      --home <path>        Where per-user Codex files go (default: your home directory)
      --dry-run            Print what would change and write nothing
      --check              Report whether this directory is installed, write nothing
      --no-native-workflow Accepted and ignored (kept so existing scripts that pass it still run)
  -h, --help               Print this help

The grant this writes is two Bash rules for the harness kernel, and nothing else.
The plugin no longer asks for the unscoped "Workflow" permission and no longer
needs it; a "Workflow" token already in your settings is yours and is left alone.${registerPlugin ? "" : `

The plugin is already installed, so it is not registered again at project scope.
To register it for the whole team, run \`npx shapeup-sdlc init\` instead.`}`;

  let targetDir = ".", hasTargetDir = false, yes = false, dryRun = false, check = false;
  let targetName = "claude", hasTargetName = false, homeDir;
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-d" || a === "--directory") { targetDir = argv[++i]; hasTargetDir = true; }
    else if (a === "-y" || a === "--yes") yes = true;
    else if (a === "-o" || a === "--override") { /* accepted: init has always merged, never clobbered */ }
    else if (a === "--target") { targetName = argv[++i]; hasTargetName = true; }
    else if (a === "--home") homeDir = resolve(argv[++i]);
    else if (a === "--dry-run") dryRun = true;
    else if (a === "--check") check = true;
    else if (a === "--no-native-workflow") { /* accepted, ignored: the installer never writes the token */ }
    else if (a === "-h" || a === "--help") { log(usage); return exit(0); }
    else if (a.startsWith("-")) { errLog(`Unknown option: ${a}\n${usage}`); return exit(1); }
    else positional.push(a);
  }
  if (positional.length && positional[0] !== "init") {
    errLog(`Unknown command: ${positional[0]} (only "init" is supported)\n${usage}`);
    return exit(1);
  }

  const interactive = !yes && !dryRun && !check;
  const isTTY = io ? Boolean(io.isTTY) : Boolean(process.stdin.isTTY);
  if (interactive && !isTTY) {
    errLog("Non-interactive environment and no --yes given. Re-run with -y.");
    return exit(1);
  }

  const prompter = interactive ? createPrompter({ input: io?.input ?? process.stdin, output: io?.output ?? process.stdout }) : null;
  const writeOut = (t) => (io?.output ?? process.stdout).write(t);
  try {
    if (interactive && !hasTargetDir) {
      for (let tries = 0; tries < 3; tries++) {
        const picked = await prompter.ask("Target project directory", targetDir);
        if (existsSync(resolve(picked))) { targetDir = picked; break; }
        writeOut(`  Directory does not exist: ${resolve(picked)}\n`);
        if (tries === 2) { errLog(`Target directory does not exist: ${resolve(picked)}`); return exit(1); }
      }
    }

    if (interactive && !hasTargetName) {
      const targetLabels = {
        claude: "claude — Claude Code plugin & project grant",
        codex: "codex  — Codex CLI / ChatGPT desktop (~/.codex + ~/.agents/skills)",
        antigravity: "antigravity — Antigravity CLI (native `agy plugin install`)",
        both: "both   — claude + codex",
      };
      const choices = [...TARGET_NAMES, "both"].map((value) => ({ value, label: targetLabels[value] ?? value }));
      targetName = await prompter.choose("Select target CLI:", choices, 0);
    }

    const chosen = targetName === "both" ? { next: [...targets.claude.next, ...targets.codex.next] } : targets[targetName];
    if (!chosen) { errLog(`Unknown target: ${targetName} (one of: ${TARGET_NAMES.join(", ")}, both)\n${usage}`); return exit(1); }

    const target = resolve(targetDir);
    if (!existsSync(target)) { errLog(`Target directory does not exist: ${target}`); return exit(1); }
    const rel = (p) => (p.startsWith(target) ? p.slice(target.length + 1) || "." : p);
    const ctx = { pkgRoot: PKG_ROOT, target, rel, home: homeDir };

    // The order is the order the installer has always worked in: the harness block, the target's own
    // steps, then the ignore rules and the scaffold.
    const wanted = targetName === "both" ? [targets.claude, targets.codex] : [chosen];
    const steps = [agentsMdStep, ...wanted.flatMap((t) => t.steps()), gitignoreStep, scaffoldStep, kbStep];

    if (check) {
      let bad = 0;
      for (const s of steps) {
        const r = s.check(ctx);
        if (r.ok) log(`ok   ${s.id}`);
        else { bad++; for (const p of r.problems) log(`MISSING ${s.id}: ${p}`); }
      }
      return exit(bad ? 1 : 0);
    }

    log(`${dryRun ? "Planning" : "Installing"} Shape Up SDLC Harness ${dryRun ? "for" : "into"}: ${target}`);

    const planned = steps.map((step) => ({ step, ops: step.plan(ctx) }));
    let opsToApply = planned.flatMap((p) => p.ops);

    // ---- interactive preview & confirmation -----------------------------------
    if (interactive) {
      const summary = formatPlanSummary(planned, rel);
      writeOut(summary.text);
      if (summary.actionable === 0) {
        log("Nothing to do — installation is already up to date.");
        return exit(0);
      }
      const action = await prompter.chooseAction(`Proceed with installation in ${target}?`);
      if (action === "no") {
        log("Installation cancelled.");
        return exit(1);
      }
      if (action === "customize") {
        const selected = [];
        for (const entry of planned) {
          const n = countActionable(entry.ops);
          if (n === 0) { selected.push(...entry.ops); continue; }
          const keep = await prompter.confirm(`  Include ${entry.step.id} (${n} change(s))?`, { defaultYes: true });
          if (keep) selected.push(...entry.ops);
        }
        const selectedCount = countActionable(selected);
        if (selectedCount === 0) {
          log("No steps selected. Installation cancelled.");
          return exit(1);
        }
        const okApply = await prompter.confirm(`Apply ${selectedCount} selected change(s) now?`, { defaultYes: true });
        if (!okApply) {
          log("Installation cancelled.");
          return exit(1);
        }
        opsToApply = selected;
      }
    }

    apply(opsToApply, { dryRun, log });

    if (!dryRun) {
      log("\n✅ Harness installation and scaffolding completed.");
      for (const l of chosen.next) log(l);
      log("   Optional: /retro --scan first seeds the team knowledge base from this project's");
      log("   build files, or /retro --research \"<stack>\" seeds it from the platform's official");
      log("   docs when there is nothing on disk yet (every drafted rule is confirmed by you).");
      log("   ([ui] evaluation needs a browser — `npx playwright install chromium` — but only");
      log("   when a run actually reaches a [ui] criterion; nothing else requires it.)");
    }
  } finally {
    prompter?.close();
  }
}
