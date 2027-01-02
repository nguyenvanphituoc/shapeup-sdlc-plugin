// hunt — mechanical verification of QA Edge Hunt results, evidence files and seed records.
//
// Reads files off disk and never trusts prose:
//   1. `results/hunt.json` and `qa/hunt-report.md` carry `charters: N/...` with N >= 1 on `done`.
//   2. Every finding's `evidence[]` files sit inside `.shapeup/<slug>/qa/evidence/`, exist on disk,
//      are non-empty, were written during this run, match their declared sha256 (recomputed), and
//      carry valid format headers (magic bytes for `screenshot`, non-trivial content for traces).
//   3. When the profile declares `## Seeds` and findings were filed, `seed-log.jsonl` records at
//      least one successful seed in this run.
import { readFileSync, writeFileSync, existsSync, statSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve, relative, sep } from "node:path";
import { resultsDir, qaDir, qaEvidenceDir, receipt, seedLog, readRunId } from "./paths.mjs";
import { readProfile, profileSurfaces, profileSeeds, EVIDENCE_KINDS } from "./profile.mjs";

const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const sha256Buf = (buf) => createHash("sha256").update(buf).digest("hex");

/** Number of charters reported on the `charters: <run>/<approved>` line, or null. */
export function chartersRunCount(text) {
  const m = String(text ?? "").match(/^charters:\s*(\d+)/m);
  return m ? Number(m[1]) : null;
}

/** Check magic bytes for PNG, JPEG or WebP images. */
function isValidImageBuffer(buf) {
  if (!buf || buf.length < 12) return false;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // WebP: RIFF....WEBP
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return true;
  return false;
}

/** Validate one evidence object on disk. Returns an array of problem strings (empty = valid). */
export function checkEvidenceEntry(cwd, slug, ev, { sinceMs = null } = {}) {
  const problems = [];
  if (!ev || typeof ev !== "object") return ["evidence entry is not an object"];
  const rawPath = String(ev.path ?? "").trim();
  const kind = String(ev.kind ?? "").trim();
  if (!rawPath) return ["evidence entry has no path"];
  if (!EVIDENCE_KINDS.includes(kind)) problems.push(`evidence "${rawPath}" has invalid kind "${kind}" (expected ${EVIDENCE_KINDS.join(", ")})`);

  const allowedDir = resolve(qaEvidenceDir(cwd, slug));
  const abs = resolve(cwd, rawPath);
  const rel = relative(allowedDir, abs);
  if (rel.startsWith("..") || rel === "" || rel.includes(`..${sep}`)) {
    problems.push(`evidence "${rawPath}" must live inside .shapeup/${slug}/qa/evidence/`);
    return problems;
  }
  if (!existsSync(abs)) {
    problems.push(`evidence file not found on disk: ${rawPath}`);
    return problems;
  }
  let realAllowed, realAbs;
  try {
    realAllowed = realpathSync(allowedDir);
    realAbs = realpathSync(abs);
  } catch (e) { problems.push(`evidence file unreadable (${rawPath}): ${e.message}`); return problems; }
  const realRel = relative(realAllowed, realAbs);
  if (realRel.startsWith("..") || realRel === "" || realRel.includes(`..${sep}`)) {
    problems.push(`evidence "${rawPath}" resolves outside .shapeup/${slug}/qa/evidence/ (symlinks are not allowed)`);
    return problems;
  }
  let st, buf;
  try { st = statSync(realAbs); buf = readFileSync(realAbs); }
  catch (e) { problems.push(`evidence file unreadable (${rawPath}): ${e.message}`); return problems; }
  if (!st.isFile() || buf.length === 0) {
    problems.push(`evidence file is empty or not a regular file: ${rawPath}`);
    return problems;
  }
  if (sinceMs !== null && Number.isFinite(sinceMs) && st.mtimeMs + 1000 < sinceMs) {
    problems.push(`evidence file predates this run: ${rawPath}`);
  }
  const actualHash = sha256Buf(buf);
  if (ev.sha256 && String(ev.sha256).toLowerCase() !== actualHash) {
    problems.push(`evidence sha256 mismatch for ${rawPath} (declared ${ev.sha256}, on disk ${actualHash})`);
  }
  if (kind === "screenshot") {
    if (!isValidImageBuffer(buf)) problems.push(`screenshot evidence "${rawPath}" does not have valid PNG/JPEG/WebP header bytes`);
  } else if (buf.toString("utf8").trim().length < 10) {
    problems.push(`evidence "${rawPath}" (${kind}) is too short to be machine output (< 10 non-whitespace characters)`);
  }
  return problems;
}

/** Whether the run recorded at least one passing `run seed` call in `seed-log.jsonl`. */
export function hasPassingSeed(cwd, slug) {
  const runId = readRunId(cwd, slug);
  try {
    const lines = readFileSync(seedLog(cwd, slug), "utf8").split("\n").filter(Boolean);
    return lines.some((l) => {
      try { const r = JSON.parse(l); return r && r.ok === true && (!runId || !r.run_id || r.run_id === runId); }
      catch { return false; }
    });
  } catch { return false; }
}

/** Whether the project profile opts into structured verification environment rules. */
export function hasStructuredProfile(cwd, slug) {
  const p = readProfile(cwd, slug);
  return profileSurfaces(p).length > 0 || profileSeeds(p).length > 0;
}

/**
 * Stamp missing `sha256` fields on `results/hunt.json`'s `discoveries[].evidence[]` from disk so the
 * hunter does not spend extra tool calls computing hashes manually.
 */
export function stampHuntEvidence(cwd, slug) {
  const resultPath = join(resultsDir(cwd, slug), "hunt.json");
  const result = readJson(resultPath);
  if (!result || !Array.isArray(result.discoveries)) return { stamped: 0 };
  const allowedDir = resolve(qaEvidenceDir(cwd, slug));
  let stamped = 0;
  for (const d of result.discoveries) {
    if (!Array.isArray(d?.evidence)) continue;
    for (const ev of d.evidence) {
      if (!ev?.path || ev.sha256) continue;
      const abs = resolve(cwd, String(ev.path));
      const rel = relative(allowedDir, abs);
      if (rel.startsWith("..") || rel === "" || !existsSync(abs)) continue;
      try { ev.sha256 = sha256Buf(readFileSync(abs)); stamped++; } catch { /* skip unreadable */ }
    }
  }
  if (stamped > 0) writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`);
  return { stamped };
}

/**
 * Verify a hunt result mechanically against files on disk.
 * @param {string} cwd
 * @param {string} slug
 * @param {{strictEvidence?: boolean}} [opts] - When true, every finding MUST carry valid `evidence[]`.
 *   When false, any `evidence[]` present is still validated on disk, and missing evidence fails only
 *   when the project profile declares `## Surfaces` or `## Seeds`.
 */
export function verifyHunt(cwd, slug, { strictEvidence = true } = {}) {
  const problems = [];
  const bad = (rule, detail) => problems.push({ rule, detail });
  const resultPath = join(resultsDir(cwd, slug), "hunt.json");
  if (!existsSync(resultPath)) {
    bad("no-hunt-result", "no results/hunt.json on disk");
    return { ok: false, status: null, charters: null, findings: 0, problems };
  }
  const result = readJson(resultPath);
  if (!result) {
    bad("unreadable-hunt-result", "results/hunt.json cannot be parsed as JSON");
    return { ok: false, status: null, charters: null, findings: 0, problems };
  }
  const discoveries = Array.isArray(result.discoveries) ? result.discoveries : [];
  if (result.status !== "done") {
    return { ok: true, status: result.status, charters: null, findings: discoveries.length, problems: [] };
  }

  let report = null;
  try { report = readFileSync(join(qaDir(cwd, slug), "hunt-report.md"), "utf8"); } catch { /* no report */ }
  const charters = chartersRunCount(report);
  if (charters === null) bad("no-charters-line", "the hunt returned done with no hunt report carrying a `charters:` line");
  else if (charters < 1) bad("zero-charters", "the hunt returned done having run 0 charters");

  const startedAt = Date.parse(readJson(receipt(cwd, slug))?.started_at ?? "");
  const sinceMs = Number.isFinite(startedAt) ? startedAt : null;
  const requireEvidence = strictEvidence || hasStructuredProfile(cwd, slug);

  discoveries.forEach((d, idx) => {
    const label = String(d?.line ?? `finding #${idx + 1}`).slice(0, 80);
    const hasEv = Array.isArray(d?.evidence) && d.evidence.length > 0;
    if (!hasEv) {
      if (requireEvidence) bad("missing-evidence", `finding "${label}" has no evidence[] artifact on disk`);
      return;
    }
    for (const ev of d.evidence) {
      for (const msg of checkEvidenceEntry(cwd, slug, ev, { sinceMs })) {
        bad("invalid-evidence", `finding "${label}": ${msg}`);
      }
    }
  });

  const p = readProfile(cwd, slug);
  if (profileSeeds(p).length > 0 && discoveries.length > 0 && !hasPassingSeed(cwd, slug)) {
    bad("no-seed-record", "project-profile.md declares ## Seeds, but seed-log.jsonl has no passing seed record for this run");
  }

  return { ok: problems.length === 0, status: result.status, charters, findings: discoveries.length, problems };
}
