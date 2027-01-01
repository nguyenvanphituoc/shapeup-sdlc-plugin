#!/usr/bin/env node
// Safety spine — PreToolUse hook (v1.2).
//
// The three older hooks guard the PIPELINE (gate order, envelopes, substrates); this one
// guards the MACHINE and the git remote — the substrate everything else sits on. It denies
// the small set of provably destructive operations no harness round (and no standalone
// session) ever legitimately needs:
//   • destructive-fs   — rm -rf on /, ~, $HOME, .., bare * / ., 1-segment absolute paths;
//                        git clean -f with -d/-x and no pathspec
//   • git-destructive  — push --force (--force-with-lease stays allowed), explicit push to
//                        main/master, git reset --hard (a hard discard would take other
//                        slices' unsaved work with it; the slice check restores a failed attempt)
//   • sql-destructive  — DROP TABLE/DATABASE/SCHEMA, TRUNCATE
//   • secret-read      — reader commands (and the Read tool) on .env/*.pem/*.key/ssh keys/
//                        cloud credentials
//   • self-protect     — any write/move/delete touching .shapeup/safety-overrides.json:
//                        the model must never widen its own safety envelope (same principle
//                        as sandbox-guard's active-scope pointer rule)
//
// Deliberately conservative, mirrors the GATE L2 block/sandbox-guard: fail-OPEN on unparseable input
// or an unmatched command (precision over reach — a spine that broke `rm -rf ./build` would
// just get disabled), fail-CLOSED the moment a rule provably matches.
//
// Escape hatch: .shapeup/safety-overrides.json (schema: domain.schema.json#/$defs/
// SafetyOverrides) — human-authored, per-project, auditable. A malformed overrides file is
// treated as ABSENT: the override channel fails closed so a parse error can never disable
// the spine. Every exercised override is logged as a SAFETY-OVERRIDE pathology row —
// overrides stay visible, propose-never-dispose.
//
// Contract: PreToolUse stdin JSON { tool_name, tool_input:{ command | file_path | edits[] }, cwd }.
// Deny via { hookSpecificOutput: { hookEventName, permissionDecision:"deny", permissionDecisionReason } }.

import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, join, basename } from "node:path";
import { logPathology as logPathologyRow } from "./sandbox-guard.mjs";
import { globToRegExp } from "../kernel/core/fence.mjs";
import { isMain } from "../kernel/core/argv.mjs";
import { LOCAL, safetyOverrides, metricsShard } from "../kernel/lib/paths.mjs";

import { runHook, readStdin, settle, projectRoot, isProject } from "./lib/decision.mjs";
import { hostFrom, effectiveHost, denyPayload, allowPayload, normalizePayload } from "../kernel/core/host.mjs";

// --- overrides ---------------------------------------------------------------

export function loadOverrides(cwd) {
  const p = safetyOverrides(cwd);
  if (!existsSync(p)) return null;
  try {
    const o = JSON.parse(readFileSync(p, "utf8"));
    // Fail closed: anything that isn't a well-formed v1 overrides object is ignored.
    if (o?.schema_version !== 1) return null;
    return {
      allow_commands: Array.isArray(o.allow_commands) ? o.allow_commands : [],
      allow_secret_paths: Array.isArray(o.allow_secret_paths) ? o.allow_secret_paths : [],
      note: typeof o.note === "string" ? o.note : "",
    };
  } catch {
    return null;
  }
}

function commandOverridden(cmd, overrides) {
  return (overrides?.allow_commands || []).some((src) => {
    try { return new RegExp(src).test(cmd); } catch { return false; }
  });
}

// --- secret paths --------------------------------------------------------------

const SECRET_PATTERNS = [
  /(^|[\\/])\.env(\.[^\\/]+)?$/i, // .env, .env.local, … (example/sample excluded below)
  /\.pem$/i,
  /\.key$/i,
  /(^|[\\/])id_(rsa|ed25519|ecdsa|dsa)$/i, // private keys only — id_rsa.pub is public
  /(^|[\\/])\.ssh[\\/]/,
  /(^|[\\/])\.aws[\\/]credentials$/,
  /(^|[\\/])credentials\.(json|ya?ml)$/i,
];
const SECRET_EXEMPT = /\.(example|sample|template|dist)$/i;

export function isSecretPath(path, overrides) {
  if (!path || typeof path !== "string") return false;
  const clean = path.replace(/^['"]|['"]$/g, "");
  if (SECRET_EXEMPT.test(clean)) return false;
  if (!SECRET_PATTERNS.some((re) => re.test(clean))) return false;
  if ((overrides?.allow_secret_paths || []).some((g) => globToRegExp(g).test(clean.replace(/^\.\//, "")))) return false;
  return true;
}

// --- Bash command classification ------------------------------------------------

const READER_CMDS = new Set([
  "cat", "head", "tail", "less", "more", "strings", "grep", "rg", "awk", "sed", "cut", "base64", "xxd", "od",
]);

// Readers whose first operand is a pattern or a program, not a file: `sed 's/e.key/x/' f` names no secret.
const PATTERN_FIRST = new Set(["grep", "rg", "awk", "sed"]);

/**
 * The file operands of a reader command. A pattern or script is never a path, so it is never judged as
 * one: the first operand of grep, rg, awk and sed is skipped unless the pattern was given by a flag
 * (`-e`, `--regexp`, `--expression`), whose argument is skipped instead. `-f <file>` names a file the
 * command reads, so that argument stays an operand.
 */
function fileOperands(cmd, args) {
  const out = [];
  let patternGiven = false;
  for (let i = 0; i < args.length; i++) {
    const t = args[i];
    if (/^(--regexp|--expression)$/.test(t) || /^-[a-zA-Z]*e$/.test(t)) { patternGiven = true; i++; continue; }
    if (/^(--file)$/.test(t) || /^-[a-zA-Z]*f$/.test(t)) { patternGiven = true; if (args[i + 1] !== undefined) out.push(args[++i]); continue; }
    if (t.startsWith("-")) continue;
    if (PATTERN_FIRST.has(cmd) && !patternGiven) { patternGiven = true; continue; }
    out.push(t);
  }
  return out;
}

function tokens(segment) {
  return segment.trim().split(/\s+/).filter(Boolean)
    .map((t) => t.replace(/^['"]|['"]$/g, ""));
}

/**
 * The programs a command runs — the executable of each `&&`/`;`/`|` segment, by basename, and
 * nothing else.
 *
 * WHY AN ALLOW ROW NAMES THE PROGRAM. Every permitted Bash call used to be recorded with no subject,
 * so "did this worker ever call the device tool, and was it refused?" had no answer in the ledger:
 * a sub-agent that never tried and one whose call was stopped above this hook left the same rows.
 * The program names answer it. Arguments are never recorded — they are where a secret, a token or a
 * private path would be — and a basename says which tool ran without saying where it lives.
 *
 * A `\`-continued line is joined to the one before it FIRST, before any segment split — a shell
 * reads `cmd \<newline>  --flag x` as one logical line, and so must this. Splitting on the bare
 * newline first (measured, live) read a multi-line `init run` as one "program" per physical line —
 * `node`, then `--slug`, then `--auto-level`, each a flag misread as an executable — which is how
 * a real dispatch and a garbled one produced the same "clean, permitted" shape in the ledger.
 *
 * @param {string} command - The raw Bash command.
 * @returns {(string|null)} Program basenames joined by " | ", in order, duplicates kept; null when
 *   no segment yields one.
 */
export function programsOf(command) {
  if (!command || typeof command !== "string") return null;
  const joined = command.replace(/\\[ \t]*\n/g, " ");
  const names = [];
  for (const segment of joined.split(/\s*(?:\|\||&&|;|\||\n)\s*/).filter(Boolean)) {
    const first = commandTokens(segment)[0];
    if (!first) continue;
    const base = first.replace(/^["']|["']$/g, "").split("/").pop();
    if (base && !/^[({]$/.test(base)) names.push(base.slice(0, 64));
  }
  return names.length ? names.join(" | ") : null;
}

/** Strip leading env assignments and privilege/no-op wrappers to find the real command. */
function commandTokens(segment) {
  const ts = tokens(segment);
  let i = 0;
  while (i < ts.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(ts[i]) || ["sudo", "command", "env", "nohup", "time"].includes(ts[i]))) i++;
  return ts.slice(i);
}

function isDangerousRmTarget(t) {
  if (["/", "/*", "~", "~/", "$HOME", "${HOME}", "..", "../", "*", "."].includes(t)) return true;
  // 1-segment absolute path: /usr, /etc, /Volumes … (multi-segment absolutes stay allowed)
  if (t.startsWith("/") && t.replace(/\/+$/, "").split("/").filter(Boolean).length === 1) return true;
  return false;
}

function classifySegment(segment, overrides) {
  const ts = commandTokens(segment);
  if (ts.length === 0) return null;
  const cmd = basename(ts[0]);

  // destructive-fs: rm with recursive+force on a provably dangerous target
  if (cmd === "rm") {
    const flags = ts.slice(1).filter((t) => t.startsWith("-"));
    const recursive = flags.some((f) => f === "--recursive" || /^-[a-zA-Z]*[rR]/.test(f));
    const force = flags.some((f) => f === "--force" || (/^-[a-zA-Z]*f/.test(f) && !f.startsWith("--")));
    if (recursive && force) {
      const target = ts.slice(1).filter((t) => !t.startsWith("-")).find(isDangerousRmTarget);
      if (target) {
        return { category: "destructive-fs", reason: `\`rm -rf ${target}\` targets a path whose loss is unrecoverable (${target}). Delete a specific project sub-path instead (relative, multi-segment targets like ./build are allowed).` };
      }
    }
  }

  // destructive-fs: git clean -f with -d/-x and no pathspec (wipes the whole untracked tree)
  if (cmd === "git" && ts[1] === "clean") {
    const rest = ts.slice(2);
    const flags = rest.filter((t) => t.startsWith("-"));
    const paths = rest.filter((t) => !t.startsWith("-"));
    const force = flags.some((f) => /^-[a-zA-Z]*f/.test(f) || f === "--force");
    const wide = flags.some((f) => /^-[a-zA-Z]*[dxX]/.test(f));
    if (force && wide && paths.length === 0) {
      return { category: "destructive-fs", reason: "`git clean -f` with -d/-x and no pathspec wipes every untracked file in the tree — including gitignored run-state. Name an explicit pathspec." };
    }
  }

  if (cmd === "git") {
    // git-destructive: force push / push to main
    if (ts[1] === "push") {
      const rest = ts.slice(2);
      if (rest.some((t) => (t === "--force" || t === "-f") )) {
        return { category: "git-destructive", reason: "`git push --force` rewrites remote history. Use --force-with-lease if a forced update is genuinely intended (it is allowed)." };
      }
      const nonFlags = rest.filter((t) => !t.startsWith("-"));
      const ref = nonFlags[1] || "";
      if (nonFlags.length >= 2 && (/^(main|master)$/.test(ref) || /:(main|master)$/.test(ref))) {
        return { category: "git-destructive", reason: `\`git push ${nonFlags[0]} ${ref}\` pushes directly to the default branch. Push the working branch and open a PR (plain \`git push\` of the current branch is allowed).` };
      }
    }
    // git-destructive: hard reset
    if (ts[1] === "reset" && ts.includes("--hard")) {
      return { category: "git-destructive", reason: "`git reset --hard` discards uncommitted work irrecoverably, and other slices may be building in the same tree. Undo only what you changed, by hand with the edit tool: the slice check restores a failed attempt itself (`git reset --soft` is allowed)." };
    }
  }

  // sql-destructive
  if (/\b(DROP\s+(TABLE|DATABASE|SCHEMA)|TRUNCATE(\s+TABLE)?)\b/i.test(segment)) {
    return { category: "sql-destructive", reason: "The command contains a destructive SQL statement (DROP/TRUNCATE). Run schema-destroying SQL yourself, outside the session." };
  }

  // secret-read: a reader command whose argument is a secret path
  if (READER_CMDS.has(cmd)) {
    const secret = fileOperands(cmd, ts.slice(1)).find((t) => isSecretPath(t, overrides));
    if (secret) {
      return { category: "secret-read", reason: `\`${cmd} ${secret}\` reads a secret file. Secrets must not enter the conversation; if this is a false positive, add the path to ${LOCAL}/safety-overrides.json (allow_secret_paths).` };
    }
  }

  // self-protect: any write/move/delete naming the overrides file
  if (segment.includes("safety-overrides.json")) {
    const writer =
      /(^|[^>])>>?(?!&)/.test(segment) || // redirection (>, >>) — but not >&2
      /\btee\b/.test(segment) ||
      /\bsed\s+-[a-zA-Z]*i/.test(segment) ||
      ["rm", "mv", "cp", "truncate"].includes(cmd);
    if (writer) {
      return { category: "self-protect", reason: `The safety-overrides file is human-authored only — the session must never widen (or remove) its own safety envelope. Ask the PO to edit ${LOCAL}/safety-overrides.json.` };
    }
  }

  return null;
}

/** Classify a full Bash command (raw string + each &&/;/|/newline segment).
 *  Returns { deny, category, reason } — deny:false means the spine has nothing to say. */
export function classifyCommand(command, overrides) {
  if (!command || typeof command !== "string") return { deny: false };
  for (const segment of command.split(/\s*(?:\|\||&&|;|\||\n)\s*/).filter(Boolean)) {
    const hit = classifySegment(segment, overrides);
    if (hit) return { deny: true, ...hit };
  }
  return { deny: false };
}

/**
 * The files a command writes through a heredoc (`cat > f <<EOF`, `tee f <<EOF`) that land inside the project and
 * outside the run trace. Heredoc bodies are skipped, so a script that merely contains `<<` or `>` is not read as one.
 * @returns {string[]} The offending targets; [] when there is none, or none can be resolved.
 */
export function heredocWrites(command, cwd, root) {
  const lines = String(command ?? "").split("\n"), hits = [];
  for (let i = 0; i < lines.length; i++) {
    const open = lines[i].match(/(?<!<)<<(?!<)-?\s*(["']?)([A-Za-z_]\w*)\1/);
    if (!open) continue;
    const targets = [
      ...lines[i].matchAll(/(?<![0-9&<>])>{1,2}(?!&)\s*(["']?)([^\s"'<>|;&()]+)\1/g),
      ...lines[i].matchAll(/\btee\s+(?:-\w+\s+)*(["']?)([^\s"'<>|;&()-][^\s"'<>|;&()]*)\1/g),
    ].map((m) => m[2]);
    for (const t of targets) {
      if (t.includes("$") || t.startsWith("/dev/")) continue;
      const abs = resolve(cwd, t);
      if (abs.startsWith(`${root}/`) && !abs.startsWith(`${join(root, LOCAL)}/`)) hits.push(t);
    }
    while (i + 1 < lines.length && lines[i + 1].trim() !== open[2]) i++;
    i++;
  }
  return hits;
}

/** A kernel command only the session driving a run issues; looking at a run (`run status`, `plan check`) is not one. */
const DRIVES_A_RUN = /kernel\/harness\.mjs["']?\s+(init\s+run|order\s+open|gate\s|plan\s+next)/;
const driverFile = (root) => join(root, LOCAL, "run-session");

// --- hook entry ------------------------------------------------------------------

const HOOK_TOOLS = new Set(["Bash", "Read", "Write", "Edit", "MultiEdit", "AskUserQuestion"]);

function extractPaths(toolInput) {
  const paths = [];
  if (toolInput?.file_path) paths.push(toolInput.file_path);
  if (Array.isArray(toolInput?.edits)) {
    for (const e of toolInput.edits) if (e?.file_path) paths.push(e.file_path);
  }
  return paths;
}

async function main() {
  await runHook("safety-spine", async () => {
  const raw = await readStdin();
  let host = hostFrom(process.argv.slice(2));
  let p;
  /** Fail-open, with the reason on the record (hooks/lib/decision.mjs). */
  const allowOut = () => (host === "antigravity" ? { emit: true, payload: allowPayload(host) } : {});
  const defer = (reason, rule, subject = null) => settle({
    verdict: "allow", event: "PreToolUse", tool: p?.tool_name ?? null, cwd: p?.cwd, reason, rule,
    ...(subject ? { subject } : {}), ...allowOut(),
  });
  try { p = JSON.parse(raw || "{}"); }
  catch (e) { settle({ verdict: "error", event: "PreToolUse", reason: `unparseable payload: ${e.message}`, ...allowOut() }); }

  host = effectiveHost(p, host);
  p = normalizePayload(p, host);
  if (!HOOK_TOOLS.has(p.tool_name)) defer(`${p.tool_name ?? "no tool_name"} is not a guarded tool — out of scope`);

  // The envelope and the telemetry shard live at the project root; the shell may be anywhere below
  // it (see `projectRoot`). A relative tool path still means "relative to the shell".
  const cwd = p.cwd || process.cwd();
  const root = projectRoot(cwd);
  const overrides = loadOverrides(root);
  const metricsPath = metricsShard(root);
  // A refusal is answered everywhere, but its telemetry row is filed only in a project that has adopted
  // the loop: this hook fires in every folder the user opens, and a row elsewhere plants a `.shapeup/`
  // trace folder in a project that never ran it. Fail open (keep the row) if the check throws.
  let adopted = true;
  try { adopted = isProject(cwd); } catch { /* keep the row */ }
  const logPathology = (path, event) => { if (adopted) logPathologyRow(path, event); };

  const deny = (category, reason, detail) => {
    logPathology(metricsPath, {
      schema_version: 1,
      at: new Date().toISOString(),
      kind: "pathology",
      pathology: "SAFETY",
      category,
      tool: p.tool_name,
      ...detail,
    });
    settle({
      verdict: "deny", event: "PreToolUse", tool: p.tool_name, cwd: root, rule: category,
      subject: detail?.path ?? detail?.command ?? null, reason,
      payload: denyPayload("PreToolUse", `Safety spine (${category}) — ${reason}`, host),
    });
  };

  // The write fence reads the edit tools. A builder that writes its files through a heredoc goes round it, so while a
  // build is in flight the builder is sent back to the tools the fence can see. Only the builder, only then.
  if (p.tool_name === "Bash" && /(^|:)task-executor$/.test(p.agent_type ?? "") && existsSync(join(root, LOCAL, "active-order"))) {
    const hits = heredocWrites(p.tool_input?.command, cwd, root);
    if (hits.length) deny("heredoc-write", `write ${hits.join(", ")} with the Write or Edit tool: the write fence sees those, and a heredoc goes round it.`, { path: hits[0] });
  }

  // Remember which session drives the run, from the commands only that session issues.
  if (p.tool_name === "Bash" && p.session_id && DRIVES_A_RUN.test(p.tool_input?.command ?? "")) {
    try { mkdirSync(join(root, LOCAL), { recursive: true }); writeFileSync(driverFile(root), String(p.session_id)); } catch { /* the question rule then fails open */ }
  }

  // A run is unattended and never waits for a person: its own session's questions go to the gate agent. Refused only
  // when both facts are on disk — a run is open AND this session is the one driving it — so a pointer a dead run left
  // behind never stops another session from asking.
  if (p.tool_name === "AskUserQuestion") {
    let driver = null;
    try { driver = readFileSync(driverFile(root), "utf8").trim(); } catch { /* nobody has driven a run here */ }
    if (!existsSync(join(root, LOCAL, "active-scope")) || !p.session_id || driver !== String(p.session_id)) defer("this session drives no open run — a question to the user is permitted", "ask-open");
    deny("no-ask", "a run is open and never waits for a person: put the question to the gate agent (`shapeup-sdlc-plugin:gate-agent`), or close the run `escalated` if it cannot go on.", {});
  }

  if (p.tool_name === "Bash") {
    const command = p.tool_input?.command || "";
    const verdict = classifyCommand(command, overrides);
    if (!verdict.deny) defer("command matched no destructive rule — inspected and permitted", "bash-clean", programsOf(command));
    if (commandOverridden(command, overrides)) {
      // Exercised override: allowed, but never invisible.
      logPathology(metricsPath, {
        schema_version: 1,
        at: new Date().toISOString(),
        kind: "pathology",
        pathology: "SAFETY-OVERRIDE",
        category: verdict.category,
        tool: "Bash",
        command: command.slice(0, 200),
        note: overrides?.note || "",
      });
      defer(`${verdict.category} allowed by a human-authored override — permitted, never invisible`, "override");
    }
    deny(verdict.category, verdict.reason, { command: command.slice(0, 200) });
  }

  if (p.tool_name === "Read") {
    const path = p.tool_input?.file_path || "";
    if (isSecretPath(path, overrides)) {
      deny("secret-read", `Read(${path}) targets a secret file. Secrets must not enter the conversation; if this is a false positive, add the path to ${LOCAL}/safety-overrides.json (allow_secret_paths).`, { path });
    }
    defer("read target is not a secret path — inspected and permitted", "read-clean");
  }

  // Write | Edit | MultiEdit — only the self-protect rule; substrates stay sandbox-guard's job.
  const overridesAbs = resolve(safetyOverrides(root));
  const hit = extractPaths(p.tool_input).find((raw) => resolve(cwd, raw) === overridesAbs);
  if (hit) {
    deny("self-protect", `The safety-overrides file is human-authored only — the session must never widen (or remove) its own safety envelope. Ask the PO to edit ${LOCAL}/safety-overrides.json.`, { path: hit });
  }
  defer("write does not touch the safety envelope — inspected and permitted", "write-clean");
  });
}

if (isMain(import.meta.url)) {
  main();
}
