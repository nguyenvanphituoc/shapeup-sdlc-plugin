// `~/.gemini/commands/{ship,retro,init}.toml` for Gemini CLI slash commands.
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { commandToml } from "./render.mjs";

export const commandsDir = (home) => join(home, ".gemini", "commands");

const SPECS = (rt) => [
  {
    name: "ship",
    description: "Run the full Shape Up harness on a pitch, unattended, with a gate agent answering each gate",
    prompt: "Activate the `building` skill and run it on the following arguments (pass `--host gemini` when calling `init run`). First action: ask the kernel what comes next.\n\nArguments: {{args}}",
  },
  {
    name: "retro",
    description: "File Shape Up feedback as knowledge-base rules, scan the project, research docs, fix or score rules",
    prompt: "Activate the `retro` skill and follow it for the following arguments.\n\nArguments: {{args}}",
  },
  {
    name: "init",
    description: "Set up this project for Shape Up SDLC on Gemini CLI",
    prompt: `Run \`node "${join(rt, "installer", "init-plugin.mjs")}" -d . -y --target gemini\` and report the output.`,
  },
];

export function writeCommands(home, rt) {
  const dir = commandsDir(home);
  mkdirSync(dir, { recursive: true });
  for (const s of SPECS(rt)) {
    writeFileSync(join(dir, `${s.name}.toml`), commandToml(s.name, s.description, s.prompt));
  }
}

export function commandsProblems(home, rt) {
  return SPECS(rt).filter((s) => !existsSync(join(commandsDir(home), `${s.name}.toml`))).map((s) => `command ${s.name}.toml is missing`);
}
