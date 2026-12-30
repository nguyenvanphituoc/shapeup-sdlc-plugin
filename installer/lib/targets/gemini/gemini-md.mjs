// Project-level Gemini CLI files: `GEMINI.md` importing `@AGENTS.md` and `.gemini/policies/shapeup-sdlc.toml`.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { policyToml } from "./render.mjs";

const IMPORT = "@AGENTS.md";

export const geminiImportStep = {
  id: "gemini-md",
  plan({ target, rel }) {
    const dst = join(target, "GEMINI.md");
    if (!existsSync(dst)) {
      return [{ op: "write", path: dst, content: `${IMPORT}\n`, note: `Created ${rel(dst)} importing ${IMPORT}` }];
    }
    const existing = readFileSync(dst, "utf8");
    if (existing.split(/\r?\n/).some((l) => l.trim() === IMPORT)) {
      return [{ op: "note", text: `${rel(dst)} already imports ${IMPORT}` }];
    }
    return [{ op: "append", path: dst, content: `\n${IMPORT}\n`, note: `Appended ${IMPORT} import to ${rel(dst)}` }];
  },
  check({ target }) {
    const dst = join(target, "GEMINI.md");
    const ok = existsSync(dst) && readFileSync(dst, "utf8").split(/\r?\n/).some((l) => l.trim() === IMPORT);
    return { ok, problems: ok ? [] : [`GEMINI.md does not import ${IMPORT}`] };
  },
};

export const geminiPolicyStep = {
  id: "gemini-policy",
  plan({ target, rel }) {
    const dst = join(target, ".gemini", "policies", "shapeup-sdlc.toml");
    const content = policyToml();
    if (existsSync(dst) && readFileSync(dst, "utf8") === content) {
      return [{ op: "note", text: `${rel(dst)} is already up to date` }];
    }
    return [{ op: "write", path: dst, content, note: `Wrote Gemini CLI kernel policy at ${rel(dst)}` }];
  },
  check({ target }) {
    const dst = join(target, ".gemini", "policies", "shapeup-sdlc.toml");
    const ok = existsSync(dst) && readFileSync(dst, "utf8").includes("kernel/harness");
    return { ok, problems: ok ? [] : [".gemini/policies/shapeup-sdlc.toml is missing"] };
  },
};
