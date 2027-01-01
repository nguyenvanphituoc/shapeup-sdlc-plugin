#!/usr/bin/env node
// SessionStart hook for Antigravity (`agy`): tell the session where this plugin lives.
//
// Antigravity does not expand `${CLAUDE_PLUGIN_ROOT}` in skill text, so a kernel command copied from
// a skill would name a path that does not exist. The root is derived from this file's own location.
// Context only: never decides anything, exits 0 either way.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "../kernel/core/argv.mjs";
import { sessionStartPayload } from "../kernel/core/host.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The context line the session receives. */
export const contextFor = (root) =>
  `shapeup-sdlc-plugin is installed at ${root}. Wherever one of its skills writes \${CLAUDE_PLUGIN_ROOT}, ` +
  `use ${root} instead; that variable is not set on Antigravity. Pass --host antigravity to init run.`;

if (isMain(import.meta.url)) {
  try {
    process.stdout.write(JSON.stringify(sessionStartPayload(contextFor(ROOT), "antigravity")));
  } catch { /* context only: never fail the session */ }
  process.exit(0);
}
