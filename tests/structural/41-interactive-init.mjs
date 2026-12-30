// Interactive CLI prompts and `runInit` wizard mode (zero-dependency `readline/promises`).
import { PassThrough } from "node:stream";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createPrompter, classifyOp, formatPlanSummary } from "../../installer/lib/prompt.mjs";
import { runInit } from "../../installer/lib/run-init.mjs";
import { scratch } from "../lib/fixture.mjs";

function scriptedIO(answers, { isTTY = true } = {}) {
  const input = new PassThrough();
  const output = new PassThrough();
  let buf = "";
  let idx = 0;
  const logs = [];
  const errors = [];
  output.on("data", (chunk) => {
    const s = chunk.toString("utf8");
    buf += s;
    if (/(?:\?\s*$|:\s*$|\[[YyNn]\/[NnYy]\]\s*$)/.test(s) && idx < answers.length) {
      const next = answers[idx++];
      setImmediate(() => input.write(`${next}\n`));
    }
  });
  return {
    io: {
      input,
      output,
      isTTY,
      log: (msg) => logs.push(String(msg)),
      error: (msg) => errors.push(String(msg)),
    },
    text: () => buf,
    logs,
    errors,
  };
}

export async function run(ctx) {
  const { ok, fail, section } = ctx;
  const check = (cond, msg) => (cond ? ok(msg) : fail(msg));

  section("interactive prompt — unit checks");
  {
    const s = scriptedIO(["", "custom", "", "y", "9", "2", "bogus", "c", ""]);
    const p = createPrompter({ input: s.io.input, output: s.io.output });
    try {
      check((await p.ask("Dir", ".")) === ".", "ask returns default on empty Enter");
      check((await p.ask("Dir", ".")) === "custom", "ask returns trimmed input");
      check((await p.confirm("Go?", { defaultYes: false })) === false, "confirm respects defaultYes=false");
      check((await p.confirm("Go?", { defaultYes: false })) === true, "confirm accepts y");
      const picked = await p.choose("Target", [{ value: "claude", label: "Claude" }, { value: "gemini", label: "Gemini" }], 0);
      check(picked === "gemini", "choose rejects out-of-range index and accepts valid selection");
      const act = await p.chooseAction("Proceed?");
      check(act === "customize", "chooseAction re-prompts on invalid text and accepts c");
      const act2 = await p.chooseAction("Proceed?");
      check(act2 === "no", "chooseAction defaults to no on empty Enter");
    } finally { p.close(); }
  }

  section("interactive prompt — plan classification");
  {
    const dir = mkdtempSync(join(tmpdir(), "struct-prompt-"));
    try {
      const same = join(dir, "same.txt");
      const diff = join(dir, "diff.txt");
      const fresh = join(dir, "new.txt");
      writeFileSync(same, "ok\n");
      writeFileSync(diff, "old\n");
      check(classifyOp({ op: "write", path: same, content: "ok\n" }) === "unchanged", "identical write classifies as unchanged");
      check(classifyOp({ op: "write", path: diff, content: "new\n" }) === "update", "changed write classifies as update");
      check(classifyOp({ op: "write", path: fresh, content: "hi\n" }) === "create", "missing write classifies as create");
      const summary = formatPlanSummary(
        [{ step: { id: "demo" }, ops: [{ op: "write", path: fresh, content: "hi\n" }, { op: "write", path: same, content: "ok\n" }] }],
        (p) => p.slice(dir.length + 1),
      );
      check(summary.actionable === 1 && /\[create\] new\.txt/.test(summary.text) && !/same\.txt/.test(summary.text), "formatPlanSummary shows pending changes and hides unchanged files");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }

  section("interactive init — cancel, gemini selection, customize, and non-TTY");
  {
    const proj = scratch("interactive-cancel");
    const home = mkdtempSync(join(tmpdir(), "struct-int-home-"));
    try {
      const s = scriptedIO([proj.dir, "3", "n"]);
      let code = null;
      await runInit(["--home", home], { prog: "test-init", registerPlugin: true, io: s.io, exit: (c) => { code = c; } });
      check(code === 1 && !existsSync(join(proj.dir, "AGENTS.md")) && !existsSync(join(proj.dir, "GEMINI.md")), "answering 'n' cancels without writing any file");
      check(/Planned changes:/.test(s.text()) && /gemini-hooks/.test(s.text()), "preview lists planned Gemini changes before asking");
    } finally { proj.done(); rmSync(home, { recursive: true, force: true }); }
  }
  {
    const proj = scratch("interactive-gemini");
    const home = mkdtempSync(join(tmpdir(), "struct-int-home-"));
    try {
      const s = scriptedIO([proj.dir, "3", "y"]);
      let code = 0;
      await runInit(["--home", home], { prog: "test-init", registerPlugin: true, io: s.io, exit: (c) => { code = c; } });
      check(code === 0 && existsSync(join(proj.dir, "AGENTS.md")) && existsSync(join(proj.dir, "GEMINI.md")) && existsSync(join(home, ".gemini/commands/ship.toml")), "selecting gemini and answering 'y' completes installation");
    } finally { proj.done(); rmSync(home, { recursive: true, force: true }); }
  }
  {
    const proj = scratch("interactive-custom");
    const home = mkdtempSync(join(tmpdir(), "struct-int-home-"));
    try {
      // Customize: keep agents-md, gemini-runtime, gemini-hooks, gemini-agents; skip gemini-commands; keep the rest + final confirm.
      const s = scriptedIO(["c", "y", "y", "y", "y", "n", "y", "y", "y", "y", "y"]);
      let code = 0;
      await runInit(["-d", proj.dir, "--target", "gemini", "--home", home], { prog: "test-init", registerPlugin: true, io: s.io, exit: (c) => { code = c; } });
      check(code === 0 && existsSync(join(home, ".gemini/agents/task-executor.md")) && !existsSync(join(home, ".gemini/commands/ship.toml")), "customize mode lets the user skip an individual step");
    } finally { proj.done(); rmSync(home, { recursive: true, force: true }); }
  }
  {
    const proj = scratch("interactive-nontty");
    try {
      const s = scriptedIO([], { isTTY: false });
      let code = null;
      await runInit(["-d", proj.dir, "--target", "gemini"], { prog: "test-init", registerPlugin: true, io: s.io, exit: (c) => { code = c; } });
      check(code === 1 && /Non-interactive environment/.test(s.errors.join("\n")) && !existsSync(join(proj.dir, "AGENTS.md")), "non-TTY without -y exits 1 and writes nothing");
    } finally { proj.done(); }
  }
}
