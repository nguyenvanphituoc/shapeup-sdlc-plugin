// Compare the orders a finished run was really given with the ones the kernel would draft at the same moment.
//
//   node tools/compare-drafts.mjs <consumer project>...
//
// Repo-only. Reads the projects, writes nothing in them: each run is rebuilt in a scratch folder as it stood when the
// order was opened (files written later are left out, notes that grow count from their creation, ledgers are cut at that time), and the draft is taken there. The
// plan is the committed one, so a check added to it after the order shows up as a different command.
import { readdirSync, readFileSync, statSync, existsSync, mkdirSync, writeFileSync, rmSync, mkdtempSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { draft } from "../kernel/shapeup/draft.mjs";
import { stepsOf } from "../kernel/shapeup/blueprint.mjs";

const json = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const ls = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }) : []);

function snapshot(from, to, until) {
  for (const e of ls(from)) {
    const a = join(from, e.name), b = join(to, e.name);
    if (e.isDirectory()) { if (e.name !== "evidence" && e.name !== "archive") snapshot(a, b, until); continue; }
    const text = /\.(json|jsonl|md)$/.test(e.name);
    if (!text) continue;
    mkdirSync(to, { recursive: true });
    if (e.name.endsWith(".jsonl")) writeFileSync(b, readFileSync(a, "utf8").split("\n").filter((l) => { try { const r = JSON.parse(l); return !(Date.parse(r.at ?? r.opened_at ?? "") > until); } catch { return false; } }).map((l) => `${l}\n`).join(""));
    else if ((e.name.endsWith(".md") ? statSync(a).birthtimeMs : statSync(a).mtimeMs) <= until || /^(receipt|run-args)\.json$|^(intake|breadboard)\.md$/.test(e.name)) copyFileSync(a, b);
  }
}

const tally = new Map(), notes = [];
const count = (k) => tally.set(k, (tally.get(k) ?? 0) + 1);
for (const project of process.argv.slice(2)) for (const run of ls(join(project, ".shapeup"))) {
  const slug = run.name, local = join(project, ".shapeup", slug), shared = join(project, "shapeup", slug);
  if (!existsSync(join(local, "close.json")) || !existsSync(join(shared, "plan.md"))) continue;
  for (const file of ls(join(local, "orders")).map((e) => e.name).filter((n) => n.endsWith(".json")).sort()) {
    const real = json(join(local, "orders", file)), op = real?.operation === "fix" ? "execute" : real?.operation;
    const step = stepsOf().find((s) => s.order?.operation === op);
    const stem = file.slice(0, -5), at = Date.parse(real?.compiled_at ?? "");
    if (!step || !at) { count("skipped: no known operation or time"); continue; }
    const cwd = mkdtempSync(join(tmpdir(), "drafts-"));
    try {
      snapshot(local, join(cwd, ".shapeup", slug), at - 1);
      rmSync(join(cwd, ".shapeup", slug, "orders", file), { force: true });
      mkdirSync(join(cwd, "shapeup", slug), { recursive: true });
      for (const f of ["plan.md", "project-profile.md"]) if (existsSync(join(shared, f))) copyFileSync(join(shared, f), join(cwd, "shapeup", slug, f));
      const r = draft(cwd, slug, { step: step.id, slice: real.payload?.slice });
      const made = r.ok ? json(join(cwd, r.orders[0].order)) : null;
      count(`${op}: total`);
      if (!made) { count(`${op}: no draft`); notes.push(`${slug} ${stem}: ${r.reason}`); continue; }
      if (made.order_id !== real.order_id) { count(`${op}: another order id`); notes.push(`${slug} ${stem}: drafted ${made.order_id}`); }
      const set = (o, k) => String([...(o.substrate?.[k] ?? [])].sort());
      const off = ["allowed", "frozen"].filter((k) => set(made, k) !== set(real, k));
      count(`${op}: substrate ${off.length ? `differs in ${off.join(", ")}` : "same"}`);
      const gone = (real.substrate?.allowed ?? []).filter((x) => !made.substrate.allowed.includes(x));
      if (off.includes("allowed")) count(`${op}: ${gone.length ? "a file only the real order may write" : "the plan's slice has gained files since"}`);
      if (gone.length) notes.push(`${slug} ${stem}: allowed only in the real order: ${gone.join(", ")}`);
      for (const k of Object.keys(real.payload ?? {})) if (!(k in made.payload) && !k.startsWith("kb_") && String(real.payload[k] ?? "") !== "") { count(`${op}: field only in the real order: ${k}`); notes.push(`${slug} ${stem}: real ${k} = ${JSON.stringify(real.payload[k]).slice(0, 160)}`); }
      for (const k of Object.keys(made.payload)) if (!(k in (real.payload ?? {}))) count(`${op}: field only in the draft: ${k}`);
      for (const k of ["run_cmd", "launch_cmd", "eval_report", "ledger", "build_gate"]) if (k in made.payload && k in real.payload && made.payload[k] !== real.payload[k]) { count(`${op}: another ${k}`); notes.push(`${slug} ${stem}: ${k} ${String(real.payload[k]).slice(0, 120)} -> ${String(made.payload[k]).slice(0, 120)}`); }
      if (op === "execute") count(`execute: test_cmd ${made.payload.verify?.test_cmd === real.payload.verify?.test_cmd ? "same" : "differs"}`);
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  }
}
for (const [k, n] of [...tally].sort()) console.log(String(n).padStart(4), k);
if (process.env.NOTES) console.log(notes.join("\n"));
