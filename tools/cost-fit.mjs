#!/usr/bin/env node
// cost-fit — what does a run cost in tokens, and how much of that is the harness?
//
//   node tools/cost-fit.mjs <consumer-project-dir> [<dir> ...] [--json]
//
// The dispatch receipts name each worker but the host leaves their token counts null, so the tokens come
// from Claude Code's own transcripts (~/.claude/projects/<project>/<session>/subagents/agent-<id>.jsonl),
// joined to a run by time window [receipt.started_at, close.at] and to a role by the agent's type.
// Tokens spent by the loop itself are the main-session assistant turns inside the same window.
//
// Model:  T = F + m·V
//   V  work a plain session would also do: the first build attempt of each slice
//   m  repeat factor on that work: (all build tokens) / V
//   F  everything else the harness adds: loop, plan, gates, evaluation, hunt, retro
// F is read per run, and also fitted as the intercept of  T ~ V  across runs (needs several runs).
// V is a stand-in for a plain session, not a measurement of one: say so wherever the ratio is quoted.
//
// Zero dependencies. Read-only: it never writes into the project it measures.
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";

const TRACE = [".shape", "up"].join(""); // the run-trace folder name, spelled so this file never names it whole
// Relative price of a token kind, input = 1 (a typical published ratio; change here if prices move).
const W = { input: 1, cacheWrite: 1.25, cacheRead: 0.1, output: 5 };

const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const readLines = (p) => { try { return readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } };

/** Sum the usage of one transcript's assistant turns, once per message id (a turn is logged in pieces). */
function sumTranscript(rows, from = -Infinity, to = Infinity) {
  const byId = new Map();
  for (const r of rows) {
    const u = r.message?.usage;
    if (!u || r.type !== "assistant") continue;
    const t = Date.parse(r.timestamp);
    if (t < from || t > to) continue;
    byId.set(r.message.id ?? r.uuid, u); // the last piece of a message carries its final counts
  }
  const s = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, turns: byId.size };
  for (const u of byId.values()) {
    s.input += u.input_tokens ?? 0;
    s.cacheWrite += u.cache_creation_input_tokens ?? 0;
    s.cacheRead += u.cache_read_input_tokens ?? 0;
    s.output += u.output_tokens ?? 0;
  }
  return s;
}
const add = (a, b) => ({ input: a.input + b.input, cacheWrite: a.cacheWrite + b.cacheWrite, cacheRead: a.cacheRead + b.cacheRead, output: a.output + b.output, turns: a.turns + b.turns });
const zero = () => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0, turns: 0 });
const raw = (s) => s.input + s.cacheWrite + s.cacheRead + s.output;
const eff = (s) => s.input * W.input + s.cacheWrite * W.cacheWrite + s.cacheRead * W.cacheRead + s.output * W.output;

/** Every transcript directory Claude Code keeps for a project path. */
function transcriptDir(projectDir) {
  return join(homedir(), ".claude", "projects", resolve(projectDir).replace(/[/.]/g, "-"));
}

function loadSubagents(tdir) {
  const out = [];
  if (!existsSync(tdir)) return out;
  for (const sess of readdirSync(tdir)) {
    const sub = join(tdir, sess, "subagents");
    if (!existsSync(sub) || !statSync(sub).isDirectory()) continue;
    for (const f of readdirSync(sub)) {
      if (!f.endsWith(".jsonl")) continue;
      const id = f.replace(/^agent-|\.jsonl$/g, "");
      const meta = readJson(join(sub, f.replace(/\.jsonl$/, ".meta.json"))) ?? {};
      const rows = readLines(join(sub, f));
      const ts = rows.map((r) => Date.parse(r.timestamp)).filter(Number.isFinite);
      if (!ts.length) continue;
      out.push({ id, type: (meta.agentType ?? "unknown").replace(/^.*:/, ""), start: Math.min(...ts), usage: sumTranscript(rows) });
    }
  }
  return out;
}

function loadMain(tdir) {
  const out = [];
  if (!existsSync(tdir)) return out;
  for (const f of readdirSync(tdir)) if (f.endsWith(".jsonl")) out.push(readLines(join(tdir, f)));
  return out;
}

function measureRun(projectDir, slug, subs, mains) {
  const base = join(projectDir, TRACE, slug);
  const receipt = readJson(join(base, "receipt.json"));
  const close = readJson(join(base, "close.json"));
  if (!receipt || !close) return null;
  const from = Date.parse(receipt.started_at), to = Date.parse(close.at);
  if (!(from < to)) return null;

  // Receipts: which agent ran which order → build attempts per slice.
  const disp = readLines(join(base, "receipts", "dispatch.jsonl")).filter((r) => r.agent_id);
  const orderOf = new Map(disp.map((r) => [r.agent_id, r.order_id]));
  const inWin = subs.filter((s) => s.start >= from && s.start <= to);

  const by = { build: zero(), eval: zero(), hunt: zero(), gate: zero(), other: zero() };
  const firstAttempt = new Map(); // slice → tokens of its a1 build
  let attempts = 0, rounds = 0;
  const slices = new Set();
  for (const s of inWin) {
    const role = { "task-executor": "build", "spec-evaluator": "eval", "qa-edge-hunter": "hunt", "gate-agent": "gate" }[s.type] ?? "other";
    by[role] = add(by[role], s.usage);
    if (role === "build") {
      const m = /^[^/]+\/(S\d+)-r(\d+)-a(\d+)/.exec(orderOf.get(s.id) ?? "");
      if (m) {
        attempts++; slices.add(m[1]); rounds = Math.max(rounds, +m[2]);
        if (m[3] === "1" && m[2] === "1") firstAttempt.set(m[1], s.usage);
      }
    }
  }
  let loop = zero();
  for (const rows of mains) loop = add(loop, sumTranscript(rows.filter((r) => !r.isSidechain), from, to));

  const total = [loop, ...Object.values(by)].reduce(add, zero());
  let V = zero();
  for (const u of firstAttempt.values()) V = add(V, u);
  const verdict = close.status;
  return {
    slug, status: verdict, minutes: Math.round((to - from) / 60000),
    slices: slices.size, attempts, rounds, dispatches: inWin.length,
    tokens: { loop, ...by, total, V },
  };
}

// ---- fitting ----------------------------------------------------------------------------------
function ols(xs, ys) {
  const n = xs.length;
  if (n < 3) return null;
  const mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); syy += (ys[i] - my) ** 2; }
  if (!sxx) return null;
  const slope = sxy / sxx, intercept = my - slope * mx;
  return { n, slope, intercept, r2: syy ? (sxy * sxy) / (sxx * syy) : 1 };
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? (n / 1e3).toFixed(0) + "k" : String(Math.round(n)));

function analyse(runs) {
  const rows = runs.map((r) => {
    const T = eff(r.tokens.total), V = eff(r.tokens.V), B = eff(r.tokens.build);
    return { slug: r.slug, status: r.status, S: r.slices, A: r.attempts, R: r.rounds, N: r.dispatches, min: r.minutes,
      T, V, F: T - B, B, m: V ? B / V : null, ratio: V ? T / V : null,
      share: Object.fromEntries(["loop", "build", "eval", "hunt", "gate", "other"].map((k) => [k, T ? eff(r.tokens[k]) / T : 0])),
      rawTotal: raw(r.tokens.total), loopTurns: r.tokens.loop.turns, loopKinds: r.tokens.loop, allKinds: r.tokens.total };
  }).filter((r) => r.V > 0);
  const ok = rows.filter((r) => r.status === "shipped");
  return {
    rows,
    fit: ols(ok.map((r) => r.V), ok.map((r) => r.T)),
    medianRatio: ok.length ? median(ok.map((r) => r.ratio)) : null,
    medianM: ok.length ? median(ok.map((r) => r.m)) : null,
    medianF: ok.length ? median(ok.map((r) => r.F)) : null,
    perSlice: ols(ok.map((r) => r.S), ok.map((r) => r.F)),
  };
}

// ---- main -------------------------------------------------------------------------------------
const args = process.argv.slice(2);
const asJson = args.includes("--json");
const dirs = args.filter((a) => !a.startsWith("--")).map((d) => resolve(d));
if (!dirs.length) { console.error("usage: node tools/cost-fit.mjs <consumer-project-dir> [...] [--json]"); process.exit(2); }

const report = {};
for (const dir of dirs) {
  const tdir = transcriptDir(dir);
  const subs = loadSubagents(tdir), mains = loadMain(tdir);
  const traceDir = join(dir, TRACE);
  const slugs = existsSync(traceDir) ? readdirSync(traceDir).filter((s) => existsSync(join(traceDir, s, "receipt.json"))) : [];
  const runs = slugs.map((s) => measureRun(dir, s, subs, mains)).filter(Boolean);
  report[dir] = { transcripts: tdir, subagents: subs.length, ...analyse(runs) };
}
if (asJson) { console.log(JSON.stringify(report, null, 2)); process.exit(0); }

for (const [dir, r] of Object.entries(report)) {
  console.log(`\n== ${dir}\n   ${r.subagents} subagent transcripts; tokens are price-weighted (input 1, cache write 1.25, cache read 0.1, output 5)`);
  console.log("   slug".padEnd(32) + "status".padEnd(11) + "S  A  R  N   min    T       V       F       m     T/V   loop  build eval  hunt  gate");
  for (const x of r.rows) {
    const p = (k) => (x.share[k] * 100).toFixed(0).padStart(3) + "%";
    console.log(`   ${x.slug.padEnd(29)}${x.status.padEnd(11)}${String(x.S).padEnd(3)}${String(x.A).padEnd(3)}${String(x.R).padEnd(3)}${String(x.N).padEnd(4)}${String(x.min).padEnd(6)}${fmt(x.T).padEnd(8)}${fmt(x.V).padEnd(8)}${fmt(x.F).padEnd(8)}${x.m.toFixed(2).padEnd(6)}${x.ratio.toFixed(2).padEnd(6)}${p("loop")}  ${p("build")}  ${p("eval")}  ${p("hunt")}  ${p("gate")}`);
  }
  const mix = (pick) => {
    const k = r.rows.reduce((a, x) => add(a, x[pick]), zero());
    const w = { input: k.input * W.input, cacheWrite: k.cacheWrite * W.cacheWrite, cacheRead: k.cacheRead * W.cacheRead, output: k.output * W.output };
    const tw = w.input + w.cacheWrite + w.cacheRead + w.output, tr = raw(k);
    const pc = (a, b) => (b ? ((a / b) * 100).toFixed(0) : "0").padStart(3) + "%";
    return `raw ${fmt(tr)} [in ${pc(k.input, tr)} write ${pc(k.cacheWrite, tr)} read ${pc(k.cacheRead, tr)} out ${pc(k.output, tr)}] weighted ${fmt(tw)} [in ${pc(w.input, tw)} write ${pc(w.cacheWrite, tw)} read ${pc(w.cacheRead, tw)} out ${pc(w.output, tw)}], ${k.turns} turns`;
  };
  console.log(`   token mix, whole run: ${mix("allKinds")}`);
  console.log(`   token mix, loop only: ${mix("loopKinds")}`);
  if (r.medianRatio != null) console.log(`   shipped runs: median T/V ${r.medianRatio.toFixed(2)}, median m ${r.medianM.toFixed(2)}, median F ${fmt(r.medianF)}`);
  if (r.fit) console.log(`   fit T = F + m·V over ${r.fit.n} shipped runs: F ${fmt(r.fit.intercept)}, m ${r.fit.slope.toFixed(2)}, R² ${r.fit.r2.toFixed(2)}`);
  else console.log("   fit T = F + m·V: fewer than 3 shipped runs, not fitted");
  if (r.perSlice) console.log(`   overhead per slice: F = ${fmt(r.perSlice.intercept)} + ${fmt(r.perSlice.slope)}·S (R² ${r.perSlice.r2.toFixed(2)})`);
}
