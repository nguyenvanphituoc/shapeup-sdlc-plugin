#!/usr/bin/env node
// hunt — CLI subcommand `harness.mjs verify hunt --slug <slug> [--stamp] [--cwd <dir>]`.
//
// Reads `results/hunt.json`, `qa/hunt-report.md`, `qa/evidence/*` and `seed-log.jsonl` directly off
// disk. `--stamp` fills missing sha256 values on evidence entries before verifying.
// EXIT CODES: 0 ok · 1 problems found · 2 usage
import { runArgs } from "../core/argv.mjs";
import { verifyHunt, stampHuntEvidence } from "../shapeup/hunt.mjs";

export const ARGV_SPEC = {
  usage: "harness.mjs verify hunt --slug <slug> [--stamp] [--strict] [--cwd <dir>]",
  _: { arity: 0, max: 0, name: "(no positional operands)" },
  slug: { type: "str", required: true },
  stamp: { type: "flag" },
  strict: { type: "flag" },
  cwd: { type: "path" },
};

export function cli(rawArgv) {
  const args = runArgs(ARGV_SPEC, rawArgv);
  const cwd = args.cwd || process.cwd();
  const stamped = args.stamp ? stampHuntEvidence(cwd, args.slug).stamped : 0;
  // Matches GATE H / GATE L4: required automatically on structured profiles, or when `--strict` is passed.
  const res = verifyHunt(cwd, args.slug, { strictEvidence: !!args.strict });
  console.log(JSON.stringify({ ...res, ...(args.stamp ? { stamped } : {}) }, null, 2));
  process.exit(res.ok ? 0 : 1);
}
