#!/usr/bin/env node
// harness kb enforce — replace a rule that advice did not keep with a check that does.
//
//   harness.mjs kb enforce [--cwd <dir>]                  the rules that need one, with the runs their failure came back in
//   harness.mjs kb enforce --id <rule> --by <command> --file <project file> --mistake <broken copy> [--cwd <dir>]
//
// The second form measures the check before it trusts it: `--by` must pass on the project as it is, fail while the
// old mistake stands in `--file`, and the file is put back whatever happens. Only then does the rule become
// `enforced`, which names the command and takes the rule out of what orders load. Changing the project is a person's
// decision, so this is refused while a run is open.
// Exit 0 listed or enforced · 1 refused, or the check does not catch the mistake · 2 malformed input.
import { resolve, relative, isAbsolute, join, dirname } from "node:path";
import { existsSync, readFileSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { runArgs } from "../core/argv.mjs";
import { loadRules, renderRule } from "../shapeup/kb.mjs";
import { activeScope, kbEffect, enforceBackup, localDir } from "../shapeup/paths.mjs";

export const ARGV_SPEC = {
  usage: "harness.mjs kb enforce [--id <rule> --by <command> --file <project file> --mistake <broken copy>] [--cwd <dir>]",
  _: { arity: 0, max: 0, name: "(no positional operands)" },
  id: { type: "str" }, by: { type: "str" }, file: { type: "path" }, mistake: { type: "path" }, cwd: { type: "path" },
};

/** A check slower than this is not one to run on every change. */
const LIMIT_MS = 240000;
const stop = (msg, code = 1) => { console.error(`✋ kb enforce: ${msg}`); process.exit(code); };
const bytes = (p) => (existsSync(p) ? readFileSync(p) : null);
const put = (p, b) => (b === null ? rmSync(p, { force: true }) : writeFileSync(p, b));

/** Run the check. A command that is missing or ran out of time says nothing about the mistake. */
function measure(cmd, cwd) {
  const r = spawnSync(cmd, { shell: true, cwd, encoding: "utf8", timeout: LIMIT_MS, maxBuffer: 64 * 1024 * 1024 });
  const tail = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.trim().split("\n").slice(-12).join("\n");
  if (r.error || r.status === null) return { ran: false, why: `did not finish within ${LIMIT_MS / 1000}s`, tail };
  if ([126, 127].includes(r.status)) return { ran: false, why: "is not a command here", tail };
  return { ran: true, pass: r.status === 0, status: r.status, tail };
}

/** A check killed half way leaves the mistake in the project. Put the file back, unless somebody has edited it since. */
function recover(cwd) {
  const p = enforceBackup(cwd);
  if (!existsSync(p)) return null;
  const b = JSON.parse(readFileSync(p, "utf8"));
  const now = bytes(b.file)?.toString("base64") ?? null;
  if (now === b.broken) put(b.file, b.original === null ? null : Buffer.from(b.original, "base64"));
  else if (now !== b.original) stop(`an earlier check was cut off while ${relative(cwd, b.file)} held a mistake, and the file has changed since. Look at it, then delete ${relative(cwd, p)}`);
  rmSync(p, { force: true });
  return relative(cwd, b.file);
}

function list(cwd) {
  let rows = []; try { rows = readFileSync(kbEffect(cwd), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { /* no run has closed here */ }
  const say = (r) => ({ id: r.meta.id, reader: r.meta.reader, status: r.meta.status, targets: r.meta.targets ?? null, body: r.body, came_back_in: [...new Set(rows.filter((x) => x.rule_id === r.meta.id && x.recurred).map((x) => x.slug))] });
  const rules = loadRules(cwd).filter((r) => !r.errors.length);
  return { ok: true, needs_check: rules.filter((r) => r.meta.status === "needs-check").map(say), others: rules.filter((r) => !["needs-check", "enforced"].includes(r.meta.status)).map(say) };
}

export function cli(rawArgv) {
  const args = runArgs(ARGV_SPEC, rawArgv);
  const cwd = resolve(args.cwd || process.cwd());
  const restored = recover(cwd);
  if (restored) console.error(`kb enforce: an earlier check was cut off; ${restored} is back as it was`);
  if (!args.id) { console.log(JSON.stringify(list(cwd), null, 2)); process.exit(0); }
  if (!args.by || !args.file || !args.mistake) { console.error(ARGV_SPEC.usage); process.exit(2); }
  if (/[\r\n]/.test(args.by)) { console.error("kb enforce: --by is one line"); process.exit(2); }
  if (existsSync(activeScope(cwd))) stop("a run is open. Close it first: this puts a mistake into the project for a moment, and a builder could read it.");
  const rule = loadRules(cwd).find((r) => r.meta.id === args.id && !r.errors.length);
  if (!rule) stop(`the table has no rule ${args.id}`);
  const file = resolve(cwd, args.file); const rel = relative(cwd, file);
  if (rel.startsWith("..") || isAbsolute(rel) || !relative(localDir(cwd), file).startsWith("..")) stop(`${args.file} is not a file of the project`);
  const broken = bytes(resolve(cwd, args.mistake)); const original = bytes(file);
  if (!broken) stop(`cannot read ${args.mistake}`, 2);
  if (original?.equals(broken)) stop(`${args.mistake} is the same as ${rel}: it holds no mistake`);

  const clean = measure(args.by, cwd);
  if (!clean.ran) stop(`\`${args.by}\` ${clean.why}\n${clean.tail}`);
  if (!clean.pass) stop(`\`${args.by}\` already fails on the project as it is, so its failing would show nothing\n${clean.tail}`);
  const backup = enforceBackup(cwd);
  let caught;
  mkdirSync(dirname(backup), { recursive: true }); mkdirSync(dirname(file), { recursive: true });
  writeFileSync(backup, JSON.stringify({ file, original: original?.toString("base64") ?? null, broken: broken.toString("base64") }));
  try { put(file, broken); caught = measure(args.by, cwd); } finally { put(file, original); rmSync(backup, { force: true }); }
  if (!caught.ran) stop(`with the mistake in place \`${args.by}\` ${caught.why}\n${caught.tail}`);
  if (caught.pass) stop(`\`${args.by}\` still passes with the mistake in ${rel}: it does not catch what this rule is about`);

  writeFileSync(rule.file, renderRule({ ...rule.meta, status: "enforced", enforced_by: args.by }, rule.body));
  console.log(JSON.stringify({ ok: true, id: rule.meta.id, enforced_by: args.by, rule: join(relative(cwd, rule.file)), red: { exit: caught.status, output: caught.tail } }, null, 2));
  process.exit(0);
}
