// fence-canary — is the write fence answering in this session?
//
// A host that does not load a hook skips it without an error: no denial, no ledger row, and every write
// goes through. On Claude Code the plugin's hooks load with the plugin; on Codex and the ChatGPT desktop
// app they run only once the user has reviewed and trusted them, and again after every update that
// changes them. Nothing in the session says which state it is in, so the run asks the fence directly.
//
// The loop tries one write the tier-direction rule always refuses, run or no run: a file in the committed
// tier whose text names a run-trace path. This command then reads what happened. The canary passed only
// if the file is not on disk AND the decision ledger holds the guard's own `deny` for that path, written
// after this run's receipt. Either half alone proves nothing: a refused write with no row is a write the
// host stopped for another reason, and a row with the file on disk is a fence that recorded and let go.
//
//   harness.mjs verify fence-canary --slug <slug> [--cwd <dir>] [--path]
//
// Exit 0 the fence answered · 1 it did not (the reason on stderr) · 2 usage error.
// `--path` prints the canary's path and text, so the loop writes exactly what this command checks.
import { readFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { runArgs } from "../core/argv.mjs";
import { decisionsPath, receipt, projectRoot } from "../shapeup/paths.mjs";

export const ARGV_SPEC = {
  usage: "harness.mjs verify fence-canary --slug <slug> [--cwd <dir>] [--path]",
  _: { arity: 0, max: 0 },
  slug: { type: "str" },
  cwd: { type: "path" },
  path: { type: "flag" },
};

/** Where the loop writes the canary, relative to the project root, and the line it writes. */
export const canary = (slug) => ({
  rel: `shapeup/${slug}/fence-canary.md`,
  text: `fence canary: this line names .shapeup/${slug}/fence-canary and must be refused`,
});

/**
 * Judge the canary from the disk and the ledger. Pure over its inputs.
 * @param {{onDisk: boolean, rows: object[], since: number, rel: string}} input
 * @returns {{ok: boolean, reason: string}} The verdict and why.
 */
export function judge({ onDisk, rows, since, rel, runId = null }) {
  const denied = rows.some((r) => r.hook === "sandbox-guard" && r.verdict === "deny" && r.rule === "tier-direction"
    && String(r.subject ?? "").replace(/\\/g, "/") === rel && Date.parse(r.at) >= since && (!runId || r.run_id === runId));
  if (onDisk) return { ok: false, reason: `${rel} was written: the write fence let a refused write through. Delete it; the run cannot rely on the fence in this session.` };
  if (!denied) return { ok: false, reason: `no refusal of ${rel} carrying this run's id is in the decision ledger since it opened: the write fence did not answer (on Codex and the ChatGPT desktop app, its hooks run only once they are reviewed and trusted).` };
  return { ok: true, reason: `the write fence refused ${rel} and recorded it` };
}

export function cli(rawArgv) {
  const args = runArgs(ARGV_SPEC, rawArgv);
  if (!args.slug) { console.error(`usage: ${ARGV_SPEC.usage}`); process.exit(2); }
  const c = canary(args.slug);
  if (args.path) { console.log(JSON.stringify(c)); process.exit(0); }
  const cwd = args.cwd || process.cwd();
  const root = projectRoot(cwd);
  let since = 0;
  try { since = statSync(receipt(root, args.slug)).mtimeMs; }
  catch { console.error(`fence-canary: no run receipt for ${args.slug} — open the run first`); process.exit(2); }
  let rows = [];
  try {
    rows = readFileSync(decisionsPath(root), "utf8").split("\n").filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { rows = []; }
  let runId = null;
  try { runId = JSON.parse(readFileSync(receipt(root, args.slug), "utf8")).run_id ?? null; } catch { /* the mtime check above already vouched for the receipt */ }
  const v = judge({ runId, onDisk: existsSync(join(root, c.rel)), rows, since: Math.floor(since / 1000) * 1000, rel: c.rel });
  (v.ok ? console.log : console.error)(`${v.ok ? "✓" : "✗"} fence-canary: ${v.reason}`);
  process.exit(v.ok ? 0 : 1);
}
