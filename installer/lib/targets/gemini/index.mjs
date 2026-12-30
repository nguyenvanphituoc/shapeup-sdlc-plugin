// The Gemini CLI target: versioned runtime under `~/.shapeup-sdlc/<version>/`, hooks merged into
// `~/.gemini/settings.json`, rendered subagents under `~/.gemini/agents/`, skills under `~/.gemini/skills/`,
// slash commands under `~/.gemini/commands/`, and in the project `GEMINI.md` (`@AGENTS.md`) plus
// `.gemini/policies/shapeup-sdlc.toml`.
import { homedir } from "node:os";
import { installRuntime, installSkills, runtimeProblems, runtimeDir, readVersion } from "./runtime.mjs";
import { writeHooks, hooksProblems } from "./settings-json.mjs";
import { writeAgents, agentsProblems } from "./agents-md.mjs";
import { writeCommands, commandsProblems } from "./commands-toml.mjs";
import { geminiImportStep, geminiPolicyStep } from "./gemini-md.mjs";

const homeOf = (ctx) => ctx.home ?? process.env.SHAPEUP_HOME_DIR ?? homedir();

const runtimeStep = {
  id: "gemini-runtime",
  plan(ctx) {
    const home = homeOf(ctx);
    return [{
      op: "run",
      describe: `copy the runtime to ${runtimeDir(home, readVersion(ctx.pkgRoot))} and install skills under ${home}/.gemini/skills`,
      fn: () => {
        const { rt } = installRuntime({ pkgRoot: ctx.pkgRoot, home });
        installSkills({ home, rt });
        console.log(`  [gemini] runtime installed at ${rt}`);
      },
    }];
  },
  check: (ctx) => { const p = runtimeProblems({ pkgRoot: ctx.pkgRoot, home: homeOf(ctx) }); return { ok: !p.length, problems: p }; },
};

const hooksStep = {
  id: "gemini-hooks",
  plan(ctx) {
    const home = homeOf(ctx);
    const rt = runtimeDir(home, readVersion(ctx.pkgRoot));
    return [{
      op: "run",
      describe: `merge the plugin's Gemini CLI hooks into ${home}/.gemini/settings.json`,
      fn: () => {
        writeHooks(home, rt);
        console.log(`  [gemini] hooks merged into ${home}/.gemini/settings.json`);
      },
    }];
  },
  check: (ctx) => { const home = homeOf(ctx); const p = hooksProblems(home, runtimeDir(home, readVersion(ctx.pkgRoot))); return { ok: !p.length, problems: p }; },
};

const agentsStep = {
  id: "gemini-agents",
  plan(ctx) {
    const home = homeOf(ctx);
    const rt = runtimeDir(home, readVersion(ctx.pkgRoot));
    return [{ op: "run", describe: `write the worker definitions into ${home}/.gemini/agents/`, fn: () => writeAgents(home, rt) }];
  },
  check: (ctx) => { const home = homeOf(ctx); const p = agentsProblems(home, runtimeDir(home, readVersion(ctx.pkgRoot))); return { ok: !p.length, problems: p }; },
};

const commandsStep = {
  id: "gemini-commands",
  plan(ctx) {
    const home = homeOf(ctx);
    const rt = runtimeDir(home, readVersion(ctx.pkgRoot));
    return [{ op: "run", describe: `write the slash commands into ${home}/.gemini/commands/`, fn: () => writeCommands(home, rt) }];
  },
  check: (ctx) => { const home = homeOf(ctx); const p = commandsProblems(home, runtimeDir(home, readVersion(ctx.pkgRoot))); return { ok: !p.length, problems: p }; },
};

export const geminiInstalled = {
  name: "gemini",
  steps: () => [geminiImportStep, geminiPolicyStep],
  next: [
    "   Next: open Gemini CLI in this directory and run /ship \"<your idea>\".",
    "   For unattended runs, pass `--approval-mode=auto_edit` (the policy grants only kernel/harness.mjs).",
  ],
};

export const gemini = {
  name: "gemini",
  steps: () => [runtimeStep, hooksStep, agentsStep, commandsStep, geminiImportStep, geminiPolicyStep],
  next: [
    "   Next: open Gemini CLI in this directory and run /ship \"<your idea>\".",
    "   For unattended runs, pass `--approval-mode=auto_edit` (the policy grants only kernel/harness.mjs).",
    "   (Gemini CLI support is experimental and its hook payloads have not yet been recorded from a live session: see SECURITY.md.)",
  ],
};
