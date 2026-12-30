// Turning shipped Claude-shaped files into Gemini CLI-shaped ones. Pure functions of text.

/** The skill files that spell the plugin root with a variable Gemini CLI does not expand. */
export const ROOT_FILES = [
  "skills/building/SKILL.md",
  "skills/building/resources/gemini.md",
  "skills/building/resources/intake/open-run.md",
  "skills/init/SKILL.md",
];

export const rootVar = "${CLAUDE_PLUGIN_ROOT}";

const TOOL_MAP = Object.freeze({
  Read: ["read_file"],
  Write: ["write_file"],
  Edit: ["replace"],
  MultiEdit: ["replace"],
  Bash: ["run_shell_command"],
  Grep: ["grep_search"],
  Glob: ["glob", "list_directory"],
});

/**
 * Replace the plugin-root variable with the runtime's absolute path, and stamp the file.
 * @param {string} text - A skill file as shipped.
 * @param {string} runtimeRoot - Absolute path of the installed runtime.
 * @param {string} version - Plugin version, for the stamp `init --check` compares.
 * @returns {string} The rendered text.
 */
export function renderRoot(text, runtimeRoot, version) {
  return text.split(rootVar).join(runtimeRoot) + `\n<!-- rendered by shapeup-sdlc ${version} -->\n`;
}

/** The version a rendered file was stamped with, or null. */
export const stampOf = (text) => text.match(/<!-- rendered by shapeup-sdlc (\S+) -->\s*$/)?.[1] ?? null;

/** Split `---\nkey: value\n---\nbody` into a flat frontmatter map and the body. */
export function splitFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (kv) { key = kv[1]; meta[key] = kv[2]; }
    else if (key && /^\s+-\s+/.test(line)) meta[key] = (meta[key] ? meta[key] + "," : "") + line.replace(/^\s+-\s+/, "");
  }
  return { meta, body: m[2] };
}

/** Map Claude tool names to Gemini CLI tool names, always including `activate_skill`. */
export function geminiTools(rawTools = "") {
  const out = new Set();
  for (const t of String(rawTools).split(",").map((s) => s.trim()).filter(Boolean)) {
    const mapped = TOOL_MAP[t];
    if (mapped) for (const m of mapped) out.add(m);
  }
  out.add("activate_skill");
  return [...out];
}

/**
 * A sub-agent definition in Gemini CLI's Markdown form (`.gemini/agents/<name>.md`), rendered
 * from a shipped Claude agent file. Gemini CLI does not preload skills via frontmatter, so the
 * instruction tells the worker to call `activate_skill` and attest via the kernel first.
 * @param {string} md - The agent file as shipped.
 * @param {string} [kernel] - Absolute path of the installed `kernel/harness.mjs`.
 * @returns {{name: string, content: string}} The agent name and its rendered Markdown.
 */
export function agentMd(md, kernel) {
  const { meta, body } = splitFrontmatter(md);
  const skills = (meta.skills ?? "").split(",").filter(Boolean);
  const tools = geminiTools(meta.tools);
  const attest = kernel && skills.length
    ? ` Then run \`node "${kernel}" attest skill ${skills[0]} --order <the order path you were given>\` once, before any other work.`
    : "";
  const load = skills.length
    ? `Before anything else, call \`activate_skill\` with \`${skills[0]}\` and follow it.${attest}\n\n`
    : "";
  const fm = [
    "---",
    `name: ${meta.name}`,
    `description: ${JSON.stringify(meta.description ?? meta.name)}`,
    "kind: local",
    "tools:",
    ...tools.map((t) => `  - ${t}`),
    "---",
  ].join("\n");
  return { name: meta.name, content: `${fm}\n\n${load}${body.trim()}\n` };
}

/**
 * Render a Gemini CLI custom slash command TOML (`~/.gemini/commands/<name>.toml`).
 * @param {string} name - Command name (e.g. `ship`, `retro`, `init`).
 * @param {string} description - Short description.
 * @param {string} prompt - Prompt template, may contain `{{args}}`.
 * @returns {string} TOML content.
 */
export function commandToml(name, description, prompt) {
  void name;
  return `description = ${JSON.stringify(description)}\nprompt = '''\n${prompt.trim()}\n'''\n`;
}

/**
 * Project-level Gemini CLI policy TOML allowing only the harness kernel entry point without prompts.
 * @returns {string} TOML content.
 */
export function policyToml() {
  return [
    "# Managed by shapeup-sdlc — allows the harness kernel script without interactive prompts.",
    "[[rule]]",
    'toolName = "run_shell_command"',
    'argsPattern = "node \\".*/kernel/harness\\\\.mjs\\""',
    'decision = "allow"',
    'modes = ["default", "auto_edit"]',
    "priority = 500",
    "",
  ].join("\n");
}
