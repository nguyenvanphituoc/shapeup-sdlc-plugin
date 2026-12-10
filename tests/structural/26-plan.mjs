// The one planning artifact, executed: a well-formed plan passes, and every rule the checker can name goes
// red on a plan broken in exactly that way. The list of rules is read from the checker's own source, so a rule
// added without a broken fixture fails here.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { scratch, put, kernel } from "../lib/fixture.mjs";

const GOOD = `---
schema_version: 1
feature: w
entry_point: index.mjs
---
# Plan

## Requirements
| req | clause | source |
|---|---|---|
| REQ-1 | lerp returns the interpolated value | R1 |
| REQ-2 | the page shows it | R2 |

## Cases
| case | req | kind | given | expect | check |
|---|---|---|---|---|---|
| REQ-1.1 | REQ-1 | happy | 0, 10, 0.5 | 5 | node --test a.test.mjs |
| REQ-1.2 | REQ-1 | boundary | t = 1 | b | node --test a.test.mjs |
| REQ-1.3 | REQ-1 | invalid | t = NaN | RangeError | node --test a.test.mjs |
| REQ-1.4 | REQ-1 | state | | | n/a: a pure function |
| REQ-1.5 | REQ-1 | failure | | | n/a: nothing can fail but its input |
| REQ-2.1 | REQ-2 | happy | open | value shown | node --test b.test.mjs |
| REQ-2.2 | REQ-2 | boundary | | | n/a: one value |
| REQ-2.3 | REQ-2 | invalid | | | n/a: no input |
| REQ-2.4 | REQ-2 | state | | | n/a: static |
| REQ-2.5 | REQ-2 | failure | | | n/a: static |

## Flows
| place | affordance | calls | slice |
|---|---|---|---|
| P1 | U1 | lerp | S2 |

## Slices
| slice | reqs | files | depends_on | entry_call_site |
|---|---|---|---|---|
| S1 | [REQ-1] | [a.mjs, a.test.mjs] | | index.mjs exports it |
| S2 | [REQ-2] | [b.mjs, b.test.mjs] | [S1] | index.mjs renders it |

## Risks
| risk | answer | cut |
|---|---|---|
| float drift | accepted: tests compare exact halves | |
`;

export async function run(ctx) {
  const { ROOT, ok, fail, section } = ctx;
  const check = (c, m) => (c ? ok(m) : fail(m));
  const { planProblems, openRisks, parsePlan, CASE_KINDS } = await import(join(ROOT, "kernel/shapeup/plan.mjs"));
  const rules = (md, inputs) => planProblems(md, inputs).map((p) => p.rule);
  const swap = (from, to) => { if (!GOOD.includes(from)) fail(`fixture drift: "${from}" is not in the good plan`); return GOOD.replace(from, to); };

  section("plan — a well-formed plan has no problems");
  check(rules(GOOD, { breadboard: "P1 has U1" }).length === 0, `the good plan is clean: ${JSON.stringify(planProblems(GOOD))}`);
  check(rules(swap("[b.mjs, b.test.mjs]", "[a.mjs, b.mjs]")).length === 0, "two slices may share a file when one depends on the other");
  check(openRisks(parsePlan(GOOD)).length === 0 && openRisks(parsePlan(swap("accepted: tests compare exact halves", ""))).join() === "float drift", "a risk with neither an answer nor a cut is open");

  const BROKEN = {
    "table-missing": swap("| float drift | accepted: tests compare exact halves | |", ""),
    "req-id": swap("| REQ-2 | the page shows it |", "| REQ-2: the page shows it | the page |"),
    "req-clause": swap("the page shows it", ""),
    "case-id": swap("| REQ-2.2 |", "| REQ-2.1 |"),
    "case-req": swap("| REQ-2.2 | REQ-2 |", "| REQ-2.2 | REQ-9 |"),
    "case-kind": swap("| REQ-2.2 | REQ-2 | boundary |", "| REQ-2.2 | REQ-2 | edge |"),
    "case-check": swap("n/a: one value", "n/a"),
    "case-coverage": swap("| REQ-1.3 | REQ-1 | invalid | t = NaN | RangeError | node --test a.test.mjs |\n", ""),
    "case-unprovable": swap("| open | value shown | node --test b.test.mjs |", "| | | n/a: by eye |"),
    "slice-id": swap("| S2 | [REQ-2]", "| S1 | [REQ-2]"),
    "slice-files": swap("[b.mjs, b.test.mjs]", ""),
    "slice-glob": swap("[b.mjs, b.test.mjs]", "[stats/*.mjs]"),
    "slice-req": swap("[REQ-2] |", "[REQ-2, REQ-7] |"),
    "slice-entry": swap("index.mjs renders it", ""),
    "req-unsliced": swap("[REQ-2] |", "[REQ-1] |"),
    "slice-depends": swap("[S1] |", "[S9] |"),
    "slice-cycle": swap("| [a.mjs, a.test.mjs] | |", "| [a.mjs, a.test.mjs] | [S2] |"),
    "slice-overlap": swap("[b.mjs, b.test.mjs] | [S1]", "[a.mjs, b.mjs] | "),
    "flow-na": swap("| P1 | U1 | lerp | S2 |", "| n/a | | | |"),
    "flow-slice": swap("| lerp | S2 |", "| lerp | S9 |"),
    "flow-affordance": GOOD,
    "tier": swap("# Plan", "# Plan for TASK-001"),
  };
  section("plan — each rule goes red on a plan broken that way");
  for (const [rule, md] of Object.entries(BROKEN)) {
    check(rules(md, rule === "flow-affordance" ? { breadboard: "U1 and U2" } : {}).includes(rule), `${rule} is reported`);
  }
  const named = [...new Set([...readFileSync(join(ROOT, "kernel/shapeup/plan.mjs"), "utf8").matchAll(/bad\("([a-z-]+)"/g)].map((m) => m[1]))];
  const unproven = named.filter((r) => !(r in BROKEN));
  check(named.length >= 20 && unproven.length === 0, `every rule the checker names has a broken plan here${unproven.length ? `: ${unproven.join(", ")}` : ""}`);
  const schema = ctx.readJSON(join(ROOT, "kernel/schemas/domain.schema.json")).$defs.Plan.properties.cases.items.properties.kind.enum;
  check(schema.join() === CASE_KINDS.join(), "the schema's case kinds are the checker's");

  section("plan — the command reads the file, the breadboard beside it, and exits by what it found");
  const s = scratch("plan", { git: true });
  try {
    const cmd = () => kernel(ROOT, ["plan", "check", "--slug", "w", "--cwd", s.dir], { cwd: s.dir });
    check(cmd().status === 1 && cmd().out?.problems?.[0]?.rule === "no-plan", "no plan: exit 1, rule no-plan");
    put(s.dir, "shapeup/w/plan.md", GOOD);
    check(cmd().status === 0 && cmd().out?.breadboard_read === false, "a good plan exits 0, and says no breadboard was read");
    put(s.dir, "shapeup/w/shaping/breadboard.md", "U1 and U2");
    check(cmd().status === 1 && cmd().out?.problems?.some((p) => p.rule === "flow-affordance" && /U2/.test(p.detail)), "an affordance the plan drops is named");
  } finally { s.done(); }
}
