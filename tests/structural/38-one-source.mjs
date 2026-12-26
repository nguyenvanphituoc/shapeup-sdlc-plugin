// The workflow has one source. What the documents say of it is written from the blueprint, no skill repeats it, and a copy of
// the plugin whose blueprint alone was changed (a gate renamed, a step put in) still runs from pitch to close.
import { join } from "node:path";
import { cpSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { rendered } from "../../tools/workflow-docs.mjs";
import { project } from "../lib/drive.mjs";
import { put, scratch } from "../lib/fixture.mjs";

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (c, m) => (c ? ok(m) : fail(m));
  const { stepsOf, GATES } = await import(join(ROOT, "kernel/shapeup/workflow.mjs"));
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

  section("one source — the documents say what the blueprint says");
  const doc = readFileSync(join(ROOT, "docs/how-a-run-works.md"), "utf8");
  check(rendered(doc) === doc, "the workflow diagram and the gate table of the reference are the blueprint's (npm run docs:workflow writes them)");
  const other = structuredClone(GATES); other.L2.name = "Round Shut";
  check(rendered(doc, { gates: other }) !== doc && rendered(doc, { steps: stepsOf().filter((s) => s.id !== "launch") }) !== doc, "a renamed gate shows in the table, and a missing step in the diagram");

  section("one source — what every session loads stays short, and repeats none of it");
  const block = readFileSync(join(ROOT, "AGENTS.md"), "utf8"), lines = block.trimEnd().split("\n").length;
  check(lines <= 70 && Buffer.byteLength(block) <= 8192, `the harness block is ${lines} lines and ${Buffer.byteLength(block)} bytes (at most 70 and 8192)`);
  check(!/```mermaid/.test(block) && !Object.values(GATES).some((g) => g.name.includes(" ") && block.includes(g.name)), "it draws no workflow and names no gate, so changing the workflow never makes a project's copy wrong");

  section("one source — no skill names a gate");
  const codes = [/\bGATE [A-Z]/, /\b(?:L[0-4]|COACH-1)\b/, ...Object.values(GATES).filter((g) => g.name.includes(" ")).map((g) => new RegExp(`\\b${g.name}\\b`))];
  const named = (text) => codes.filter((re) => re.test(text)).map(String);
  check(named("at the Ship Sign-off gate").length === 1 && named("| `L2` |").length === 1, "the scan sees a name and an id");
  const files = [...walk(join(ROOT, "skills")), ...walk(join(ROOT, "agents"))].filter((f) => f.endsWith(".md"));
  const found = files.flatMap((f) => readFileSync(f, "utf8").split("\n").flatMap((l, i) => (named(l).length ? [`${f.slice(ROOT.length + 1)}:${i + 1}: ${l.trim().slice(0, 90)}`] : [])));
  check(files.length > 20 && !found.length, `none of ${files.length} skill and agent files, front matter included, names one${found.map((x) => `\n    ${x}`).join("")}`);

  section("one source — the workflow changes and no skill does");
  const s = scratch("one-source");
  try {
    for (const d of ["kernel", "skills", "agents", "hooks", ".claude-plugin", "package.json"]) cpSync(join(ROOT, d), join(s.dir, d), { recursive: true });
    const file = join(s.dir, "kernel/shapeup/blueprint.json"), bp = JSON.parse(readFileSync(file, "utf8"));
    const main = bp.stages.find((x) => x.id === "main").steps, at = main.findIndex((x) => x.id === "launch");
    main.find((x) => x.gate === "L2").name = "Round Shut";
    main.splice(at + 1, 0, { id: "notes", when: "notes-missing", runs: "loop", per_round: true, unit: "resources/build/notes.md", output: "notes/r<R>.md" });
    writeFileSync(file, JSON.stringify(bp));
    const code = join(s.dir, "kernel/shapeup/blueprint.mjs"), was = readFileSync(code, "utf8");
    writeFileSync(code, was.replace('"always": () => true,', '"always": () => true,\n  "notes-missing": (f) => !buildClosed(f) && !existsSync(f.local("notes", `r${f.round}.md`)),'));
    check(readFileSync(code, "utf8") !== was, "the copy has the one predicate the new step asks for");
    const p = project(s.dir, {});
    try {
      let name = null;
      p.act.notes = (n) => put(p.cwd, `.shapeup/w/${n.output}`, "x\n");
      await p.drive({ until: (n) => { if (n.gate === "L2") name = n.name; return false; } });
      check(p.path().includes("launch1 notes1 round-close1") && p.path().endsWith("close ended"), `the added step ran in its place and the run closed (${p.path()})`);
      check(name === "Round Shut", "the renamed gate is handed out under its new name");
    } finally { p.done(); }
  } catch (e) { fail(`the changed copy stopped: ${e.message}`); } finally { s.done(); }
}
