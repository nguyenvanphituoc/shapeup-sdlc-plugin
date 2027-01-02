#!/usr/bin/env node
// Structural test layer — the runner.
//
// Zero dependencies, zero network, no Claude calls. Every module executes shipped code against a
// fixture, or validates a shipped file, or reads a shipped instruction against the thing it names;
// none asserts wording. One shared context (tests/lib/harness.mjs) goes through each module in
// order, a module that throws is recorded as one failure and the suite goes on, and the last module
// runs after the rest so the checks floor sees every check.
//
// Usage:  node tests/structural.mjs        (exit 0 = pass, 1 = fail)
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeCtx } from "./lib/harness.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HERE = dirname(fileURLToPath(import.meta.url));
const ctx = makeCtx(ROOT);

const MODULES = [
  "01-manifests.mjs",
  "02-agents-and-skills.mjs",
  "03-fence.mjs",
  "04-ledger.mjs",
  "05-t0.mjs",
  "06-gate.mjs",
  "07-envelope.mjs",
  "08-shipped-set.mjs",
  "09-init.mjs",
  "10-oracles.mjs",
  "11-skill-anatomy.mjs",
  "12-layers.mjs",
  "13-core-profile.mjs",
  "14-host-seam.mjs",
  "15-init-steps.mjs",
  "16-codex-adapter.mjs",
  "17-codex-install.mjs",
  "18-kb-format.mjs",
  "19-kb-select.mjs",
  "20-kb-signal.mjs",
  "21-kb-learn.mjs",
  "22-kb-probation.mjs",
  "23-kb-checks.mjs",
  "24-codex-plugin.mjs",
  "25-one-workflow.mjs",
  "26-plan.mjs",
  "27-gate-evidence.mjs",
  "28-run-integrity.mjs",
  "29-t0-revert.mjs",
  "30-round-once.mjs",
  "31-proofs.mjs",
  "32-feedback-and-fix.mjs",
  "33-failure-posture.mjs",
  "34-kb-score.mjs",
  "35-blueprint.mjs",
  "36-order-drafts.mjs",
  "37-units.mjs",
  "38-one-source.mjs",
  "39-antigravity-adapter.mjs",
  "40-antigravity-install.mjs",
  "41-interactive-init.mjs",
  "42-verify-environment.mjs",
  "43-held-dispatch.mjs",
];

// The floor: a refactor that silently deletes checks must fail loudly rather than read green.
const CHECKS_FLOOR = 190;

for (const file of MODULES) {
  try {
    const mod = await import(join(HERE, "structural", file));
    await mod.run(ctx);
  } catch (e) {
    ctx.fail(`${file} threw: ${e.stack || e.message}`);
  }
}

if (ctx.checks < CHECKS_FLOOR) ctx.fail(`only ${ctx.checks} checks ran; the floor is ${CHECKS_FLOOR}`);
console.log(`\n${ctx.checks} checks, ${ctx.failures} failure(s)`);
process.exit(ctx.failures ? 1 : 0);
