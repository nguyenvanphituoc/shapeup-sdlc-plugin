// The hook entries Codex reads (`~/.codex/hooks.json`), merged and never overwritten. They are read from
// the plugin's own `hooks/codex-hooks.json`, the file a Codex plugin install loads, so the two ways of
// installing on Codex can never wire different guards. That file names the plugin root as `${PLUGIN_ROOT}`;
// a user-level hooks file has no plugin root, so it is replaced with the installed runtime's path.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";

export const hooksFile = (home) => join(home, ".codex", "hooks.json");
export const SOURCE = join("hooks", "codex-hooks.json");
const TAG = "shapeup-sdlc";

/**
 * Our entries per event, naming the runtime by absolute path.
 * @param {string} rt - The installed runtime (it carries `hooks/codex-hooks.json`).
 * @returns {Object<string, object[]>} Event name → hook groups.
 */
export function ourEntries(rt) {
  const text = readFileSync(join(rt, SOURCE), "utf8").split("${PLUGIN_ROOT}").join(rt.replace(/\\/g, "/"));
  return JSON.parse(text).hooks;
}

const isOurs = (entry) => (entry?.hooks ?? []).some((h) => String(h.command ?? "").includes(`${TAG}/`) || /[\\/]\.shapeup-sdlc[\\/]/.test(String(h.command ?? "")));

/** Merge our entries into a parsed hooks file: replace ours, keep every other entry. */
export function mergeHooks(cfg, rt) {
  const hooks = (cfg.hooks = cfg.hooks ?? {});
  for (const [event, groups] of Object.entries(ourEntries(rt))) {
    hooks[event] = [...(hooks[event] ?? []).filter((e) => !isOurs(e)), ...groups];
  }
  return cfg;
}

export function writeHooks(home, rt) {
  const file = hooksFile(home);
  let cfg = {};
  if (existsSync(file)) {
    try { cfg = JSON.parse(readFileSync(file, "utf8")); }
    catch (e) { throw new Error(`${file} is not valid JSON (${e.message}) — refusing to overwrite it`); }
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(mergeHooks(cfg, rt), null, 2) + "\n");
}

export function hooksProblems(home, rt) {
  const file = hooksFile(home);
  if (!existsSync(file)) return [`${file} is missing`];
  if (!existsSync(join(rt, SOURCE))) return []; // no runtime yet: the runtime step reports that
  try {
    const have = JSON.parse(readFileSync(file, "utf8")).hooks ?? {};
    const out = [];
    for (const [event, groups] of Object.entries(ourEntries(rt))) {
      const cmds = (have[event] ?? []).flatMap((e) => (e.hooks ?? []).map((h) => h.command));
      for (const g of groups) for (const h of g.hooks) if (!cmds.includes(h.command)) out.push(`hooks.json lacks (${event}): ${h.command}`);
    }
    return out;
  } catch { return [`${file} is not valid JSON`]; }
}
