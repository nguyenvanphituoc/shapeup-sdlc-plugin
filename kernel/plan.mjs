#!/usr/bin/env node
// PLAN — `plan check`: read the one planning artifact and say what is wrong with it.
//
//   harness.mjs plan check --slug <slug> [--cwd <dir>] [--breadboard <path>]
//   harness.mjs plan trace --slug <slug> --round <n> [--cwd <dir>]   the verdict, by slice, and the ungraded cases
//
// EXIT CODES  0 well formed · 1 problems (JSON on stdout names the rule each breaks) · 2 usage
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runArgs } from "./core/argv.mjs";
import { sharedRoot, breadboard as stagedBreadboard, resultsDir } from "./shapeup/paths.mjs";
import { planProblems, parsePlan, openRisks, traceVerdict } from "./shapeup/plan.mjs";

export const ARGV_SPEC = {
  usage: "harness.mjs plan <check|trace> --slug <slug> [--cwd <dir>] [--breadboard <path>] [--round <n>]",
  _: { arity: 1, max: 1, name: "check | trace" },
  round: { type: "int", min: 1 },
  cwd: { type: "path" }, slug: { type: "str", required: true }, breadboard: { type: "path" },
};

const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return null; } };

/** The breadboard of a run: the copy staged when it opened, else the committed one; null when the pitch has none. */
export const readBreadboard = (cwd, slug) => read(stagedBreadboard(cwd, slug)) ?? read(join(sharedRoot(cwd, slug), "shaping", "breadboard.md"));

export function cli(rawArgv) {
  const args = runArgs(ARGV_SPEC, rawArgv);
  const cwd = args.cwd || process.cwd();
  const root = sharedRoot(cwd, args.slug);
  const md = read(join(root, "plan.md"));
  if (!["check", "trace"].includes(args._[0])) { console.error(ARGV_SPEC.usage); process.exit(2); }
  if (md === null) {
    console.log(JSON.stringify({ ok: false, problems: [{ rule: "no-plan", detail: "there is no plan.md for this slug" }] }, null, 2));
    process.exit(1);
  }
  if (args._[0] === "trace") {
    const result = read(join(resultsDir(cwd, args.slug), `evaluate-r${args.round ?? 1}.json`));
    if (result === null) { console.error(`plan trace: no results/evaluate-r${args.round ?? 1}.json`); process.exit(2); }
    let verdict; try { verdict = JSON.parse(result).verdict; } catch { console.error("plan trace: the result is not JSON"); process.exit(2); }
    const traced = traceVerdict(parsePlan(md), verdict);
    console.log(JSON.stringify({ ok: !traced.ungraded.length, overall: verdict?.overall ?? null, ...traced }, null, 2));
    process.exit(traced.ungraded.length ? 1 : 0);
  }
  // A breadboard named and unreadable is a usage error; one that merely is not there is a pitch without one.
  if (args.breadboard && read(resolve(cwd, args.breadboard)) === null) { console.error(`plan check: cannot read ${args.breadboard}`); process.exit(2); }
  const breadboard = args.breadboard ? read(resolve(cwd, args.breadboard)) : readBreadboard(cwd, args.slug);
  const problems = planProblems(md, { breadboard });
  console.log(JSON.stringify({ ok: !problems.length, problems, open_risks: openRisks(parsePlan(md)), breadboard_read: breadboard !== null }, null, 2));
  process.exit(problems.length ? 1 : 0);
}
