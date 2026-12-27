#!/usr/bin/env node
// PLAN — `plan check`: read the one planning artifact and say what is wrong with it.
//
//   harness.mjs plan check --slug <slug> [--cwd <dir>] [--breadboard <path>]
//   harness.mjs plan next  --slug <slug> --round <n> [--cwd <dir>]   what round n still has to build
//   harness.mjs plan proofs --slug <slug> --slice <id> [--round <n>]  the quick cases and call site nobody has seen fail, pictures nobody opened
//   harness.mjs plan trace --slug <slug> --round <n> [--cwd <dir>]   the verdict, by slice, the ungraded cases and the unopened pictures
//
// EXIT CODES  0 well formed, or every quick case proven · 1 problems (JSON on stdout names the rule each breaks) · 2 usage
import { join, resolve } from "node:path";
import { runArgs } from "./core/argv.mjs";
import { resultsDir } from "./shapeup/paths.mjs";
import { readText as read, planText, planInputs, buildState, unopenedPictures } from "./shapeup/state.mjs";
import { planProblems, parsePlan, openRisks, traceVerdict, sliceIds } from "./shapeup/plan.mjs";
import { sliceProofs, recordAsk } from "./shapeup/proofs.mjs";

export const ARGV_SPEC = {
  usage: "harness.mjs plan <check|trace|next|proofs> --slug <slug> [--slice <id>] [--cwd <dir>] [--breadboard <path>] [--round <n>]",
  _: { arity: 1, max: 1, name: "check | trace | next | proofs" },
  slice: { type: "str" },
  round: { type: "int", min: 1 },
  cwd: { type: "path" }, slug: { type: "str", required: true }, breadboard: { type: "path" },
};

export function cli(rawArgv) {
  const args = runArgs(ARGV_SPEC, rawArgv);
  const cwd = args.cwd || process.cwd();
  const md = planText(cwd, args.slug);
  if (!["check", "trace", "next", "proofs"].includes(args._[0])) { console.error(ARGV_SPEC.usage); process.exit(2); }
  if (md === null) {
    console.log(JSON.stringify({ ok: false, problems: [{ rule: "no-plan", detail: "there is no plan.md for this slug" }] }, null, 2));
    process.exit(1);
  }
  if (args._[0] === "next") {
    const state = buildState(cwd, args.slug, args.round ?? 1);
    if (state === null) { console.error("plan next: the plan has no Slices table"); process.exit(2); }
    console.log(JSON.stringify({ round: args.round ?? 1, ...state }, null, 2));
    process.exit(0);
  }
  if (args._[0] === "proofs") {
    if (!sliceIds(parsePlan(md)).includes(args.slice)) { console.error(`plan proofs: --slice names no slice of the plan (${sliceIds(parsePlan(md)).join(", ")})`); process.exit(2); }
    const p = sliceProofs(cwd, args.slug, args.slice, args.round ?? 1);
    recordAsk(cwd, args.slug, { slice: args.slice, round: args.round ?? 1, ...p });
    const ok = !p.unproven.length && !p.unhooked && !p.unseen.length;
    console.log(JSON.stringify({ ok, slice: args.slice, ...p }, null, 2));
    process.exit(ok ? 0 : 1);
  }
  if (args._[0] === "trace") {
    const result = read(join(resultsDir(cwd, args.slug), `evaluate-r${args.round ?? 1}.json`));
    if (result === null) { console.error(`plan trace: no results/evaluate-r${args.round ?? 1}.json`); process.exit(2); }
    let verdict; try { verdict = JSON.parse(result).verdict; } catch { console.error("plan trace: the result is not JSON"); process.exit(2); }
    const traced = traceVerdict(parsePlan(md), verdict);
    const unopened = unopenedPictures(cwd, args.slug, verdict);
    const ok = !traced.ungraded.length && !unopened.length;
    console.log(JSON.stringify({ ok, overall: verdict?.overall ?? null, ...traced, unopened }, null, 2));
    process.exit(ok ? 0 : 1);
  }
  // A breadboard named and unreadable is a usage error; one that merely is not there is a pitch without one.
  if (args.breadboard && read(resolve(cwd, args.breadboard)) === null) { console.error(`plan check: cannot read ${args.breadboard}`); process.exit(2); }
  const inputs = planInputs(cwd, args.slug);
  if (args.breadboard) inputs.breadboard = read(resolve(cwd, args.breadboard));
  const breadboard = inputs.breadboard;
  const problems = planProblems(md, inputs);
  console.log(JSON.stringify({ ok: !problems.length, problems, open_risks: openRisks(parsePlan(md)), breadboard_read: breadboard !== null }, null, 2));
  process.exit(problems.length ? 1 : 0);
}
