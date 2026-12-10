// t0 — Shape Up's T0 witness: the scope contract layout, where its fixtures and substrate sit, where a
// scope's verdict lands, and the ratchet names, handed to the T0 mechanism in `../core/t0.mjs`.
//
// Usage:  node "${CLAUDE_PLUGIN_ROOT}/kernel/harness.mjs" verify t0 <scope-contract.md | plan.md --slice S> --round N --attempt M [--cwd <dir>] [--out <dir>] [--no-ratchet]
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as core from "../core/t0.mjs";
import { parsePlan, planProblems, hasSlices, sliceIds, sliceContract } from "../shapeup/plan.mjs";
import { SCOPE_CONTRACT } from "../shapeup/contracts.mjs";
import { snapshot, restore, keptRef } from "../shapeup/ratchet.mjs";
import { runIdFromRoot, localRoot, projectProfile } from "../shapeup/paths.mjs";
import { selectRules, hasTable } from "../shapeup/kb.mjs";
import { runChecks } from "../shapeup/checks.mjs";

/**
 * The feature slug a scope contract belongs to, from its path.
 *
 * Scope contracts live at `shapeup/<slug>/scopes/<id>.md`, so the slug is the segment two levels
 * above the file (or the one above `plan.md`, the lean run's single contract). Derived rather than flagged because every caller already names the contract, and
 * a second way to say the same thing is a second thing to get wrong.
 *
 * @param {string} contractPath - Path to the scope contract, absolute or relative.
 * @returns {string} The slug, or "" when the path does not have the expected shape — in which case
 *   the caller's `--out` is the only sensible answer and its absence is a usage error.
 */
function slugFromContractPath(contractPath) {
  const parts = String(contractPath).split(/[/\\]/);
  const i = parts.lastIndexOf("scopes");
  if (i > 0) return parts[i - 1];
  // The lean run's plan is the one scope contract and sits directly under the slug: `shapeup/<slug>/plan.md`.
  return parts.length > 1 && parts.at(-1) === "plan.md" ? parts.at(-2) : "";
}


/** A five-table plan holds one contract per slice; every other contract file is read as it always was. */
function loadUnit(contractPath, args, readScopeContract) {
  let md = null;
  try { md = readFileSync(resolve(args.cwd || process.cwd(), contractPath), "utf8"); } catch { /* the plain reader reports it */ }
  const plan = md === null ? null : parsePlan(md);
  if (!plan || !hasSlices(plan)) return args.slice ? { error: `--slice names a slice and ${contractPath} has no Slices table` } : readScopeContract();
  if (!args.slice) return { error: `${contractPath} is a plan with slices: name one with --slice (${sliceIds(plan).join(", ")})` };
  const problems = planProblems(md);
  if (problems.length) return { error: `the plan is not well formed, so no slice of it can be witnessed: ${problems.map((p) => p.detail).join("; ")}` };
  const contract = sliceContract(plan, args.slice);
  return contract ? { contract } : { error: `no slice "${args.slice}" in the plan (${sliceIds(plan).join(", ")})` };
}

const PROFILE = {
  spec: SCOPE_CONTRACT,
  load: loadUnit,
  slugFromPath: slugFromContractPath,
  // WHERE THE VERDICT LANDS: the run trace (local tier), never beside the committed scope contract. The
  // tier split moved scope contracts to the committed tier, so a default derived from the contract's own
  // location silently followed them — verdicts and trial rows were written where the only reader (the
  // probe that asks which scopes are green) never looked, and a real green was invisible. `--out` still wins.
  outRoot: localRoot,
  profilePath: projectProfile,
  unit: (c) => ({ id: c.scope_id, fixtures: c.e2e_verification_fixtures, dbProbe: c.db_probe, substrate: c.allowed_file_substrate }),
  runIdFromRoot,
  ratchet: { snapshot, restore, keptRef },
  // The `check` rules the build worker's table loads, run over the fixtures the scope declared.
  ruleChecks: ({ cwd, slug, fixtures }) => {
    if (!hasTable(cwd, "task-executor")) return [];
    const { checks } = selectRules({ cwd, reader: "task-executor", facts: { operation: ["execute", "fix"] } });
    return runChecks(checks, { fixtures });
  },
};

export const ARGV_SPEC = core.ARGV_SPEC;
/** Run the T0 evidence layer for one attempt and write the verdict artifact the judge cites. */
export const cli = (rawArgv) => core.cli(rawArgv, PROFILE);
