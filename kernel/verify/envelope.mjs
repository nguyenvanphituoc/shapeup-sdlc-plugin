// envelope — Shape Up's envelope gate: the shipped schemas directory, the WorkOrder schema and the
// words the dispatch gate denies with, handed to the validator in `../core/envelope.mjs`.
import { readFileSync } from "node:fs";
import { resolve, dirname, basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "../core/envelope.mjs";
import * as hook from "../shapeup/hook.mjs";
import { openedPredicate } from "../core/order.mjs";
import { LOCAL, openedOrders } from "../shapeup/paths.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const SCHEMAS_DIR = resolve(HERE, "../schemas");

/**
 * An orchestrated order filed in a run's `orders/` leaves only once it was opened: the write fence counts
 * opened orders, so dispatching a draft would run the worker with nothing holding its substrate.
 */
function precondition(orderPath, order) {
  const run = dirname(dirname(orderPath));
  if (order?.mode !== "orchestrated" || basename(dirname(orderPath)) !== "orders" || basename(dirname(run)) !== LOCAL) return null;
  if (openedPredicate(openedOrders(dirname(dirname(run)), basename(run)))(order)) return null;
  return {
    rule: "order-not-opened",
    reason: `WorkOrder gate — ${orderPath} is not open, so the write fence is not holding its substrate. Run \`harness.mjs order open --slug ${basename(run)} --order "${orderPath}"\`, then dispatch.`,
  };
}

function workerList() {
  return JSON.parse(readFileSync(join(SCHEMAS_DIR, "domain.schema.json"), "utf8")).$defs.WorkerName.enum;
}

/** The plugin's worker agents exist only as dispatched forms; by hand, the skill of the same name is the way. */
function orderRequired(p) {
  if (p.tool_name !== "Agent") return null;
  const raw = String(p.tool_input?.subagent_type ?? "");
  const name = raw.replace(/^shapeup-sdlc-plugin:/, "");
  const workers = workerList();
  const isNamespaced = raw.startsWith("shapeup-sdlc-plugin:");
  const isBareAntigravity = p.host_tool === "invoke_subagent" || workers.includes(p.host_tool);
  if (!workers.includes(name) || (!isNamespaced && !isBareAntigravity)) return null;
  return `WorkOrder gate — ${raw} is dispatched with \`--order "<path>"\` and nothing else. Write and open the order first, or use the ${name} skill by hand.`;
}

const PROFILE = {
  precondition,
  orderRequired,
  agents: workerList(),
  schemasDir: SCHEMAS_DIR,
  orderSchema: "work-order.schema.json",
  hook,
  messages: {
    missing: (p) => `WorkOrder gate — order file not found: ${p}. Write the order first (resources/orders.md in the building skill) — a worker must never be dispatched against a dangling order.`,
    invalid: (p, errors) => `WorkOrder gate — ${p} fails schema validation: ${errors.slice(0, 5).join("; ")}. A malformed order never reaches a worker; fix the order, open it and re-dispatch.`,
    unreadable: (p, why) => `WorkOrder gate — ${p} is not readable JSON (${why}).`,
  },
};

export const ARGV_SPEC = core.ARGV_SPEC;
/** Validate a value against the schema subset the envelope schemas use; siblings resolve from the shipped schemas. */
export const validate = (data, schema, schemaDir = SCHEMAS_DIR) => core.validate(data, schema, schemaDir, SCHEMAS_DIR);
export const validateFile = (envelopePath, schemaPath) => core.validateFile(envelopePath, schemaPath, SCHEMAS_DIR);
/** Validate an envelope against its schema, or run as the PreToolUse gate when given no args. */
export const cli = (rawArgv) => core.cli(rawArgv, PROFILE);
