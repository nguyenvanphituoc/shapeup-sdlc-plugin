#!/usr/bin/env node
// replay-next — would `run next` have sent finished runs where they went?
//
//   node tools/replay-next.mjs <consumer-project-dir> [<dir> ...] [--json]
//
// For every answered gate of every closed run, the run's trace is rebuilt in a scratch folder as it stood just before
// that answer (ledger rows by order and time, files by their modification time) and `run next` is asked. It should name
// that gate. A trace does not keep everything: a file written twice carries only its last time, and plan.md only its last
// text. Where that explains a miss the miss is counted apart, never as a match. Read-only on the projects it reads.
import { readFileSync, readdirSync, existsSync, statSync, mkdirSync, writeFileSync, copyFileSync, utimesSync, rmSync, mkdtempSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { tmpdir } from "node:os";
import { next } from "../kernel/shapeup/blueprint.mjs";
import { LOCAL, SHARED } from "../kernel/lib/paths.mjs";

const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const lines = (p) => { try { return readFileSync(p, "utf8").split("\n").filter(Boolean); } catch { return []; } };
const ms = (l, k) => { try { return Date.parse(JSON.parse(l)[k]); } catch { return NaN; } };
const walk = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)])) : []);
const KEEP = /^(orders|results|rounds|build|feedback|qa|reports|learning|t0|receipts)\/|^(receipt|run-args)\.json$/;

/** The trace of one run as it stood just before gate row `i`. */
function rewind(tmp, root, slug, rows, i) {
  const t = Date.parse(rows[i].at), from = join(root, LOCAL, slug), to = join(tmp, LOCAL, slug), later = [];
  for (const f of walk(from)) {
    const rel = relative(from, f), out = join(to, rel);
    if (!KEEP.test(rel)) continue;
    const at = statSync(f).mtimeMs;
    const time = { "t0/trials.jsonl": "at", "receipts/opened.jsonl": "opened_at" }[rel];
    if (!time && at >= t && !/^(receipt|run-args)\.json$/.test(rel)) { later.push(rel); continue; }
    mkdirSync(dirname(out), { recursive: true });
    if (time) writeFileSync(out, lines(f).filter((l) => ms(l, time) < t).join("\n") + "\n"); else copyFileSync(f, out);
    utimesSync(out, at / 1000, at / 1000);
  }
  mkdirSync(to, { recursive: true });
  writeFileSync(join(to, "gates.jsonl"), rows.slice(0, i).map((r) => JSON.stringify(r)).join("\n") + "\n");
  for (const n of ["plan.md", "project-profile.md", "REPORT.md"]) {
    const f = join(root, SHARED, slug, n);
    if (!existsSync(f)) continue;
    const at = statSync(f).mtimeMs;
    if (n === "REPORT.md" && at >= t) { later.push(n); continue; }
    mkdirSync(join(tmp, SHARED, slug), { recursive: true });
    copyFileSync(f, join(tmp, SHARED, slug, n));
    utimesSync(join(tmp, SHARED, slug, n), at / 1000, at / 1000);
  }
  return later;
}

const roots = process.argv.slice(2).filter((a) => !a.startsWith("--")).map((r) => resolve(r));
if (!roots.length) { console.error("usage: replay-next.mjs <consumer-project-dir> [<dir> ...] [--json]"); process.exit(2); }
const total = { runs: 0, gates: 0, match: 0, overwritten: 0, repeated: 0, miss: 0 }, misses = [], skipped = [];
for (const root of roots) for (const slug of existsSync(join(root, LOCAL)) ? readdirSync(join(root, LOCAL)) : []) {
  const run = join(root, LOCAL, slug);
  if (!existsSync(join(run, "close.json"))) continue;
  const id = readJson(join(run, "receipt.json"))?.run_id;
  const rows = lines(join(run, "gates.jsonl")).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((r) => r?.at && (!id || r.run_id === id));
  if (rows.some((r) => /^L1[ab]/.test(r.gate)) || !existsSync(join(root, SHARED, slug, "plan.md"))) { skipped.push(slug); continue; }
  total.runs++;
  rows.forEach((row, i) => {
    if (!["ok", "abort"].includes(row.status)) return;
    total.gates++;
    const tmp = mkdtempSync(join(tmpdir(), "replay-"));
    try {
      const later = rewind(tmp, root, slug, rows, i);
      const n = next(tmp, slug);
      if (n.gate === row.gate && (!n.round || n.round === (row.round ?? 1))) { total.match++; return; }
      const again = rows.slice(0, i).some((r) => r.status === "ok" && r.gate === row.gate && (r.round ?? null) === (row.round ?? null));
      const lost = n.output && later.some((f) => f === n.output);
      total[lost ? "overwritten" : again ? "repeated" : "miss"]++;
      misses.push({ run: slug, at: i, went: `${row.gate}${row.round ? ` r${row.round}` : ""} ${row.decision}`, by: row.source, said: `${n.step ?? n.reason}${n.round ? ` r${n.round}` : ""}`, why: lost ? "overwritten" : again ? "repeated" : "miss", detail: n.step === "build" ? { check: n.check?.map((x) => x.stem), dispatch: n.dispatch?.map((x) => x.stem), in_flight: n.in_flight } : undefined });
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  });
}
if (process.argv.includes("--json")) console.log(JSON.stringify({ total, misses, skipped }, null, 2));
else {
  console.log(`${total.runs} runs, ${total.gates} answered gates: ${total.match} match · ${total.overwritten} rest on a file the trace overwrote · ${total.repeated} answered twice · ${total.miss} miss   (${skipped.length} runs of an older layout or with no plan.md skipped)`);
  for (const m of misses) console.log(`  ${m.why.padEnd(11)} ${m.run} #${m.at}: went to ${m.went} (${m.by}), next says ${m.said}${m.detail ? ` ${JSON.stringify(m.detail)}` : ""}`);
}
