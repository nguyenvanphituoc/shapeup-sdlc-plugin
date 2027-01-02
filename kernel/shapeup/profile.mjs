// profile — read and validate `shapeup/<slug>/project-profile.md`, including its optional
// `## Surfaces` and `## Seeds` markdown tables.
//
// Single source of truth for every module that reads the project profile (`draft`, `run`, `state`,
// `plan`, `hunt`). Backward-compatible: a profile without `## Surfaces` or `## Seeds` behaves
// identically to a scalar-only profile.
import { readFileSync } from "node:fs";
import { parseContract, unreadableReason } from "../core/contract.mjs";
import { projectProfile } from "./paths.mjs";

export const SURFACE_KINDS = ["browser", "simulator", "emulator", "device", "container", "process"];
export const ISOLATION_KINDS = ["parallel", "shared", "exclusive"];
export const EVIDENCE_KINDS = ["screenshot", "http-trace", "ui-tree", "db-diff", "cli-output", "device-log"];

export const PROFILE_SPEC = {
  tables: { surfaces: "Surfaces", seeds: "Seeds" },
  signatures: { surfaces: ["surface"], seeds: ["profile", "command"] },
};

const text = (v) => (Array.isArray(v) ? v.join(", ") : String(v ?? "")).trim();
const list = (v) => (v === undefined || v === null || v === "" ? [] : Array.isArray(v) ? v : String(v).split(","))
  .map((x) => String(x).trim().replace(/^`+|`+$/g, "")).filter(Boolean);

/** Parse a project profile's markdown text. */
export const parseProfile = (md) => parseContract(md, PROFILE_SPEC);

/** Read and parse `shapeup/<slug>/project-profile.md`, returning `{}` when absent or unreadable. */
export function readProfile(cwd, slug) {
  try { return parseProfile(readFileSync(projectProfile(cwd, slug), "utf8")); }
  catch { return {}; }
}

/** Normalized surface rows from a parsed profile (`## Surfaces`). Empty when undeclared. */
export function profileSurfaces(p) {
  if (!Array.isArray(p?.surfaces)) return [];
  return p.surfaces.filter((r) => r && text(r.surface)).map((r) => {
    const row = { surface: text(r.surface) };
    if (text(r.start)) row.start = text(r.start);
    if (text(r.ready)) row.ready = text(r.ready);
    if (text(r.stop)) row.stop = text(r.stop);
    if (text(r.driver)) row.driver = text(r.driver);
    if (text(r.isolation)) row.isolation = text(r.isolation);
    if (text(r.evidence)) row.evidence = text(r.evidence);
    return row;
  });
}

/** Normalized seed rows from a parsed profile (`## Seeds`). Empty when undeclared. */
export function profileSeeds(p) {
  if (!Array.isArray(p?.seeds)) return [];
  return p.seeds.filter((r) => r && text(r.profile)).map((r) => {
    const row = { profile: text(r.profile), command: text(r.command) };
    if (text(r.fast_command)) row.fast_command = text(r.fast_command);
    if (text(r.manifest)) row.manifest = text(r.manifest);
    const surfaces = list(r.surfaces);
    if (surfaces.length) row.surfaces = surfaces;
    return row;
  });
}

/** Everything wrong with a project profile's tables and verification environment fields. */
export function profileProblems(md) {
  if (md === null || md === undefined) return [];
  const p = parseProfile(md);
  const out = [];
  const bad = (rule, detail) => out.push({ rule, detail });
  const unreadable = unreadableReason(p);
  if (unreadable) bad("profile-unreadable", unreadable);

  const surfaceNames = new Set();
  for (const s of profileSurfaces(p)) {
    if (!SURFACE_KINDS.includes(s.surface)) {
      bad("profile-surface", `surface "${s.surface}" is not in ${SURFACE_KINDS.join(", ")}`);
    } else if (surfaceNames.has(s.surface)) {
      bad("profile-surface", `surface "${s.surface}" is listed twice`);
    }
    surfaceNames.add(s.surface);
    if (s.isolation && !ISOLATION_KINDS.includes(s.isolation)) {
      bad("profile-isolation", `surface "${s.surface}" has isolation "${s.isolation}"; expected ${ISOLATION_KINDS.join(", ")}`);
    }
    if (s.evidence && !EVIDENCE_KINDS.includes(s.evidence)) {
      bad("profile-evidence", `surface "${s.surface}" has evidence "${s.evidence}"; expected ${EVIDENCE_KINDS.join(", ")}`);
    }
  }

  const seedNames = new Set();
  for (const s of profileSeeds(p)) {
    if (seedNames.has(s.profile)) bad("profile-seed", `seed profile "${s.profile}" is listed twice`);
    seedNames.add(s.profile);
    if (!s.command) bad("profile-seed", `seed profile "${s.profile}" has no command`);
    if (surfaceNames.size && s.surfaces?.length) {
      for (const name of s.surfaces) {
        if (!surfaceNames.has(name)) bad("profile-seed-surface", `seed profile "${s.profile}" names surface "${name}", which is not in ## Surfaces`);
      }
    }
  }
  return out;
}
