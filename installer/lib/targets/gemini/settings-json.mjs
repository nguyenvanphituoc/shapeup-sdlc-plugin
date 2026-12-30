// The hook entries Gemini CLI reads (`~/.gemini/settings.json`), merged and never overwritten.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";

export const settingsFile = (home) => join(home, ".gemini", "settings.json");
export const SOURCE = join("hooks", "gemini-hooks.json");
const TAG = "shapeup-sdlc";

/**
 * Our entries per event, naming the runtime by absolute path.
 * @param {string} rt - The installed runtime (carries `hooks/gemini-hooks.json`).
 * @returns {Object<string, object[]>} Event name → hook groups.
 */
export function ourEntries(rt) {
  const text = readFileSync(join(rt, SOURCE), "utf8").split("${extensionPath}").join(rt.replace(/\\/g, "/"));
  return JSON.parse(text).hooks;
}

const isOurs = (entry) => (entry?.hooks ?? []).some((h) =>
  String(h.name ?? "").startsWith(`${TAG}-`)
  || String(h.command ?? "").includes(`${TAG}/`)
  || /[\\/]\.shapeup-sdlc[\\/]/.test(String(h.command ?? "")),
);

/** Merge our hook entries into a parsed settings object: replace ours, keep every other entry. */
export function mergeHooks(cfg, rt) {
  const hooks = (cfg.hooks = cfg.hooks ?? {});
  for (const [event, groups] of Object.entries(ourEntries(rt))) {
    hooks[event] = [...(hooks[event] ?? []).filter((e) => !isOurs(e)), ...groups];
  }
  return cfg;
}

export function writeHooks(home, rt) {
  const file = settingsFile(home);
  let cfg = {};
  if (existsSync(file)) {
    try { cfg = JSON.parse(readFileSync(file, "utf8")); }
    catch (e) { throw new Error(`${file} is not valid JSON (${e.message}) — refusing to overwrite it`); }
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(mergeHooks(cfg, rt), null, 2) + "\n");
}

export function hooksProblems(home, rt) {
  const file = settingsFile(home);
  if (!existsSync(file)) return [`${file} is missing`];
  if (!existsSync(join(rt, SOURCE))) return [];
  try {
    const have = JSON.parse(readFileSync(file, "utf8")).hooks ?? {};
    const out = [];
    for (const [event, groups] of Object.entries(ourEntries(rt))) {
      const cmds = (have[event] ?? []).flatMap((e) => (e.hooks ?? []).map((h) => h.command));
      for (const g of groups) for (const h of g.hooks) {
        if (!cmds.includes(h.command)) out.push(`settings.json lacks (${event}): ${h.command}`);
      }
    }
    return out;
  } catch { return [`${file} is not valid JSON`]; }
}
