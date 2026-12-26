#!/usr/bin/env node
// workflow-docs — write the workflow diagram and the gate table of docs/how-a-run-works.md from the blueprint.
//
//   node tools/workflow-docs.mjs            write them
//   node tools/workflow-docs.mjs --check    exit 1 when they differ from the blueprint
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stepsOf, GATES } from "../kernel/shapeup/workflow.mjs";
import { ANSWERS } from "../kernel/shapeup/auto.mjs";

const DOC = fileURLToPath(new URL("../docs/how-a-run-works.md", import.meta.url));

/** Every step but the one that only says the run is over; a gate by its plain name. Shaping and betting come before a run. */
export function diagram(steps = stepsOf()) {
  const shown = steps.filter((s) => s.runs !== "none");
  const id = (s) => s.replaceAll("-", "_");
  // A step with one word for an id is its own label. The rest get theirs the first time they are drawn.
  const drawn = new Set();
  const node = (to) => {
    const s = shown.find((x) => x.id === to), first = !drawn.has(to);
    drawn.add(to);
    return `${id(to)}${!first ? "" : s.gate ? `{"${s.name}"}` : to.includes("-") ? `["${to.replaceAll("-", " ")}"]` : ""}`;
  };
  const out = ["flowchart TD", '    shaping["Phase 1 — Shaping"] --> betting{"Phase 2 — Betting\\nPO decides"}', "    betting -- reject --> shaping", `    betting -- bet --> ${node(shown[0].id)}`];
  shown.forEach((s, i) => {
    if (!s.answers) { if (shown[i + 1]) out.push(`    ${node(s.id)} --> ${node(shown[i + 1].id)}`); return; }
    for (const to of new Set(Object.values(s.answers))) out.push(`    ${node(s.id)} -- "${Object.keys(s.answers).filter((a) => s.answers[a] === to).join(" / ")}" --> ${node(to)}`);
  });
  return out.join("\n");
}

export const gateTable = (gates = GATES) => ["| Gate | What it decides | Who answers | Id in ledgers |", "|------|-----------------|-------------|------|",
  ...Object.entries(gates).map(([g, s]) => `| ${s.name} | ${s.goal} | ${ANSWERS[g] ? "kernel, else gate agent" : "gate agent"} | \`${g}\` |`)].join("\n");

/** The document with both parts put in place of what is there. A part that cannot be found is an error, not a skip. */
export function rendered(text, { steps, gates } = {}) {
  const put = (t, re, part) => { if (!re.test(t)) throw new Error(`docs/how-a-run-works.md has no place for ${part.split("\n")[0]}`); return t.replace(re, () => part); };
  return put(put(text, /(?<=```mermaid\n)flowchart TD\n[\s\S]*?(?=\n```)/, diagram(steps)), /^\| Gate \|.*\n(?:\|.*(?:\n(?=\|)|$))*/m, gateTable(gates));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = readFileSync(DOC, "utf8"), next = rendered(text);
  if (process.argv.includes("--check")) { if (next !== text) { console.error("docs/how-a-run-works.md differs from the blueprint: run npm run docs:workflow"); process.exit(1); } }
  else writeFileSync(DOC, next);
}
