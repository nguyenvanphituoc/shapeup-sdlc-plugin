#!/usr/bin/env node
// harness kb score — whether the knowledge base is making later runs go better, from the project's own records.
//
//   harness.mjs kb score [--last <runs>] [--window <runs>] [--cwd <dir>]
//
// Writes nothing and needs no run. It reads the cross-run index and the effect rows on this machine and the rule table,
// and answers per failure class (did runs that had a rule for it have it less often?), for the health of the runs
// over time, and per rule (which cannot be scored, and why). A verdict needs runs on both sides of its comparison;
// without them it says `too-few-runs` and what it needs. It is observational: read "holding" as "consistent with
// the rule working", never as proof.
// Exit 0 always: a project with no runs yet gets an empty score, not a refusal.
import { resolve } from "node:path";
import { runArgs } from "../core/argv.mjs";
import { score } from "../shapeup/score.mjs";

export const ARGV_SPEC = {
  usage: "harness.mjs kb score [--last <runs>] [--window <runs>] [--cwd <dir>]",
  _: { arity: 0, max: 0, name: "(no positional operands)" },
  last: { type: "int", min: 1 }, window: { type: "int", min: 1 }, cwd: { type: "path" },
};

export function cli(rawArgv) {
  const args = runArgs(ARGV_SPEC, rawArgv);
  console.log(JSON.stringify(score(resolve(args.cwd || process.cwd()), { last: args.last, window: args.window }), null, 2));
  process.exit(0);
}
