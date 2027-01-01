// Host seam — what differs between the agent harnesses a hook can run under.
//
// A hook reads one payload shape and answers in one decision shape. Which shape is a property of the
// harness, so it is named explicitly on the hook's command line (`--host <name>`) rather than guessed
// from the payload: a payload the hook does not recognise must not silently switch enforcement off.
// A hook with no `--host` is a Claude Code hook, which is what every command written before this
// seam existed is.

export const HOSTS = Object.freeze(["claude", "codex", "antigravity"]);
export const DEFAULT_HOST = "claude";

// Tool names only one harness sends. `Bash`, `Edit`, `Write` and `Agent` are not here: Codex reports its
// shell as `Bash` and accepts `Edit`/`Write`/`Agent` as matcher aliases, so those names say nothing about
// which host sent them. A name in this table under the other host means the hook was wired for the
// wrong host (a host that reads both plugin manifests can load either hooks file).
const OWNED_TOOLS = Object.freeze({
  claude: ["MultiEdit", "Read", "Skill"],
  codex: ["apply_patch", "shell", "local_shell", "exec_command", "container.exec", "spawn_agent"],
  antigravity: ["run_command", "write_file", "edit_file", "read_file", "invoke_subagent", "ask_question"],
});

/** Read the tool name from either the flat hook payload or Antigravity's `toolCall.name`. */
const toolNameOf = (payload) =>
  typeof payload?.tool_name === "string"
    ? payload.tool_name
    : typeof payload?.toolCall?.name === "string"
      ? payload.toolCall.name
      : null;

/**
 * Read `--host <name>` / `--host=<name>` from an argv.
 * @param {string[]} argv - The hook's own arguments.
 * @returns {string} A known host name; an unknown or absent value yields the default.
 */
export function hostFrom(argv = []) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = a === "--host" ? argv[i + 1] : a.startsWith("--host=") ? a.slice(7) : undefined;
    if (v !== undefined) return HOSTS.includes(v) ? v : DEFAULT_HOST;
  }
  return DEFAULT_HOST;
}

/**
 * Drop `--host` and its value from an argv, so a subcommand's own parser never sees it.
 * @param {string[]} argv - Arguments possibly carrying the host flag.
 * @returns {string[]} The same arguments without it.
 */
export function withoutHost(argv = []) {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--host") { i++; continue; }
    if (argv[i].startsWith("--host=")) continue;
    out.push(argv[i]);
  }
  return out;
}

/**
 * Does this payload belong to a different host than the one the hook was told to expect?
 * @param {object} payload - The parsed hook payload.
 * @param {string} host - The declared host.
 * @returns {string|null} A reason when the payload names another host's tool, else null.
 */
export function hostMismatch(payload, host) {
  const tool = toolNameOf(payload);
  if (typeof tool !== "string") return null;
  for (const [other, names] of Object.entries(OWNED_TOOLS)) {
    if (other !== host && names.includes(tool)) {
      return `payload tool \`${tool}\` belongs to host \`${other}\`, but this hook was declared \`--host ${host}\``;
    }
  }
  return null;
}

/**
 * Is this a Codex `spawn_agent` call? Codex reports the tool under its namespace with no separator: plain
 * `spawn_agent` for the first multi-agent version, `collaborationspawn_agent` for the second (the default
 * for current models), and another prefix when the namespace is configured.
 * @param {string} tool - The payload's `tool_name`.
 * @returns {boolean} True for any name ending in `spawn_agent`.
 */
export const isCodexSpawn = (tool) => typeof tool === "string" && /spawn_agent$/.test(tool);

/**
 * The host a payload is judged as. A payload naming a tool only the other host sends is judged as that
 * host's: answering it with the declared host's reader would let the guard wave it through, and both
 * hosts read the same deny shape, so judging it is always the safer direction.
 * @param {object} payload - The parsed hook payload.
 * @param {string} host - The declared host.
 * @returns {string} The host whose reader applies.
 */
export function effectiveHost(payload, host) {
  const tool = toolNameOf(payload);
  if (typeof tool !== "string") return host;
  if (isCodexSpawn(tool)) return "codex";
  for (const [other, names] of Object.entries(OWNED_TOOLS)) if (names.includes(tool)) return other;
  return host;
}

/**
 * The deny answer, in the shape the host reads.
 * @param {string} event - The hook event name, e.g. `PreToolUse`.
 * @param {string} reason - The explanation shown to the model.
 * @param {string} [host] - The declared host.
 * @returns {object} The JSON object the hook prints.
 */
export function denyPayload(event, reason, host = DEFAULT_HOST) {
  if (host === "antigravity") {
    return { decision: "deny", reason, systemMessage: reason };
  }
  return {
    hookSpecificOutput: {
      hookEventName: event,
      permissionDecision: "deny",
      permissionDecisionReason: reason,
    },
  };
}

/**
 * The allow answer for hosts that require JSON on stdout for every hook exit.
 * @param {string} [host] - The declared host.
 * @returns {object|null} A JSON object for Antigravity, or null for hosts that expect empty stdout on allow.
 */
export function allowPayload(host = DEFAULT_HOST) {
  return host === "antigravity" ? { decision: "allow" } : null;
}

/**
 * The SessionStart / context-injection output shape for a host.
 * @param {string} text - Context text shown to the session.
 * @param {string} [host] - The declared host.
 * @returns {object} The JSON object the hook prints.
 */
export function sessionStartPayload(text, host = DEFAULT_HOST) {
  if (host === "antigravity") {
    return {
      decision: "allow",
      hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text },
    };
  }
  return {
    hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text },
  };
}

// ---- Codex payloads -------------------------------------------------------------------------
// Shapes read from the Codex CLI's own source (the hook schema and the tool handlers): the shell is
// reported as `Bash` with `tool_input.command` a string; `apply_patch` carries the whole patch text in
// `tool_input.command`; `spawn_agent` carries the model's own arguments (`message`, `agent_type`,
// `model`, `task_name`), and its `tool_response` is a JSON text naming the agent it started. Older
// shell names and an argv command are still read, so an older CLI is judged rather than waved through.

/**
 * Every file an `apply_patch` envelope touches, with the text it adds.
 * @param {string} patch - The patch text (`*** Begin Patch` … `*** End Patch`).
 * @returns {Array<{path: string, content: string, op: string}>} One entry per file section; a move
 *   yields the destination too; `content` is the concatenated `+` lines of the section.
 */
export function parsePatch(patch) {
  const out = [];
  let cur = null;
  for (const line of String(patch ?? "").split(/\r?\n/)) {
    const m = line.match(/^\*\*\* (Add|Update|Delete) File:\s*(.+?)\s*$/);
    if (m) { cur = { path: m[2], content: "", op: m[1].toLowerCase() }; out.push(cur); continue; }
    const mv = line.match(/^\*\*\* Move to:\s*(.+?)\s*$/);
    if (mv) { cur = { path: mv[1], content: "", op: "move" }; out.push(cur); continue; }
    if (line.startsWith("*** ")) { cur = null; continue; }
    if (cur && line.startsWith("+")) cur.content += (cur.content ? "\n" : "") + line.slice(1);
  }
  return out;
}

/** An argv `["bash", "-lc", "<script>"]` is judged as the script; any other argv as its joined words. */
function shellScript(argv) {
  const i = argv.findIndex((a) => /^-[a-z]*c$/.test(a));
  return /(^|\/)(ba|z|da|k)?sh$/.test(String(argv[0])) && i > 0 && typeof argv[i + 1] === "string" ? argv[i + 1] : argv.join(" ");
}

const CODEX_SHELL = new Set(["shell", "local_shell", "exec_command", "container.exec"]);

/**
 * Put a payload into the shape the hook logic reads. A Claude payload comes back untouched; a Codex
 * `apply_patch` becomes a multi-file edit and a Codex shell call becomes a `Bash` call; Antigravity
 * (`agy`) `toolCall` / flat payloads map to the same canonical shapes.
 * @param {object} payload - The parsed hook payload.
 * @param {string} host - The declared host.
 * @returns {object} The payload to judge.
 */
export function normalizePayload(payload, host) {
  if (!payload || typeof payload !== "object") return payload;
  if (host === "antigravity") {
    const tool = toolNameOf(payload);
    const rawArgs = payload.toolCall?.args ?? payload.tool_input;
    const ti = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
    const cwd = payload.cwd || payload.workspace || process.env.ANTIGRAVITY_CWD || undefined;
    const base = { ...payload, ...(cwd ? { cwd } : {}) };
    if (tool === "run_command") {
      return { ...base, tool_name: "Bash", host_tool: tool, tool_input: { ...ti, command: ti.CommandLine ?? ti.command } };
    }
    if (tool === "write_file") {
      return {
        ...base, tool_name: "Write", host_tool: tool,
        tool_input: { ...ti, file_path: ti.Path ?? ti.file_path ?? ti.path, content: ti.Content ?? ti.content },
      };
    }
    if (tool === "edit_file") {
      const fp = ti.Path ?? ti.file_path ?? ti.path;
      if (Array.isArray(ti.Edits)) {
        const edits = ti.Edits.map((e) => ({ file_path: fp, old_string: e?.Target ?? e?.old_string, new_string: e?.Replacement ?? e?.new_string }));
        return { ...base, tool_name: "MultiEdit", host_tool: tool, tool_input: { ...ti, file_path: fp, edits } };
      }
      return {
        ...base, tool_name: "Edit", host_tool: tool,
        tool_input: { ...ti, file_path: fp, old_string: ti.Target ?? ti.old_string, new_string: ti.Replacement ?? ti.new_string },
      };
    }
    if (tool === "read_file") {
      return { ...base, tool_name: "Read", host_tool: tool, tool_input: { ...ti, file_path: ti.Path ?? ti.file_path ?? ti.path } };
    }
    if (tool === "ask_question") {
      return { ...base, tool_name: "AskUserQuestion", host_tool: tool };
    }
    if (tool === "invoke_subagent") {
      const prompt = typeof ti.Prompt === "string" ? ti.Prompt
        : typeof ti.prompt === "string" ? ti.prompt
        : typeof ti.message === "string" ? ti.message : "";
      return {
        ...base, tool_name: "Agent", host_tool: tool,
        tool_input: {
          prompt,
          subagent_type: ti.TypeName ?? ti.subagent_type ?? ti.agent_name ?? ti.name ?? "default",
          model: ti.Model ?? ti.model,
        },
      };
    }
    return base;
  }
  if (host !== "codex") return payload;
  const tool = payload.tool_name;
  if (tool === "apply_patch") {
    const edits = parsePatch(payload.tool_input?.command ?? payload.tool_input?.input ?? payload.tool_input?.patch)
      .map((f) => ({ file_path: f.path, new_string: f.content }));
    return { ...payload, tool_name: "MultiEdit", tool_input: { edits }, host_tool: tool };
  }
  if (CODEX_SHELL.has(tool) || (tool === "Bash" && Array.isArray(payload.tool_input?.command))) {
    const c = payload.tool_input?.command ?? payload.tool_input?.cmd;
    return { ...payload, tool_name: "Bash", tool_input: { ...payload.tool_input, command: Array.isArray(c) ? shellScript(c) : c }, host_tool: tool };
  }
  if (isCodexSpawn(tool)) {
    const ti = payload.tool_input && typeof payload.tool_input === "object" ? payload.tool_input : {};
    const prompt = typeof ti.message === "string" ? ti.message
      : Array.isArray(ti.items) ? ti.items.map((i) => (typeof i?.text === "string" ? i.text : "")).join("\n") : "";
    let response = payload.tool_response;
    if (typeof response === "string") { try { response = JSON.parse(response); } catch { response = {}; } }
    return {
      ...payload, tool_name: "Agent", host_tool: tool,
      tool_input: { prompt, subagent_type: ti.agent_type ?? "default", model: ti.model, task_name: ti.task_name },
      ...(payload.tool_response !== undefined ? { tool_response: response && typeof response === "object" ? response : {} } : {}),
    };
  }
  return payload;
}
