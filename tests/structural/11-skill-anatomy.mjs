// The skills' own structure, read against the tree.
//
// A skill is a router and the files it points at, and a pointer rots the same way a doc link does:
// a file is renamed and the sentence that named it reads as well as it did before. The path check in
// the shipped-set module opens the living docs; nothing opened skills/. Each instruction here is read
// against the thing it names — a file on disk — and no wording is asserted.
//
// One spelling is resolved, and it is the only one a skill should use: `resources/<...>`, a path from
// a skill's root. It is looked for under the skill the sentence is in, and then under the other
// skills, because one skill may name another's file by that same path (`task-executor` names the
// loop's order template). That second lookup is the check's known blind spot: a pointer that should
// reach its own skill's file and finds a file of the same path in another skill reads as resolved.
// A trailing slash names a folder; a `*` names at least one file.
//
// The loop skill is also read against the workflow. An activity is a file the blueprint names as a `unit`, or
// one a sub-command names, and it opens with a two-row contract (resources/contract.md says what each row holds). The
// checks below hold the contract to the step's order, and hold the loop's own text to its size.
// Last, the names: a slash name the plugin's documents write has to be one the plugin answers.
//
// Reachability has one deliberate looseness. A file in a library folder — a folder some reachable
// file points at, holding no file the index lists — counts as named when its file name appears, or
// the name of the artifact it is the template for (`usecase` names `usecase.tmpl.md`). The planner
// reaches its templates that way, so a common word can name a template nothing really uses. Every
// other resource has to be named by its path.
import { join, dirname, basename } from "node:path";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (cond, msg) => (cond ? ok(msg) : fail(msg));
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

  const resolves = (abs) => {
    if (abs.includes("*")) {
      const dir = dirname(abs);
      const re = new RegExp("^" + basename(abs).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
      return existsSync(dir) && readdirSync(dir).some((f) => re.test(f));
    }
    if (abs.endsWith("/")) return existsSync(abs) && statSync(abs).isDirectory();
    return existsSync(abs);
  };

  section("skill anatomy — every file a skill points at is on disk");
  const pointerRe = /(?<![A-Za-z0-9_/.<>-])(resources\/[A-Za-z0-9_.*/-]+)/g;
  const dangling = [];
  let seen = 0;
  const skillRoots = readdirSync(join(ROOT, "skills")).map((d) => join(ROOT, "skills", d)).filter((d) => statSync(d).isDirectory());
  for (const skillRoot of skillRoots) {
    for (const file of walk(skillRoot).filter((f) => f.endsWith(".md"))) {
      for (const m of readFileSync(file, "utf8").matchAll(pointerRe)) {
        const pointer = m[1].replace(/[.,;:]+$/, "");
        seen++;
        const under = (root) => resolves(join(root, pointer) + (pointer.endsWith("/") ? "/" : ""));
        if (!under(skillRoot) && !skillRoots.some(under)) dangling.push(`${file.slice(ROOT.length + 1)}: ${pointer}`);
      }
    }
  }
  check(seen > 10, `the scan found ${seen} pointers in the skills (a scan that finds none proves nothing)`);
  check(dangling.length === 0, `no skill points at a file that is not there${dangling.length ? `:\n    ${dangling.join("\n    ")}` : ""}`);

  // ---- the loop skill: units, contract headers ----
  const list = (items) => (items.length ? `:\n    ${items.join("\n    ")}` : "");
  const ticks = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const loopRoot = join(ROOT, "skills", "building");
  const skillMd = readFileSync(join(loopRoot, "SKILL.md"), "utf8");
  const sectionOf = (text, heading) => { const a = text.indexOf(heading); const b = text.indexOf("\n## ", a + heading.length); return a < 0 ? "" : text.slice(a, b < 0 ? text.length : b); };
  const { BLUEPRINT, stepsOf } = await import(join(ROOT, "kernel/shapeup/blueprint.mjs"));
  const steps = stepsOf(BLUEPRINT).filter((s) => s.runs === "loop");
  const units = new Map(steps.map((s) => [s.unit, s]));
  for (const f of ticks(sectionOf(skillMd, "## Sub-commands"))) if (/^resources\/.*\.md$/.test(f) && !units.has(f)) units.set(f, null);

  /** The contract rows of a file, or null when it has no header. */
  const header = (file) => {
    const lines = readFileSync(join(loopRoot, file), "utf8").split("\n");
    const at = lines.indexOf("| Contract | |");
    if (at < 0) return null;
    const rows = {};
    for (const l of lines.slice(at + 2)) { const m = l.match(/^\| (.+?) \| (.*) \|$/); if (!m) break; rows[m[1]] = m[2].trim(); }
    return rows;
  };

  section("skill anatomy — every activity of the loop opens with its contract");
  check(steps.length >= 7 && units.size > steps.length, `the scan found ${steps.length} steps the loop does itself and ${units.size} activity files (a scan that finds none proves nothing)`);
  const shared = [...units.keys()].filter((u) => steps.filter((s) => s.unit === u).length > 1);
  check(!shared.length, `no activity file serves two steps${list(shared)}`);
  const malformed = [];
  for (const [file, step] of units) {
    const h = header(file), at = `skills/building/${file}`;
    if (!h) { malformed.push(`${at}: no contract header`); continue; }
    if (Object.keys(h).join() !== "Order,Done when") { malformed.push(`${at}: the header's rows are ${Object.keys(h).join(", ") || "none"}, not Order, Done when`); continue; }
    const op = ticks(h.Order).join(), due = step?.order?.operation ?? "none";
    if (op !== due) malformed.push(`${at}: Order says ${op || "nothing"} and the workflow says ${due}`);
    if (!h["Done when"]) malformed.push(`${at}: Done when is empty`);
  }
  for (const f of walk(join(loopRoot, "resources")).filter((f) => f.endsWith(".md"))) {
    const r = f.slice(loopRoot.length + 1);
    if (r !== "resources/contract.md" && !units.has(r) && header(r)) malformed.push(`skills/building/${r}: carries a contract header and nothing runs it`);
  }
  check(malformed.length === 0, `every activity file carries the contract, and nothing else carries it${list(malformed)}`);

  // The loop's own text is read at every run and stays in the session until the end, so it has a size.
  const LOOP = ["SKILL.md", "resources/orders.md", "resources/gates.md"], bytes = LOOP.reduce((n, f) => n + statSync(join(loopRoot, f)).size, 0);
  check(bytes <= 10_000, `what the loop has to read is ${bytes} bytes, of 10,000`);
  const { GATE_IDS } = await import(join(ROOT, "kernel/gate.mjs"));
  const told = LOOP.flatMap((f) => { const text = readFileSync(join(loopRoot, f), "utf8"); return [...GATE_IDS.map((g) => new RegExp(`(?:GATE |\`)${g}\\b`)), /\b(?:phase|row) \d/i].filter((re) => re.test(text)).map((re) => `${f}: ${re}`); });
  check(!told.length, `and it names no gate id and no numbered phase: which comes when is the workflow's${list(told)}`);

  // C2 — every resource of the loop skill is reachable from SKILL.md, or named by the workflow.
  section("skill anatomy — every resource of the loop is reachable");
  const resources = walk(join(loopRoot, "resources")).filter((f) => f.endsWith(".md")).map((f) => f.slice(loopRoot.length + 1));
  const indexFiles = [...units.keys()];
  const reached = new Set(), folders = new Set(), texts = [skillMd, [...units.keys()].join("\n")];
  const stem = (r) => basename(r).replace(/\.tmpl\.md$/, "").replace(/\.md$/, "");
  for (let grew = true; grew; ) {
    grew = false;
    for (const text of texts) for (const m of text.matchAll(pointerRe)) { const p = m[1].replace(/[.,;:]+$/, ""); if (p.endsWith("/")) folders.add(p); }
    const libraries = [...folders].filter((d) => !indexFiles.some((f) => f.startsWith(d)));
    for (const r of resources) {
      if (reached.has(r)) continue;
      const inLibrary = libraries.some((d) => r.startsWith(d));
      if (texts.some((t) => t.includes(r) || (inLibrary && (t.includes(basename(r)) || t.includes(stem(r)))))) {
        reached.add(r); texts.push(readFileSync(join(loopRoot, r), "utf8")); grew = true;
      }
    }
  }
  const orphans = resources.filter((r) => !reached.has(r)).map((r) => `skills/building/${r}`);
  check(orphans.length === 0, `each of the ${resources.length} resource files is named by the workflow or by a file SKILL.md leads to${list(orphans)}`);

  // C7 — a slash name the plugin's own documents write is one the plugin answers: a command file, a
  // skill folder, or, after `/ship`, a sub-command the loop lists. Read in the files that speak for the
  // plugin. docs/install.md is about the host's commands and the upgrade guide is where a removed name
  // belongs, so neither is read; of README.md only the Commands section is.
  section("skill anatomy — every slash name the plugin's documents write is one it answers");
  const commandNames = ctx.commandSkills();
  const answers = new Set([...commandNames, ...skillRoots.map((d) => basename(d))]);
  const subCommands = new Set([...sectionOf(skillMd, "## Sub-commands").matchAll(/`([a-z]+)(?: [^`]*)?` (?:\(|—)/g)].map((m) => m[1]));
  const readme = readFileSync(join(ROOT, "README.md"), "utf8");
  const commandsSection = (() => { const a = readme.indexOf("### Commands"); const b = readme.indexOf("\n### ", a + 5); return a < 0 ? "" : readme.slice(a, b < 0 ? readme.length : b); })();
  const voices = [
    ["AGENTS.md", readFileSync(join(ROOT, "AGENTS.md"), "utf8")],
    ["README.md (Commands)", commandsSection],
    ["skills/building/SKILL.md", skillMd],
    ...commandNames.map((n) => [`skills/${n}/SKILL.md`, readFileSync(join(ROOT, "skills", n, "SKILL.md"), "utf8")]),
    ...["docs/how-a-run-works.md", "docs/quickstart.md", "docs/glossary.md", ...readdirSync(join(ROOT, "docs/design")).filter((f) => /^0.*\.md$/.test(f)).map((f) => `docs/design/${f}`)]
      .map((f) => [f, readFileSync(join(ROOT, f), "utf8")]),
  ];
  const unanswered = [];
  let slashNames = 0;
  for (const [file, text] of voices) {
    for (const m of text.matchAll(/(?:^|[\s`("])\/([a-z][a-z-]*)(?::([a-z][a-z-]*))?(?=[\s`.,;:)"]|$)/gm)) {
      const name = m[2] ?? m[1];
      slashNames++;
      if (!answers.has(name)) unanswered.push(`${file}: /${m[1]}${m[2] ? ":" + m[2] : ""} is neither a command file nor a skill`);
    }
    for (const m of text.matchAll(/(?:`|^)\/(?:[a-z-]+:)?ship ([a-z][a-z-]*)(?=[\s`]|$)/gm)) {
      if (!subCommands.has(m[1])) unanswered.push(`${file}: /ship ${m[1]} is not a sub-command the loop lists (${[...subCommands].join(", ")})`);
    }
  }
  check(slashNames > 20 && subCommands.size >= 4, `the scan found ${slashNames} slash names and ${subCommands.size} sub-commands (a scan that finds none proves nothing)`);
  check(unanswered.length === 0, `every slash name the plugin's documents write is a command, a skill or a sub-command of /ship${list([...new Set(unanswered)])}`);

  // C8 — where a document counts the slash commands, the count is the number of command skills.
  const WORDS = { two: 2, three: 3, nine: 9, ten: 10 };
  const counted = ["README.md", "docs/design/06-appendix.md", "docs/design/README.md", "docs/quickstart.md", "CONTRIBUTING.md"]
    .filter((f) => existsSync(join(ROOT, f)))
    .flatMap((f) => [...readFileSync(join(ROOT, f), "utf8").matchAll(/\b([0-9]+|two|three|nine|ten) slash commands/gi)].map((m) => [f, m[0], Number(WORDS[m[1].toLowerCase()] ?? m[1])]));
  const miscounted = counted.filter(([, , n]) => n !== commandNames.length).map(([f, text]) => `${f} says "${text}" and there are ${commandNames.length} command skills`);
  check(counted.length > 0 && miscounted.length === 0, `each of the ${counted.length} places a document counts the slash commands says ${commandNames.length}${list(miscounted)}`);
}
