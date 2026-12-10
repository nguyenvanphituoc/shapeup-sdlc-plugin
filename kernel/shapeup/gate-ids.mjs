// gate-ids — the eight gate ids, in a module that imports nothing, so the gate table and the rule table can
// both read them without importing each other.
export const GATE_IDS = ["L0", "L1", "L2", "L3", "QA", "H", "L4", "COACH-1"];

/** Ids an earlier version used. A committed rule that still names one is read as the gate that took its place. */
export const RETIRED_GATES = { L1a: "L1", "L1a.5": "L1", L1b: "L1" };
