// workflow — the blueprint read once, and the gate table it holds. It imports nothing of the kernel, so every module may read it.
import { readFileSync } from "node:fs";

export const BLUEPRINT = JSON.parse(readFileSync(new URL("./blueprint.json", import.meta.url), "utf8"));
export const stepsOf = (bp = BLUEPRINT) => bp.stages.flatMap((s) => s.steps);

/** The step that crosses each gate, by the gate's id, in the order a run meets them. */
export const GATES = Object.fromEntries(stepsOf().filter((s) => s.gate).map((s) => [s.gate, s]));
export const GATE_IDS = Object.keys(GATES);
/** The answers each gate allows. An answer that means nothing at a gate is refused there, never coerced. */
export const VALID_BY_GATE = Object.fromEntries(GATE_IDS.map((g) => [g, Object.keys(GATES[g].answers)]));

/** Ids an earlier version used. A committed rule that still names one is read as the gate that took its place. */
export const RETIRED_GATES = { L1a: "L1", "L1a.5": "L1", L1b: "L1" };
