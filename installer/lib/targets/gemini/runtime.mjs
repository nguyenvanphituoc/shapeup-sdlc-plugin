// The runtime Gemini CLI runs against, and the skills it reads under `$HOME/.gemini/skills`.
import { readFileSync, readdirSync, mkdirSync, writeFileSync, cpSync, existsSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { ROOT_FILES, renderRoot, stampOf } from "./render.mjs";

const SHIPPED = [".claude-plugin", "plugin.json", "agents", "installer", "hooks", "kernel", "oracles", "skills"];
export const MARK = ".shapeup-sdlc";

export const runtimeDir = (home, version) => join(home, ".shapeup-sdlc", version);
export const skillsHome = (home) => join(home, ".gemini", "skills");
export const readVersion = (pkgRoot) => JSON.parse(readFileSync(join(pkgRoot, ".claude-plugin/plugin.json"), "utf8")).version;

/** Copy the shipped set into the versioned runtime directory and render the root-bound files. */
export function installRuntime({ pkgRoot, home }) {
  const version = readVersion(pkgRoot);
  const rt = runtimeDir(home, version);
  rmSync(rt, { recursive: true, force: true });
  for (const d of SHIPPED) if (existsSync(join(pkgRoot, d))) cpSync(join(pkgRoot, d), join(rt, d), { recursive: true });
  for (const f of ROOT_FILES) writeFileSync(join(rt, f), renderRoot(readFileSync(join(pkgRoot, f), "utf8"), rt, version));
  writeFileSync(join(rt, MARK), version + "\n");
  return { rt, version };
}

/** Install the rendered skills into `$HOME/.gemini/skills`. */
export function installSkills({ home, rt, log = console.log }) {
  const dest = skillsHome(home);
  const put = (name, writeInto) => {
    const dir = join(dest, name);
    if (existsSync(dir) && !existsSync(join(dir, MARK))) {
      log(`  [gemini] skipped skill "${name}": ${dir} exists and was not installed by shapeup-sdlc`);
      return;
    }
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    writeInto(dir);
    writeFileSync(join(dir, MARK), "1\n");
  };
  for (const name of readdirSync(join(rt, "skills"))) {
    if (!statSync(join(rt, "skills", name)).isDirectory()) continue;
    put(name, (dir) => cpSync(join(rt, "skills", name), dir, { recursive: true }));
  }
}

/** Check whether the installed runtime is present and rendered by this package version. */
export function runtimeProblems({ pkgRoot, home }) {
  const version = readVersion(pkgRoot);
  const rt = runtimeDir(home, version);
  const out = [];
  if (!existsSync(join(rt, "kernel/harness.mjs"))) out.push(`the runtime is missing at ${rt}`);
  for (const f of ROOT_FILES) {
    const p = join(rt, f);
    if (existsSync(p) && stampOf(readFileSync(p, "utf8")) !== version) out.push(`${f} was rendered by another version than ${version}`);
  }
  return out;
}
