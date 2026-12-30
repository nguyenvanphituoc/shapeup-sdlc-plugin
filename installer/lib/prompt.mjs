// Zero-dependency interactive prompts and plan preview formatter for the installer.
// Uses only Node's built-in `readline/promises` and accepts injectable streams for tests.
import { createInterface } from "node:readline/promises";
import { existsSync, readFileSync } from "node:fs";

/**
 * Create a lightweight interactive prompter bound to `input`/`output` streams.
 * @param {{input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream}} [io]
 */
export function createPrompter({ input = process.stdin, output = process.stdout } = {}) {
  const rl = createInterface({ input, output });
  const write = (text) => output.write(text);

  async function ask(question, defaultValue = "") {
    const suffix = defaultValue ? ` [${defaultValue}]` : "";
    const answer = (await rl.question(`${question}${suffix}: `)).trim();
    return answer || defaultValue;
  }

  async function confirm(question, { defaultYes = false } = {}) {
    const hint = defaultYes ? "[Y/n]" : "[y/N]";
    const answer = (await rl.question(`${question} ${hint} `)).trim().toLowerCase();
    if (!answer) return defaultYes;
    return answer === "y" || answer === "yes";
  }

  async function choose(question, options, defaultIndex = 0) {
    write(`\n${question}\n`);
    options.forEach((opt, i) => {
      const mark = i === defaultIndex ? " (default)" : "";
      write(`  ${i + 1}) ${opt.label}${mark}\n`);
    });
    for (let tries = 0; tries < 5; tries++) {
      const raw = (await rl.question(`Select [1-${options.length}] (default ${defaultIndex + 1}): `)).trim().toLowerCase();
      if (!raw) return options[defaultIndex].value;
      const byIndex = Number.parseInt(raw, 10);
      if (Number.isInteger(byIndex) && String(byIndex) === raw && byIndex >= 1 && byIndex <= options.length) {
        return options[byIndex - 1].value;
      }
      const byValue = options.find((o) => o.value.toLowerCase() === raw);
      if (byValue) return byValue.value;
      write(`  Please enter a number between 1 and ${options.length}.\n`);
    }
    return options[defaultIndex].value;
  }

  async function chooseAction(question = "Proceed with these changes?") {
    const hint = "[y]es / [c]ustomize / [n]o (default: n)";
    for (let tries = 0; tries < 5; tries++) {
      const raw = (await rl.question(`${question} ${hint}: `)).trim().toLowerCase();
      if (!raw || raw === "n" || raw === "no") return "no";
      if (raw === "y" || raw === "yes") return "yes";
      if (raw === "c" || raw === "customize") return "customize";
      write("  Please enter y (yes), c (customize), or n (no).\n");
    }
    return "no";
  }

  return { ask, confirm, choose, chooseAction, close: () => rl.close() };
}

/**
 * Classify one plan operation without touching disk.
 * @param {object} op - A plan operation from `step.plan(ctx)`.
 * @returns {"create"|"update"|"unchanged"|"append"|"copy"|"mkdir"|"run"|"note"}
 */
export function classifyOp(op) {
  if (op.op === "note") return "note";
  if (op.op === "run") return "run";
  if (op.op === "mkdir") return "mkdir";
  if (op.op === "append") return "append";
  if (op.op === "copy") return "copy";
  if (op.op === "write") {
    if (!existsSync(op.path)) return "create";
    try {
      return readFileSync(op.path, "utf8") === op.content ? "unchanged" : "update";
    } catch {
      return "update";
    }
  }
  return "run";
}

/** Count actionable (non-note, non-unchanged) operations in a list. */
export function countActionable(ops) {
  return ops.filter((o) => {
    const kind = classifyOp(o);
    return kind !== "note" && kind !== "unchanged";
  }).length;
}

/**
 * Render a human-readable summary of planned steps before asking for confirmation.
 * @param {Array<{step: {id: string}, ops: object[]}>} planned
 * @param {(p: string) => string} rel
 * @returns {{text: string, actionable: number}}
 */
export function formatPlanSummary(planned, rel) {
  const lines = ["", "Planned changes:"];
  let actionable = 0;
  for (const { step, ops } of planned) {
    const visible = ops.filter((o) => {
      const k = classifyOp(o);
      return k !== "note" && k !== "unchanged";
    });
    if (!visible.length) {
      lines.push(`  • ${step.id}: already up to date`);
      continue;
    }
    lines.push(`  • ${step.id} (${visible.length}):`);
    for (const o of visible) {
      const kind = classifyOp(o);
      actionable++;
      if (kind === "run") lines.push(`      [run]    ${o.describe}`);
      else lines.push(`      [${kind.padEnd(6)}] ${rel(o.path ?? o.to)}`);
    }
  }
  lines.push("");
  if (actionable === 0) lines.push("No files or settings need to be changed.");
  else lines.push(`Total: ${actionable} pending change(s).`);
  return { text: lines.join("\n") + "\n", actionable };
}
