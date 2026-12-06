#!/usr/bin/env node
// SessionStart hook for Codex and the ChatGPT desktop app: tell the session where this plugin lives.
//
// Claude Code writes the plugin root into a skill's text (`${CLAUDE_PLUGIN_ROOT}`); Codex expands no
// variable in a skill, so a kernel command copied from a skill would name a path that does not exist.
// The root is this file's own location, not an environment variable: the hook runs from the installed
// copy, so the path it reports is the copy that will answer. The answer is context only; it never
// decides anything, and a failure here leaves the session as it was (the hook exits 0 either way).
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "../kernel/core/argv.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The context line the session receives. */
export const contextFor = (root) =>
  `shapeup-sdlc-plugin is installed at ${root}. Wherever one of its skills writes \${CLAUDE_PLUGIN_ROOT}, ` +
  `use ${root} instead; that variable is not set on this host.`;

if (isMain(import.meta.url)) {
  try {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: contextFor(ROOT) },
    }));
  } catch { /* context only: never fail the session */ }
  process.exit(0);
}
