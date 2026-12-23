// signal-names — the failure-class vocabulary, read off the schema, in a module light enough for a hook to import.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCHEMA = join(dirname(fileURLToPath(import.meta.url)), "../schemas/domain.schema.json");

/** The KbSignal vocabulary. */
export const signalNames = () => JSON.parse(readFileSync(SCHEMA, "utf8")).$defs.KbSignal.enum;

/**
 * Classes that say a round or an attempt was spent and not what went wrong. They choose which rules load; a lesson
 * cannot target one, because almost every run has it and so nothing could show whether the rule held.
 */
export const CONSEQUENCES = ["round.ge2", "attempt.ge2"];

/**
 * The pathology id a signal names (`pathology.PA3` → `PA3`), or null when the vocabulary lacks it — so the id a
 * hook writes is one the vocabulary holds, and renaming it in one place cannot leave the other behind.
 */
export function pathologyId(signal) {
  try { return signalNames().includes(signal) ? signal.split(".")[1] : null; } catch { return null; }
}
