#!/usr/bin/env node
// Dispatch receipt — PostToolUse hook. The attestation that the SHIPPED skill ran.
//
// WHAT IT DEFENDS AGAINST, measured live rather than imagined. A worker dispatch that fails —
// plugin absent, disabled, or the wrong version loaded — comes back as `<tool_use_error>Unknown
// skill</tool_use_error>`, and the sub-agent then does the craft ITSELF from the prose in its own
// prompt. Everything downstream accepts the result: the artifacts are on disk, in exactly the right
// place, so the phase post-condition passes and the run advances. Both existing walls fire correctly
// and neither can help — the order gate validates the ORDER, the sandbox guard validates WHERE
// writes land, and an improvised write satisfies both. Nothing in the system attested WHICH SKILL
// produced an artifact, so a green run was consistent with zero shipped craft having been applied.
// That is not a failure, it is a FALSE GREEN, and it defeats "measured, not claimed" at the root:
// the measurement was "is the artifact on disk", which cannot distinguish skill-produced from
// improvised.
//
// WHY PostToolUse AND NOT PreToolUse. `PreToolUse` fires BEFORE the tool runs, so it cannot separate
// "the Skill returned" from "the Skill errored and the sub-agent improvised". It appears to catch the
// observed instance only by coupling — the plugin was not loaded, so these hooks were not registered
// either, so there was no receipt. The moment the environment is repaired, a dispatch that errors
// still gets a `PreToolUse` receipt written before it fails, and the fix expires exactly when the
// thing it guards starts working.
//
// WHAT WAS MEASURED, in a real session with the plugin loaded and a SUB-AGENT making the calls
// (every dispatch in this pipeline is a `Skill(...)` call made by a workflow leg, never by the main
// session, so a hook that is blind there is blind exactly where it is needed):
//
//   skill resolves and completes  →  PostToolUse fires, tool_response = {success, commandName}
//   skill name unknown            →  NO hook fires at all; the host rejects the name upstream
//   order missing → gate denies   →  PreToolUse deny, then nothing; a denied call never runs
//
// So the discriminator is stronger than a status field: A FAILED DISPATCH LEAVES NO ROW. The mere
// existence of a matching receipt is the wall; `dispatch_ok` is corroboration on top of it, recorded
// because a future host that reports failures through this event must not be able to satisfy the
// wall by firing at all.
//
// THE PLUGIN'S WORKERS ARE AGENT DEFINITIONS (`agents/<worker>.md`), and a dispatch of one is an
// `Agent` call whose result names the AGENT that ran (`tool_response.agentType`). An agent type the
// host cannot resolve is rejected upstream exactly as an unknown skill is, and the worker's skill is
// preloaded by the definition, so no `Skill` call happens inside it — the agent's name is the
// attestation, and the same result carries what the host measured (`totalTokens`, `totalDurationMs`,
// `resolvedModel`), recorded on the row so no session has to copy a figure by hand.
//
// THE MODEL THE CALL ASKED FOR IS RECORDED BESIDE THE ONE THAT RAN. The agent definitions say
// `model: inherit`, so a dispatch that carries no `model` runs on the launching session's model whatever
// the launch record asked for — measured across every archived run: the record said `sonnet` and the
// receipts of the runs that were compared named two different models. `model_requested` is the call's own
// `tool_input.model` (null when it carried none, which is "inherited", never a guess), and the ship gate
// reads `usage.model` against the launch record; without both columns a cost or a verdict can be read
// against a model that never ran.
//
// A SCOPE LAUNCHED IN THE BACKGROUND reports no agent at all: the result is "Async agent launched"
// plus an `agentId` (structured: `isAsync`, `status: "async_launched"`), because the host has not run
// anything yet. The host decides this: it launched every worker of a measured run in the background
// although no call carried `run_in_background`, so the receipt cannot wait for the call to ask. The
// result still carries the model the host resolved, which the row records beside the one asked for. Parallel scope builds are exactly that
// case, and without this arm the receipt hook went blind to every one of them. What the host did
// establish is that it accepted the call — an agent type it cannot resolve is rejected before this
// event — so the name the CALL carried (`subagent_type`) is the attestation, and the usage is null
// because there is none to record yet.
//
// WHAT IT WILL NOT ATTEST. A receipt is written only when the tool result NAMES the skill that ran
// (`tool_response.commandName`). An `Agent` dispatch whose prompt merely mentions `--order` gets no
// receipt: the prompt is a plan to dispatch, not evidence of one, and minting attestation from it
// would forge the exact fact this file exists to establish.
//
// EVERY WRITE IS INSIDE try/catch AND THIS HOOK NEVER DENIES (`lib/decision.mjs`). An unguarded
// `writeFileSync` in a hook body becomes `verdict:"error"` → exit 0 → the dispatch proceeds WITHOUT
// a receipt, and the phase then dies at ingest instead — a receipt channel that can break a run
// gets the whole layer disabled, which is the outcome this file exists to prevent.
//
// Contract: PostToolUse stdin JSON { tool_name, tool_input:{skill,args}, tool_response, cwd }.

import { appendFileSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { isMain } from "../kernel/core/argv.mjs";
import { dispatchReceipts, LOCAL } from "../kernel/lib/paths.mjs";
import { runHook, readStdin, settle, projectRoot } from "./lib/decision.mjs";
import { hostFrom, hostMismatch, effectiveHost, normalizePayload, isCodexSpawn, allowPayload } from "../kernel/core/host.mjs";
import { roster } from "../kernel/verify/skills.mjs";

/**
 * The `--order` matcher, character-for-character the one the PreToolUse order gate uses
 * (`kernel/verify/envelope.mjs`). Two dispatch hooks that disagree about what an order path IS
 * would gate one set of calls and attest another.
 */
export const ORDER_RE = /--order(?:\s+|=)(?:"([^"]+)"|'([^']+)'|(\S+))/;

/**
 * Pull the order path out of a dispatch's tool input.
 * @param {object} toolInput - The `tool_input` block from the hook payload.
 * @returns {string|null} The path as written, or null when no `--order` was threaded.
 */
export function orderPathFrom(toolInput) {
  const haystack = [toolInput?.skill_args, toolInput?.args, toolInput?.prompt].filter(Boolean).join(" ");
  const m = haystack.match(ORDER_RE);
  return m ? (m[1] || m[2] || m[3]) : null;
}

/**
 * Which skill actually ran, from the tool result.
 *
 * The host reports it NAMESPACED (`shapeup-sdlc-plugin:task-executor`) while a WorkOrder's `worker` field
 * carries the bare skill name (`task-executor`), so the comparison the ingest gate performs is only
 * meaningful against the segment after the last `:`.
 *
 * @param {object} toolResponse - The `tool_response` block from the hook payload.
 * @returns {string|null} The bare skill name, or null when the result names no command — which is
 *   the case for every dispatch that did not resolve to a skill.
 */
export function skillInvokedFrom(toolResponse) {
  const name = toolResponse?.commandName;
  if (typeof name !== "string" || !name) return null;
  return name.slice(name.lastIndexOf(":") + 1) || null;
}

/**
 * Did the host launch this `Agent` call in the background and accept it?
 *
 * A background launch returns no `agentType`: its result says the agent was launched and names an
 * `agentId`. Both must hold — a call asked to run in the background AND a result that reports a launch —
 * so a failed or empty result never counts as one.
 *
 * @param {object} toolResponse - The `tool_response` block of an `Agent` call.
 * @param {object} toolInput - The `tool_input` block of the same call.
 * @returns {boolean} True for an accepted background launch.
 */
export function backgroundLaunch(toolResponse, toolInput) {
  if (!toolResponse) return false;
  // The host's own account of the launch is the evidence: a structured result that says it was
  // asynchronous and names the agent it started. A host may run an agent in the background without
  // the call asking for it, so the call's flag is not required.
  if (typeof toolResponse === "object" && typeof toolResponse.agentId === "string" && toolResponse.agentId
    && (toolResponse.isAsync === true || toolResponse.status === "async_launched")) return true;
  // A host that reports the launch only as text: the call must have asked for the background.
  if (toolInput?.run_in_background !== true) return false;
  const text = typeof toolResponse === "string" ? toolResponse : JSON.stringify(toolResponse);
  return /\bagentId\b/.test(text) && /launched/i.test(text);
}

/**
 * Which worker an `Agent` dispatch ran, from the tool result — or, for a background launch, from the
 * name the accepted call carried.
 *
 * The host reports the agent NAMESPACED (`shapeup-sdlc-plugin:task-executor`); the bare name is compared
 * against the WorkOrder's `worker`, so a general-purpose agent that merely had `--order` in its prompt
 * attests as `general-purpose` and the ingest gate refuses it.
 *
 * @param {object} toolResponse - The `tool_response` block of an `Agent` call.
 * @param {object} [toolInput] - The `tool_input` block of the same call.
 * @returns {string|null} The bare agent name, or null when nothing names an agent.
 */
export function agentWorkerFrom(toolResponse, toolInput) {
  const name = typeof toolResponse?.agentType === "string" && toolResponse.agentType
    ? toolResponse.agentType
    : (backgroundLaunch(toolResponse, toolInput) ? toolInput?.subagent_type : null);
  if (typeof name !== "string" || !name) return null;
  return name.slice(name.lastIndexOf(":") + 1) || null;
}

/**
 * What the host measured for an `Agent` dispatch, as the leg row carries it.
 *
 * Absent figures stay null — a figure the host did not give is never inferred and never zero.
 *
 * @param {object} toolResponse - The `tool_response` block of an `Agent` call.
 * @returns {{tokens_total:(number|null), duration_ms:(number|null), model:(string|null)}} The usage.
 */
export function usageFrom(toolResponse) {
  const num = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  return {
    tokens_total: num(toolResponse?.totalTokens),
    duration_ms: num(toolResponse?.totalDurationMs),
    model: typeof toolResponse?.resolvedModel === "string" ? toolResponse.resolvedModel : null,
  };
}

/**
 * Build the receipt row for one dispatch.
 *
 * Exported so the suite can assert the row's SHAPE without a live session — the hook body is
 * otherwise reachable only through stdin.
 *
 * @param {object} order - The parsed WorkOrder the dispatch was aimed by.
 * @param {string} skillInvoked - The bare skill name the host reported running.
 * @param {object} payload - The whole hook payload, for the sub-agent provenance fields.
 * @returns {object} The row appended to the run's dispatch ledger.
 */
export function receiptRow(order, skillInvoked, payload) {
  return {
    at: new Date().toISOString(),
    order_id: order.order_id ?? null,
    run_id: order.run_id ?? null,
    worker_declared: order.worker ?? null,
    // The rules the kernel chose for this order (their revisions), or null when none was chosen — so "which
    // rules did this dispatch have" is a row, not a recollection.
    kb_load_set: Array.isArray(order.payload?.kb_load_set) ? order.payload.kb_load_set : null,
    skill_invoked: skillInvoked,
    // Where the claim comes from: the host's own report of which agent ran. A worker's self-report carries
    // `worker-reported` instead (`attest`).
    attestation: "host",
    // Corroboration, not the wall — see the header. `success` is absent on hosts that do not
    // report one, and an absent field must not read as a successful dispatch.
    dispatch_ok: payload?.tool_response?.success === true || payload?.tool_response?.status === "completed"
      || backgroundLaunch(payload?.tool_response, payload?.tool_input),
    tool: payload?.tool_name ?? null,
    // Present when the dispatch came from a sub-agent, absent when the operator called it directly.
    // That is the difference between an orchestrated leg and someone driving a skill by hand.
    agent_id: payload?.agent_id ?? payload?.tool_response?.agentId ?? null,
    agent_type: payload?.agent_type ?? payload?.tool_response?.agentType
      ?? (backgroundLaunch(payload?.tool_response, payload?.tool_input) ? payload.tool_input.subagent_type : null),
    // What the host measured for an Agent dispatch; null for a Skill call, which reports none.
    usage: payload?.tool_name === "Agent" ? usageFrom(payload.tool_response) : null,
    // The model the call asked for, as written; null when the call carried none and the agent inherited
    // the session's. Compared with `usage.model` by whoever reads the row, never reconciled here.
    model_requested: payload?.tool_name === "Agent" && typeof payload?.tool_input?.model === "string" && payload.tool_input.model
      ? payload.tool_input.model : null,
  };
}

// ---- Codex: the host attests the dispatch and the model, never the skill ---------------------------
//
// Codex names no skill in a `spawn_agent` result: it reports the agent it started (`agent_id`, or the
// `task_name` it was given), and when that agent stops it reports the model the agent ran on
// (`SubagentStop`). Those two facts are the host's own, so they are recorded as `host-dispatch` rows:
// one when the dispatch starts, one when the agent it started stops. Which skill the worker loaded is
// still only the worker's word (`attest`, `worker-reported`), so a `host-dispatch` row names no skill
// and can never nominate a lesson; what it settles is that the dispatch happened and on which model.

/**
 * The row a Codex `spawn_agent` dispatch leaves when it starts. Pure.
 * @param {object} order - The parsed WorkOrder.
 * @param {object} p - The normalized payload (`tool_name: "Agent"`, `host_tool: "spawn_agent"`).
 * @returns {object} A dispatch-ledger row.
 */
export function codexDispatchRow(order, p) {
  const r = p.tool_response ?? {};
  return {
    at: new Date().toISOString(),
    order_id: order.order_id ?? null,
    run_id: order.run_id ?? null,
    worker_declared: order.worker ?? null,
    kb_load_set: Array.isArray(order.payload?.kb_load_set) ? order.payload.kb_load_set : null,
    skill_invoked: null,
    attestation: "host-dispatch",
    stage: "start",
    dispatch_ok: typeof r.agent_id === "string" || typeof r.task_name === "string",
    tool: p.host_tool,
    agent_id: typeof r.agent_id === "string" ? r.agent_id : null,
    agent_type: p.tool_input?.subagent_type ?? null,
    // the host's own name for the agent it started (its path) outranks the name the call asked for
    task_name: (typeof r.task_name === "string" ? r.task_name : null) ?? p.tool_input?.task_name ?? null,
    usage: null,
    model_requested: typeof p.tool_input?.model === "string" && p.tool_input.model ? p.tool_input.model : null,
  };
}

/**
 * Every dispatch ledger under the project's run trace, newest run last. Never throws.
 * @param {string} root - The project root.
 * @returns {string[]} Ledger paths that exist.
 */
function allLedgers(root) {
  try {
    const local = dirname(dirname(dirname(dispatchReceipts(root, "x")))); // <root>/.shapeup
    return readdirSync(local).map((slug) => dispatchReceipts(root, slug)).filter((f) => { try { readFileSync(f); return true; } catch { return false; } });
  } catch { return []; }
}

/**
 * The start row a stopping agent belongs to, found by the agent id the host gave when it started.
 * @param {string} root - The project root.
 * @param {string} agentId - `SubagentStop.agent_id`.
 * @returns {object|null} The start row, or null when no dispatch started that agent.
 */
export function startRowFor(root, agentId) {
  if (!agentId) return null;
  let found = null;
  for (const f of allLedgers(root)) {
    for (const l of readFileSync(f, "utf8").split("\n")) {
      try { const r = JSON.parse(l); if (r.attestation === "host-dispatch" && r.stage === "start" && r.agent_id === agentId) found = r; } catch { /* skip */ }
    }
  }
  return found;
}

/**
 * The order path named in an agent's transcript: the first `--order` in it, which is the message that
 * started the agent. Reads at most the first 4 MiB. Never throws.
 * @param {string} path - `SubagentStop.agent_transcript_path`.
 * @returns {string|null} The order path as written, or null.
 */
export function orderFromTranscript(path) {
  if (typeof path !== "string" || !path) return null;
  try {
    const text = readFileSync(path, "utf8").slice(0, 4 * 1024 * 1024).replace(/\\"/g, '"');
    const m = text.match(ORDER_RE);
    return m ? (m[1] || m[2] || m[3]).replace(/[\\",]+$/, "") : null;
  } catch { return null; }
}

/** The latest start row of an order, or null. Never throws. */
function latestStartFor(root, orderId) {
  let found = null;
  for (const f of allLedgers(root)) {
    for (const l of readFileSync(f, "utf8").split("\n")) {
      try { const r = JSON.parse(l); if (r.attestation === "host-dispatch" && r.stage === "start" && r.order_id === orderId) found = r; } catch { /* skip */ }
    }
  }
  return found;
}

/**
 * Append one receipt to the run's dispatch ledger. Never throws.
 * @param {object} row - A {@link receiptRow}.
 * @param {string} cwd - Project root the LOCAL root resolves against.
 * @returns {string|null} The ledger path when the row reached disk, else null.
 */
export function writeReceipt(row, cwd) {
  try {
    const slug = String(row.order_id).split("/")[0];
    if (!slug) return null;
    const path = dispatchReceipts(cwd, slug);
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, JSON.stringify(row) + "\n");
    return path;
  } catch { return null; }
}

/**
 * The hook body — attest a completed dispatch, defer on everything else.
 * @returns {Promise<void>} Settles through {@link runHook}, which always exits 0.
 */
export async function main() {
  await runHook("dispatch-receipt", async () => {
    /**
     * Permit with the reason on the record. This hook has no deny path at all.
     *
     * THE SKILL NAME TRAVELS ON EVERY ROW, including the defers, and that is load-bearing rather
     * than decorative. A dispatch whose skill name does not resolve fires no hook at all — measured,
     * not assumed — so a row naming a skill is itself proof that THIS SESSION resolved THAT skill.
     * That is the one question a file-existence check cannot answer, and `verify dispatch` answers
     * it by reading these rows. Without the name here, the evidence exists and is unattributable.
     *
     * @param {string} reason - Why no receipt was written.
     * @param {string} [rule] - Which defer condition matched.
     * @returns {never} Does not return — settles the hook.
     */
    let host = hostFrom(process.argv.slice(2));
    const allowOut = () => (host === "antigravity" ? { emit: true, payload: allowPayload(host) } : {});
    const defer = (reason, rule) => settle({
      verdict: "allow", event: "PostToolUse", tool: p?.tool_name ?? null, cwd: p?.cwd, reason, rule,
      subject: p?.tool_input?.skill ?? null, ...allowOut(),
    });
    const raw = await readStdin();
    let p;
    try { p = JSON.parse(raw || "{}"); }
    catch (e) { settle({ verdict: "error", event: "PostToolUse", reason: `unparseable payload: ${e.message}`, ...allowOut() }); }

    host = effectiveHost(p, host);

    // Codex: an agent this run started has stopped; the host says which model it ran on.
    if (p.hook_event_name === "SubagentStop") {
      const root = projectRoot(p.cwd || process.cwd());
      // The first multi-agent version names the agent it started, so the start row is found by its id. The
      // second names none (its result carries only the task name), so the agent's own transcript is read
      // instead: the message that started it carries the order path, as the dispatch check required.
      let start = startRowFor(root, p.agent_id);
      if (!start) {
        const cited = orderFromTranscript(p.agent_transcript_path);
        let order = null;
        try { order = cited ? JSON.parse(readFileSync(resolve(p.cwd || process.cwd(), cited), "utf8")) : null; } catch { order = null; }
        if (!order?.order_id) defer("no dispatch of this run started that agent — nothing to attest", "no-start-row");
        start = { ...(latestStartFor(root, order.order_id) ?? codexDispatchRow(order, { host_tool: "spawn_agent", tool_input: {}, tool_response: {} })), agent_id: p.agent_id ?? null };
      }
      const row = {
        ...start, at: new Date().toISOString(), stage: "stop",
        usage: { tokens_total: null, duration_ms: null, model: typeof p.model === "string" && p.model ? p.model : null },
      };
      const written = writeReceipt(row, root);
      return {
        verdict: "allow", event: "SubagentStop", tool: "spawn_agent", cwd: root, subject: row.order_id,
        rule: written ? "receipt-written" : "receipt-write-failed",
        reason: written ? `dispatch receipt: ${row.order_id} stopped, host says it ran on ${row.usage.model ?? "an unreported model"}`
          : `dispatch receipt could not be written for ${row.order_id}`,
      };
    }

    p = normalizePayload(p, host);
    if (host === "antigravity" && p.tool_name !== "Agent" && p.tool_name !== "Skill") {
      let workers = [];
      try { workers = roster(); } catch { workers = []; }
      if ([...workers, "gate-agent"].includes(p.tool_name)) {
        const ti = p.tool_input && typeof p.tool_input === "object" ? p.tool_input : {};
        const prompt = typeof ti.Prompt === "string" ? ti.Prompt
          : typeof ti.prompt === "string" ? ti.prompt
          : typeof ti.message === "string" ? ti.message : "";
        p = { ...p, tool_name: "Agent", host_tool: p.tool_name, tool_input: { prompt, subagent_type: p.tool_name, model: ti.Model ?? ti.model } };
      }
    }
    if (host === "antigravity" && p.tool_name === "Agent") {
      const cited = orderPathFrom(p.tool_input);
      if (!cited) defer("no --order threaded — not an orchestrated dispatch", "no-order");
      const cwd = p.cwd || process.cwd();
      const root = projectRoot(cwd);
      let order;
      try { order = JSON.parse(readFileSync(resolve(cwd, cited), "utf8")); }
      catch (e) { defer(`order not readable (${e.message}) — cannot attest a dispatch it cannot identify`, "order-unreadable"); }
      if (!order?.order_id) defer("order carries no order_id — nothing to key a receipt by", "order-unkeyed");
      const r = p.tool_response && typeof p.tool_response === "object" ? p.tool_response : {};
      const row = {
        at: new Date().toISOString(),
        order_id: order.order_id ?? null,
        run_id: order.run_id ?? null,
        worker_declared: order.worker ?? null,
        kb_load_set: Array.isArray(order.payload?.kb_load_set) ? order.payload.kb_load_set : null,
        skill_invoked: null,
        attestation: "host-dispatch",
        dispatch_ok: !r.error,
        tool: p.host_tool ?? p.tool_name,
        agent_id: typeof r.agent_id === "string" ? r.agent_id : null,
        agent_type: p.tool_input?.subagent_type ?? null,
        usage: usageFrom(r),
        model_requested: typeof p.tool_input?.model === "string" && p.tool_input.model ? p.tool_input.model : null,
      };
      const written = writeReceipt(row, root);
      return {
        verdict: "allow", event: "PostToolUse", tool: row.tool, cwd: root, subject: row.order_id,
        rule: written ? "receipt-written" : "receipt-write-failed",
        reason: written
          ? `dispatch receipt: ${row.order_id} ran ${row.agent_type ?? "(unnamed)"} (declared ${row.worker_declared}, ok=${row.dispatch_ok})`
          : `dispatch receipt could not be written for ${row.order_id}`,
        ...allowOut(),
      };
    }
    if (isCodexSpawn(p.host_tool)) {
      const cited = orderPathFrom(p.tool_input);
      if (!cited) defer("no --order threaded — not an orchestrated dispatch", "no-order");
      const cwd = p.cwd || process.cwd();
      const root = projectRoot(cwd);
      let order;
      try { order = JSON.parse(readFileSync(resolve(cwd, cited), "utf8")); }
      catch (e) { defer(`order not readable (${e.message}) — cannot attest a dispatch it cannot identify`, "order-unreadable"); }
      if (!order?.order_id) defer("order carries no order_id — nothing to key a receipt by", "order-unkeyed");
      const row = codexDispatchRow(order, p);
      const written = writeReceipt(row, root);
      return {
        verdict: "allow", event: "PostToolUse", tool: "spawn_agent", cwd: root, subject: row.order_id,
        rule: written ? "receipt-written" : "receipt-write-failed",
        reason: written ? `dispatch receipt: ${row.order_id} started agent ${row.agent_id ?? row.task_name ?? "(unnamed)"} (declared ${row.worker_declared}, ok=${row.dispatch_ok})`
          : `dispatch receipt could not be written for ${row.order_id}`,
      };
    }

    if (p.tool_name !== "Skill" && p.tool_name !== "Agent") {
      const mm = hostMismatch(p, hostFrom(process.argv.slice(2)));
      if (mm) defer(mm, "host-mismatch");
      defer(`${p.tool_name ?? "no tool_name"} is not a dispatch tool — out of scope`, "not-a-dispatch");
    }
    // The gate agent takes no order, so it leaves no worker receipt; what the host measured for it is still the only
    // record of how long a run spends deciding. It goes in a file of its own: nothing that reads worker receipts
    // (the model floor, the attempt count) should meet it.
    if (p.tool_name === "Agent" && agentWorkerFrom(p.tool_response, p.tool_input) === "gate-agent") {
      const root = projectRoot(p.cwd || process.cwd());
      // `defer` ends the hook by throwing, so it is called outside the try: caught here, a timed dispatch would be
      // ledgered as one with no run to time it against.
      let missed = null;
      try {
        const slug = JSON.parse(readFileSync(join(root, LOCAL, "active-scope"), "utf8")).slug;
        const file = join(dirname(dispatchReceipts(root, slug)), "gate-agent.jsonl");
        mkdirSync(dirname(file), { recursive: true });
        appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), usage: usageFrom(p.tool_response) }) + "\n");
      } catch (e) { missed = e.code ?? e.message; }
      if (missed) defer(`gate agent ran with no open run to time it against: ${missed}`, "no-order");
      defer("gate agent timed — it takes no order and is not attested as a worker", "gate-timed");
    }
    const cited = orderPathFrom(p.tool_input);
    if (!cited) defer("no --order threaded — not an orchestrated dispatch", "no-order");

    const skillInvoked = p.tool_name === "Agent"
      ? (agentWorkerFrom(p.tool_response, p.tool_input) ?? skillInvokedFrom(p.tool_response))
      : skillInvokedFrom(p.tool_response);
    if (!skillInvoked) {
      // A host result that does not name what ran. Attesting here would mint the fact rather than
      // record it.
      defer("dispatch result names no resolved skill or agent — nothing to attest", "no-skill-named");
    }

    // The order path is relative to the shell; the receipt file is relative to the project root
    // (see `projectRoot`) — the same ledger whichever folder the dispatch was issued from.
    const cwd = p.cwd || process.cwd();
    const root = projectRoot(cwd);
    const orderPath = resolve(cwd, cited);
    let order;
    try { order = JSON.parse(readFileSync(orderPath, "utf8")); }
    catch (e) { defer(`order not readable (${e.message}) — cannot attest a dispatch it cannot identify`, "order-unreadable"); }
    if (!order?.order_id) defer("order carries no order_id — nothing to key a receipt by", "order-unkeyed");

    const row = receiptRow(order, skillInvoked, p);
    const written = writeReceipt(row, root);
    return {
      verdict: "allow", event: "PostToolUse", tool: p.tool_name, cwd: root, subject: row.order_id,
      rule: written ? "receipt-written" : "receipt-write-failed",
      reason: written
        ? `dispatch receipt: ${row.order_id} ran ${skillInvoked} (declared ${row.worker_declared}, ok=${row.dispatch_ok})`
        : `dispatch receipt could not be written for ${row.order_id} — this attempt cannot be counted as attested`,
      ...allowOut(),
    };
  });
}

if (isMain(import.meta.url)) main();
