// The units, read one at a time: each knows its craft and not its place. A unit that names a gate, a phase, the loop or
// another skill has to be edited when the workflow changes, which is what keeping the workflow as data is meant to end.
//
// Read: every file of a worker's skill, every activity the workflow names as a `unit`, and every activity a sub-command
// starts. Front matter is exempt (it is how a host picks the skill), and so are the files that only explain. The gate
// agent is not a unit: answering a gate is its whole craft.
import { join } from "node:path";
import { readdirSync, readFileSync } from "node:fs";

/** A path as the blueprint spells it, whatever name the unit gives the feature. */
const spelled = (p) => p.replace(/^\.shapeup\/<(?:slug|feature)>\//, "<run>/").replace(/^shapeup\/<(?:slug|feature)>\//, "<spec>/").replace(/^<(run|spec)>(?!\/)/, "<$1>/").replace(/<slug>|<feature>|<target>/g, "*").replace(/<R(?:-1)?>/g, "<R>");

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (c, m) => (c ? ok(m) : fail(m));
  const { BLUEPRINT, stepsOf } = await import(join(ROOT, "kernel/shapeup/blueprint.mjs"));
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)])).filter((f) => f.endsWith(".md"));
  const read = (f) => readFileSync(join(ROOT, f), "utf8");
  const list = (items) => (items.length ? `:\n    ${items.join("\n    ")}` : "");

  const units = new Map(); // unit -> { files, step }
  for (const s of stepsOf(BLUEPRINT).filter((x) => x.unit)) {
    const files = s.runs === "agent" ? walk(join(ROOT, "skills", s.unit)).map((f) => f.slice(ROOT.length + 1)) : [`skills/building/${s.unit}`];
    units.set(s.unit, { files, step: s });
  }
  const sub = read("skills/building/SKILL.md").split("\n## Sub-commands")[1]?.split("\n## ")[0] ?? "";
  for (const [, f] of sub.matchAll(/`(resources\/[^`]+\.md)`/g)) if (!units.has(f)) units.set(f, { files: [`skills/building/${f}`], step: null });

  const skills = readdirSync(join(ROOT, "skills"));
  /** Everything that says where a unit stands. `building` is an English word, so only its code spelling counts. */
  const place = (unit) => [
    ["a gate", /\bgates?\b/i], ["a phase", /\bphases?\b/i], ["the loop", /\bloops?\b/i],
    ["a gate", /\b(?:L[0-4]|COACH-1|Intake & Config|Plan Review|Round Close|Cut-List Review|Ship Sign-?off|Retro Ownership|QA Edge Hunt)\b/i],
    ...skills.filter((s) => s !== unit).map((s) => ["another skill", s === "building" ? /`building`|\bbuilding skill\b/ : ["ship", "init", "retro", "shapeup"].includes(s) ? new RegExp(`(?<![\\w.<>/])/(?:[a-z-]+:)?${s}\\b(?!/)`) : new RegExp(`\\b${s}\\b`)]),
  ];
  const mentions = (unit, text) => text.replace(/^---\n[\s\S]*?\n---\n/, "").split("\n").flatMap((l, i) => place(unit).filter(([, re]) => re.test(l)).map(([what]) => `${i + 1}: ${what}: ${l.trim().slice(0, 90)}`));

  section("units — each knows its craft and not its place");
  check(units.size >= 14 && [...units.values()].filter((u) => u.step).length >= 11, `the scan found ${units.size} units (a scan that finds none proves nothing)`);
  for (const line of ["it goes to GATE L4", "the loop appends it", "Phase Q1", "then `/ship` runs", "as task-executor does", "at the Round Close"]) check(mentions("x", line).length > 0, `the scan sees "${line}"`);
  for (const [unit, { files }] of units) {
    const found = files.flatMap((f) => mentions(unit, read(f)).map((m) => `${f}:${m}`));
    check(!found.length, `${unit} names no gate, no phase, no loop and no other skill${list(found)}`);
  }

  section("units — each has one output, and touches only the files the workflow declares for it");
  let paths = 0;
  for (const [unit, { files, step }] of units) {
    if (!step) continue;
    const o = step.order ?? {}, declared = [step.output, ...(step.reads ?? []), ...(step.writes ?? []), ...(o.allowed ?? []), ...(o.own ?? []), ...(o.frozen ?? [])];
    const rooted = declared.flatMap((p) => (p.startsWith("<") ? [p] : [`<run>/${p}`, `<spec>/${p}`]));
    const covers = rooted.map((p) => new RegExp(`^${spelled(p).split(/\*\*|\*/).map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`));
    const named = new Set(files.flatMap((f) => [...read(f).matchAll(/(?:\.shapeup\/<(?:slug|feature)>|(?<![./\w])shapeup\/<(?:slug|feature)>|<run>|<spec>)\/?[\w.*<>/-]*[\w*>/]/g)].map((m) => spelled(m[0]))).filter((p) => !/^<(run|spec)>\/$/.test(p)));
    paths += named.size;
    const loose = [...named].filter((p) => !covers.some((re) => re.test(p)) && !rooted.some((d) => spelled(d).startsWith(p.replace(/\/?$/, "/"))));
    check(!loose.length, `${step.id}: every file ${unit} names is declared${list(loose)}`);
    check(typeof step.output === "string" && stepsOf(BLUEPRINT).filter((s) => s.output === step.output).length === 1, `${step.id}: one output, and no other step has it`);
  }
  check(paths > 25, `the scan found ${paths} paths in the units (a scan that finds none proves nothing)`);
}
