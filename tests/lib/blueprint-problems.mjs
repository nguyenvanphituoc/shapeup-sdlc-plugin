// What is wrong with a blueprint, one line each: a name nothing answers to, a place nothing leads to. The file ships
// sound and nobody edits it in a project, so this is asked here and not at run time.
export function blueprintProblems(bp, { gates, units, payload, operations, stepsOf, PREDICATES, PLACES }) {
  const steps = stepsOf(bp), ids = steps.map((s) => s.id), out = [];
  const carried = new Set(steps.flatMap((s) => s.order?.payload ?? []));
  for (const p of Object.keys(payload)) if (!carried.has(p)) out.push(`payload field "${p}" is carried by no order`);
  const named = new Set([...steps.map((s) => s.when), ...bp.stages.map((s) => s.skip_when).filter(Boolean)]);
  for (const n of named) if (!Object.hasOwn(PREDICATES, n)) out.push(`no predicate is called "${n}"`);
  for (const p of Object.keys(PREDICATES)) if (!named.has(p)) out.push(`predicate "${p}" is used by no step`);
  for (const id of new Set(ids)) if (ids.filter((x) => x === id).length > 1) out.push(`step "${id}" is there twice`);
  if (steps.at(-1)?.when !== "always") out.push("the last step is conditional, so a run could have no next step");
  for (const s of steps.slice(0, -1)) if (s.when === "always") out.push(`step "${s.id}" always holds, so nothing after it is reached`);
  for (const s of steps) {
    if ((s.runs === "gate") !== !!s.gate) out.push(`step "${s.id}" runs ${s.runs} and names ${s.gate ? "a" : "no"} gate`);
    if (s.runs === "agent" && !s.order) out.push(`step "${s.id}" runs an agent and has no order`);
    if (s.gate) for (const k of ["name", "goal", "phase"]) if (!s[k]) out.push(`step "${s.id}" gives its gate no ${k}`);
    for (const u of s.usual ?? []) if (!Object.hasOwn(s.answers ?? {}, u)) out.push(`step "${s.id}" calls "${u}" usual, which is no answer of it`);
    if (s.runs === "gate" && !s.reads?.length) out.push(`step "${s.id}" gives its gate nothing to read`);
    if (s.order && !operations.includes(s.order.operation)) out.push(`step "${s.id}" orders "${s.order.operation}", which is no operation`);
    // With nothing allowed, frozen or its own, an order would arm a fence that holds nothing.
    if (s.order && !s.order.frozen?.length) out.push(`the order of step "${s.id}" freezes nothing`);
    for (const p of s.order?.payload ?? []) if (!Object.hasOwn(payload, p)) out.push(`step "${s.id}" carries "${p}", which nothing fills`);
    const { stem, allowed = [], frozen = [], own = [] } = s.order ?? {};
    for (const [, name] of [stem, ...allowed, ...frozen, ...own, ...(s.reads ?? []), ...(s.writes ?? []), ...(s.asks ?? [])].join(" ").matchAll(/<([^>]+)>/g)) if (!Object.hasOwn(PLACES, name)) out.push(`step "${s.id}" names <${name}>, which stands for nothing`);
    if (["agent", "loop"].includes(s.runs) && !units(s)) out.push(`step "${s.id}" names a unit that is not there: ${s.unit}`);
    if (!["gate", "none"].includes(s.runs) && !s.output) out.push(`step "${s.id}" has no output, so nothing says it is done`);
    for (const to of Object.values(s.answers ?? {})) if (!ids.includes(to)) out.push(`step "${s.id}" leads to "${to}", which is no step`);
    if (s.gate && String(Object.keys(s.answers ?? {}).sort()) !== String([...(gates[s.gate] ?? [])].sort())) out.push(`step "${s.id}" and gate ${s.gate} allow different answers`);
  }
  for (const g of Object.keys(gates)) if (steps.filter((s) => s.gate === g).length !== 1) out.push(`gate ${g} is crossed by ${steps.filter((s) => s.gate === g).length} steps`);
  return out;
}
